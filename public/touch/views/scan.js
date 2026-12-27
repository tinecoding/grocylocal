import { html, useEffect, useRef, useState } from '../vendor/preact-htm.js';
import { createProduct, linkBarcode, loadScannedProduct, lookupBarcode, purchase, rememberShop, undoPurchase } from '../actions.js';
import { startCamera } from '../camera.js';
import { errorText } from '../i18n.js';
import { NEVER_EXPIRES, formatAmount, normalize, toIsoDate, toLocaleTag, unitName } from '../model/format.js';
import { comparablePrice } from '../model/price.js';
import { buildScanItem, choosePurchaseUnit, lastPrice, parseWeightCode } from '../model/scan.js';
import { dueText } from '../model/stock.js';
import { ProductImage, useAction } from '../ui.js';
import { AssignSheet } from './assign-sheet.js';
import { ProductForm } from './product-form.js';
import { PurchaseForm, priceText } from './purchase-form.js';

const formatDate = (isoDate, locale) => new Intl.DateTimeFormat(toLocaleTag(locale), { timeZone: 'UTC' }).format(new Date(isoDate.slice(0, 10)));

function Camera({ t, config, onCode })
{
	const video = useRef(null);
	const [problem, setProblem] = useState(null);
	const [torch, setTorch] = useState(null);
	const [torchOn, setTorchOn] = useState(false);
	const [visible, setVisible] = useState(document.visibilityState === 'visible');

	useEffect(() =>
	{
		const update = () => setVisible(document.visibilityState === 'visible');
		document.addEventListener('visibilitychange', update);
		return () => document.removeEventListener('visibilitychange', update);
	}, []);

	// The camera is released in the background and starts again afterwards
	useEffect(() =>
	{
		if (!visible)
		{
			return;
		}
		if (!navigator.mediaDevices?.getUserMedia)
		{
			setProblem('scan.needsHttps');
			return;
		}

		let stopped = false;
		let camera = null;
		setProblem(null);
		startCamera({ baseUrl: config.baseUrl, video: video.current, onCode, isStopped: () => stopped })
			.then(started =>
			{
				camera = started;
				setTorchOn(false);
				setTorch(() => started?.torch ?? null);
			})
			.catch(error => !stopped && setProblem(error.name === 'NotAllowedError' ? 'scan.notAllowed' : 'scan.noCamera'));

		return () =>
		{
			stopped = true;
			camera?.stop();
		};
	}, [visible]);

	const toggleTorch = async () =>
	{
		try
		{
			await torch(!torchOn);
			setTorchOn(!torchOn);
		}
		catch (error)
		{
			setTorch(null);
		}
	};

	if (problem)
	{
		return html`<p class="notice" role="alert">${t(problem)}</p>`;
	}

	return html`
		<div class="camera">
			<video ref=${video} muted playsinline aria-label=${t('scan.camera')}></video>
			<span class="camera-frame" aria-hidden="true"></span>
			${torch && html`<button class="button button-quiet camera-torch" type="button" aria-pressed=${String(torchOn)} onClick=${toggleTorch}>${t('scan.torch')}</button>`}
		</div>
		<p class="hint">${t('scan.aim')}</p>`;
}

function ManualCode({ t, onCode })
{
	const [text, setText] = useState('');
	const code = text.trim();

	return html`
		<form class="form" onSubmit=${event => { event.preventDefault(); onCode(code); }}>
			<label class="form-row">
				<span>${t('scan.manual')}</span>
				<input class="field" type="text" inputmode="numeric" autocomplete="off" value=${text} onInput=${event => setText(event.target.value)} />
			</label>
			<button class="button button-quiet" type="submit" disabled=${!code}>${t('scan.search')}</button>
		</form>`;
}

