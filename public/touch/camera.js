const LIBRARY = '/touch/vendor/zxing-wasm/';
const PAUSE_MS = 60;

const readerOptions = {
	formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'Code39', 'DataMatrix', 'QRCode'],
	tryHarder: true,
	tryRotate: true,
	tryInvert: false,
	maxNumberOfSymbols: 1
};

let library = null;

// The scanner library is large, so it is only loaded when someone scans
function loadLibrary(baseUrl)
{
	library ??= new Promise((resolve, reject) =>
	{
		const script = document.createElement('script');
		script.src = `${baseUrl}${LIBRARY}zxing-reader.js`;
		script.onload = () => resolve(window.ZXingWASM);
		script.onerror = () => { script.remove(); reject(new Error('scanner library')); };
		document.head.append(script);
	}).then(async ZXingWASM =>
	{
		// Without this the library would fetch its WebAssembly file from a public server
		await ZXingWASM.prepareZXingModule({ overrides: { locateFile: file => `${baseUrl}${LIBRARY}${file}` }, fireImmediately: true });
		return ZXingWASM;
	});
	library.catch(() => { library = null; });
	return library;
}

// Resolves to { stop, torch }, torch is null when the camera has no light
export async function startCamera({ baseUrl, video, onCode, isStopped })
{
	const libraryLoaded = loadLibrary(baseUrl);
	// A refused camera must not leave an unhandled error behind
	libraryLoaded.catch(() => {});

	const stream = await navigator.mediaDevices.getUserMedia({
		audio: false,
		video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
	});
	const [track] = stream.getVideoTracks();
	let stopped = false;
	const stop = () =>
	{
		stopped = true;
		stream.getTracks().forEach(item => item.stop());
		if (video.srcObject === stream)
		{
			video.srcObject = null;
		}
	};

	let ZXingWASM;
	try
	{
		if (!isStopped())
		{
			video.srcObject = stream;
			await video.play();
		}
		ZXingWASM = await libraryLoaded;
	}
	catch (error)
	{
		stop();
		throw error;
	}

	if (isStopped())
	{
		stop();
		return null;
	}

	const capabilities = track.getCapabilities?.() ?? {};
	if (capabilities.focusMode?.includes('continuous'))
	{
		track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
	}

	const canvas = document.createElement('canvas');
	const context = canvas.getContext('2d', { willReadFrequently: true });

	const scan = async () =>
	{
		while (!stopped && !isStopped())
		{
			if (video.readyState >= video.HAVE_CURRENT_DATA && video.videoWidth > 0)
			{
				canvas.width = video.videoWidth;
				canvas.height = video.videoHeight;
				context.drawImage(video, 0, 0);
				const results = await ZXingWASM.readBarcodes(context.getImageData(0, 0, canvas.width, canvas.height), readerOptions);
				const code = results.find(result => result.isValid && result.text)?.text;
				if (code && !stopped && !isStopped())
				{
					onCode(code);
					return;
				}
			}
			await new Promise(resolve => setTimeout(resolve, PAUSE_MS));
		}
	};
	scan().catch(error => console.error(error));

	return {
		stop,
		torch: capabilities.torch ? on => track.applyConstraints({ advanced: [{ torch: on }] }) : null
	};
}
