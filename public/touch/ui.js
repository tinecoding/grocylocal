import { html, useEffect, useLayoutEffect, useRef, useState } from './vendor/preact-htm.js';

export function pictureUrl(baseUrl, fileName)
{
	const base64 = btoa(String.fromCharCode(...new TextEncoder().encode(fileName)));
	return `${baseUrl}/api/files/productpictures/${encodeURIComponent(base64)}?force_serve_as=picture&best_fit_width=200`;
}

export function initial(name)
{
	return [...name.trim()][0]?.toUpperCase() ?? '?';
}

export function useMediaQuery(query)
{
	const [matches, setMatches] = useState(() => window.matchMedia(query).matches);

	useEffect(() =>
	{
		const list = window.matchMedia(query);
		const update = () => setMatches(list.matches);
		update();
		list.addEventListener('change', update);
		return () => list.removeEventListener('change', update);
	}, [query]);

	return matches;
}

// Grocy refuses to scale very large photos, so a failing picture is a normal case
export function ProductImage({ item, baseUrl })
{
	const [failedPicture, setFailedPicture] = useState(null);

	if (!item.picture || failedPicture === item.picture)
	{
		return html`<span class="picture picture-initial" aria-hidden="true">${initial(item.name)}</span>`;
	}

	return html`<img class="picture" src=${pictureUrl(baseUrl, item.picture)} alt="" loading="lazy" onError=${() => setFailedPicture(item.picture)} />`;
}

export function Sheet({ onClose, title, closeLabel, children })
{
	const dialog = useRef(null);

	useLayoutEffect(() =>
	{
		const element = dialog.current;
		element.showModal();
		return () => element.close();
	}, []);

	return html`
		<dialog class="sheet" ref=${dialog} aria-label=${title}
			onCancel=${event => { event.preventDefault(); onClose(); }}
			onClick=${event => event.target === dialog.current && onClose()}>
			<div class="sheet-body">
				<button class="sheet-close" type="button" aria-label=${closeLabel} onClick=${onClose}>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
				</button>
				${children}
			</div>
		</dialog>`;
}