function ScannedProduct({ result, base, api, t, config, showToast, onChanged, onNext })
{
	const { details, barcode, conversions, grams } = result;
	const item = buildScanItem(details, { today: toIsoDate(new Date()), dueSoonDays: Number(config.userSettings?.stock_due_soon_days ?? 5) });
	const [buying, setBuying] = useState(item.amount <= 0);
	const { unit, factor, amount } = choosePurchaseUnit({ details, barcode, conversions, units: base.units, grams });
	const withUnit = (value, valueUnit) => `${formatAmount(value, config.locale)} ${unitName(valueUnit, value)}`;
	const price = lastPrice(details);
	const lastPriceText = price ? priceText(comparablePrice(price.price, price.unit), t, config) : t('scan.noPrice');
	const tracksDueDate = config.featureFlags.GROCY_FEATURE_FLAG_STOCK_BEST_BEFORE_DATE_TRACKING;

	const facts = [
		['product.amount', item.amount > 0 ? withUnit(item.amount, item.unit) : t('due.outOfStock')],
		['product.due', tracksDueDate && item.amount > 0 && html`
			${item.dueDate && html`<span>${formatDate(item.dueDate, config.locale)} </span>`}
			${item.status !== 'ok' && html`<span class=${'due due-' + item.status}>${dueText(item, t, config.locale)}</span>`}`],
		['scan.lastPurchase', details.last_purchased ? formatDate(details.last_purchased, config.locale) : t('scan.neverPurchased')],
		['scan.price', details.last_purchased && config.featureFlags.GROCY_FEATURE_FLAG_STOCK_PRICE_TRACKING && lastPriceText]
	].filter(([, value]) => value);

	const store = async ({ amount: bought, ...data }) =>
	{
		const { transactionId } = await purchase(api, item.id, { amount: Number((bought * factor).toFixed(6)), ...data });
		// Only a suggestion for the next time
		rememberShop(api, barcode, data.shopId).catch(() => {});
		showToast({
			text: t('toast.purchased', { amount: withUnit(bought, unit), name: item.name }),
			undo: async () => { await undoPurchase(api, item.id, transactionId); await onChanged(); }
		});
		setBuying(false);
		await onChanged();
	};

	return html`
		<div class="product-head">
			<${ProductImage} item=${item} baseUrl=${config.classicBase} />
			<h2>${item.name}</h2>
		</div>
		<dl class="facts">
			${facts.map(([key, value]) => html`<div key=${key}><dt>${t(key)}</dt><dd>${value}</dd></div>`)}
		</dl>
		${!item.canBook && html`<p class="hint">${t(item.product.no_own_stock === 1 ? 'scan.noOwnStock' : 'product.tare')}</p>`}
		${item.canBook && buying && html`
			<h3>${t('product.purchase')}</h3>
			${grams && html`<p class="hint">${t('scan.weight', { amount: formatAmount(grams, config.locale) })}</p>`}
			<${PurchaseForm} api=${api} t=${t} config=${config} product=${item.product} details=${details} shopId=${barcode?.shopping_location_id} unit=${unit} stockUnit=${item.unit} factor=${factor} locations=${base.locations} amount=${amount} compact onSubmit=${store} onCancel=${item.amount > 0 ? () => setBuying(false) : onNext} />`}
		${!(item.canBook && buying) && html`
			<div class="actions">
				<button class="button" type="button" onClick=${onNext}>${t('scan.next')}</button>
				${item.canBook && html`<button class="button button-quiet" type="button" onClick=${() => setBuying(true)}>${t('product.purchase')}</button>`}
			</div>`}
		<ul class="link-list">
			${item.amount > 0 && item.product.hide_on_stock_overview !== 1 && html`<li><a href=${'#/stock/' + item.id}>${t('scan.more')}</a></li>`}
			<li><a href=${`${config.classicBase}/product/${item.id}`}>${t('product.edit')}</a></li>
		</ul>`;
}

async function fetchPicture(url, code)
{
	const response = await fetch(url, { referrerPolicy: 'no-referrer', credentials: 'omit' });
	const blob = await response.blob();
	const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[blob.type];
	if (!response.ok || !extension)
	{
		throw new Error('picture');
	}
	// Grocy never overwrites pictures, so every attempt needs its own name
	return { fileName: `${code}-${Date.now()}.${extension}`, blob };
}

