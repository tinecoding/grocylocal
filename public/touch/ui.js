import { once } from './actions.js';
import { errorText } from './i18n.js';
import { editableAmount, stepAmount } from './model/format.js';
import { html, useEffect, useLayoutEffect, useRef, useState } from './vendor/preact-htm.js';

export function pictureUrl(baseUrl, fileName, { folder = 'productpictures', width = 200 } = {})
{
	// Some imports store the address of a picture instead of a file
	if (/^https?:\/\//i.test(fileName))
	{
		return fileName;
	}

	const base64 = btoa(String.fromCharCode(...new TextEncoder().encode(fileName)));
	return `${baseUrl}/api/files/${folder}/${encodeURIComponent(base64)}${width ? `?force_serve_as=picture&best_fit_width=${width}` : ''}`;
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

const TOAST_DURATION = 8000;

export function useToast(t)
{
	const [toast, setToast] = useState(null);

	useEffect(() =>
	{
		if (toast)
		{
			const timer = setTimeout(() => setToast(null), TOAST_DURATION);
			return () => clearTimeout(timer);
		}
	}, [toast]);

	const runUndo = async () =>
	{
		// Removing the toast first makes a second tap impossible
		setToast(null);
		try
		{
			await toast.undo();
			setToast({ text: toast.undoneText ?? t('toast.undone') });
		}
		catch (error)
		{
			setToast({ text: errorText(error, t), isError: true });
		}
	};

	const element = html`
		<div class="toast-area" role="status">
			${toast && html`
				<div class=${'toast' + (toast.isError ? ' toast-error' : '')}>
					<span>${toast.text}</span>
					${toast.undo && html`<button type="button" onClick=${runUndo}>${t('toast.undo')}</button>`}
				</div>`}
		</div>`;

	return [element, setToast];
}

export function AmountInput({ value, onChange, step, unit, t, locale })
{
	const move = direction => onChange(editableAmount(stepAmount(value, direction, step), locale));

	return html`
		<div class="amount">
			<button class="amount-step" type="button" aria-label=${t('amount.less')} onClick=${() => move(-1)}>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
			</button>
			<label class="amount-value">
				<input type="text" inputmode="decimal" autocomplete="off" aria-label=${t('product.amount')} value=${value} onFocus=${event => event.target.select()} onInput=${event => onChange(event.target.value)} />
				<span>${unit}</span>
			</label>
			<button class="amount-step" type="button" aria-label=${t('amount.more')} onClick=${() => move(1)}>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
			</button>
		</div>`;
}

// Runs one booking at a time and keeps its error for display
export function useAction(t)
{
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState(null);
	const guarded = useRef(null);

	guarded.current ??= once(async action =>
	{
		setBusy(true);
		setError(null);
		try
		{
			await action();
		}
		catch (reason)
		{
			setError(errorText(reason, t));
		}
		finally
		{
			setBusy(false);
		}
	});

	return { busy, error, run: guarded.current };
}