function NewProduct({ result, base, api, t, config, onCreated, onNext })
{
	const [picture, setPicture] = useState(null);
	const progress = useRef({});
	const linking = useAction(t);
	const [choosing, setChoosing] = useState(false);
	// Once stored, the product itself must not count as already existing
	const findExisting = name => progress.current.productId ? null : base.products.find(product => normalize(product.name) === normalize(name));

	useEffect(() =>
	{
		if (!result.imageUrl)
		{
			return;
		}

		let shown = null;
		let gone = false;
		fetchPicture(result.imageUrl, result.code)
			.then(loaded =>
			{
				if (!gone)
				{
					shown = URL.createObjectURL(loaded.blob);
					setPicture({ ...loaded, url: shown });
				}
			})
			.catch(() => {});
		return () =>
		{
			gone = true;
			shown && URL.revokeObjectURL(shown);
		};
	}, []);

	const linkTo = async product =>
	{
		await linkBarcode(api, product.id, result.code, product.qu_id_purchase);
		await onCreated(product.id, result.code);
	};
	const link = product => linking.run(() => linkTo(product));

	const nameNotice = name =>
	{
		const existing = findExisting(name);
		return existing && html`
			<div class="notice">
				<p>${t('scan.exists', { name: existing.name })}</p>
				${linking.error && html`<p class="notice notice-error" role="alert">${linking.error}</p>`}
				<button class="button" type="button" disabled=${linking.busy} onClick=${() => link(existing)}>${t('scan.link')}</button>
			</div>`;
	};

	const head = html`
		<h2>${t('scan.newTitle')}</h2>
		<p class="hint">${t(result.name ? 'scan.found' : result.lookupFailed ? 'scan.lookupFailed' : 'scan.notFound', { code: result.code })}</p>
		${picture && html`<img class="scan-picture" src=${picture.url} alt="" />`}
		<button class="button button-quiet button-wide" type="button" onClick=${() => setChoosing(true)}>${t('scan.linkOther')}</button>`;

	return html`<${ProductForm} head=${head} name=${result.name} nameNotice=${nameNotice} submitLabel=${t('scan.create')} api=${api} t=${t} config=${config}
		create=${(_, fields) => createProduct(api, { code: result.code, fields, picture, progress: progress.current })}
		onSaved=${({ id }) => onCreated(id, result.code)} onCancel=${onNext} />
		${choosing && html`
			<${AssignSheet} t=${t} name="" title=${t('scan.linkTitle')} hint=${t('scan.linkHint')} products=${base.products}
				onAssign=${linkTo} onClose=${() => setChoosing(false)} />`}`;
}

export function ScanView({ api, t, config, showToast })
{
	const [base, setBase] = useState(null);
	const [step, setStep] = useState({ name: 'camera' });
	const latest = useRef(0);
	const cameraAllowed = !config.featureFlags.GROCY_FEATURE_FLAG_DISABLE_BROWSER_BARCODE_CAMERA_SCANNING;

	useEffect(() => () => { latest.current = -1; }, []);

	const loadBase = async () =>
	{
		const [units, locations, groups, products] = await Promise.all(['quantity_units', 'locations', 'product_groups', 'products'].map(entity => api.get('/objects/' + entity)));
		const active = rows => rows.filter(row => row.active !== 0);
		const loaded = { units: active(units), locations: active(locations), groups: active(groups), products };
		setBase(loaded);
		return loaded;
	};

	// Only the newest request may change what is shown
	const show = async (load, retry) =>
	{
		const request = ++latest.current;
		try
		{
			const result = await load();
			if (request === latest.current)
			{
				setStep({ name: 'result', result, key: request });
			}
		}
		catch (error)
		{
			if (request === latest.current)
			{
				setStep({ name: 'error', error, retry });
			}
		}
	};

	const onCode = code =>
	{
		navigator.vibrate?.(60);
		setStep({ name: 'loading' });
		show(async () => (await Promise.all([lookupBarcode(api, code), base ?? loadBase()]))[0], () => onCode(code));
	};
	const next = () => { latest.current++; setStep({ name: 'camera' }); };
	const refresh = async ({ details, barcode, grams }) =>
	{
		const request = latest.current;
		const result = await loadScannedProduct(api, details.product.id, barcode, grams);
		if (request === latest.current)
		{
			setStep(current => current.name === 'result' ? { ...current, result } : current);
		}
	};
	const onCreated = (productId, code) =>
	{
		showToast({ text: t('toast.created') });
		return show(async () => (await Promise.all([loadScannedProduct(api, productId, null, parseWeightCode(code)?.grams), loadBase()]))[0], next);
	};

	const { result } = step;
	const shared = { result, base, api, t, config, onNext: next };

	return html`
		<div class="narrow">
			<a class="group-action" href="#/today">${t('scan.back')}</a>
			<header class="page-header"><h1>${t('scan.title')}</h1></header>
			${step.name === 'camera' && html`
				${cameraAllowed && html`<${Camera} t=${t} config=${config} onCode=${onCode} />`}
				<${ManualCode} t=${t} onCode=${onCode} />`}
			${step.name === 'loading' && html`<p class="notice" role="status">${t('scan.loading')}</p>`}
			${step.name === 'error' && html`
				<div class="notice notice-error" role="alert">
					<p>${errorText(step.error, t)}</p>
					<button class="button" type="button" onClick=${step.retry}>${t('error.retry')}</button>
					<button class="button button-quiet" type="button" onClick=${next}>${t('scan.next')}</button>
				</div>`}
			${step.name === 'result' && html`
				<section class="scan-result" key=${step.key}>
					${result.kind === 'product'
						? html`<${ScannedProduct} ...${shared} showToast=${showToast} onChanged=${() => refresh(result)} />`
						: html`<${NewProduct} ...${shared} onCreated=${onCreated} />`}
				</section>`}
		</div>`;
}
