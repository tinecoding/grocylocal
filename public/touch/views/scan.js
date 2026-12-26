import { html, useEffect, useRef, useState } from '../vendor/preact-htm.js';
import { createProduct, linkBarcode, loadScannedProduct, lookupBarcode, purchase, undoPurchase } from '../actions.js';
import { startCamera } from '../camera.js';
import { errorText } from '../i18n.js';
import { NEVER_EXPIRES, formatAmount, normalize, toIsoDate, toLocaleTag, unitName } from '../model/format.js';
import { buildScanItem, choosePurchaseUnit, lastPrice } from '../model/scan.js';
import { dueText } from '../model/stock.js';
import { ProductImage, useAction } from '../ui.js';
import { PurchaseForm } from './purchase-form.js';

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
	const { details, barcode, conversions } = result;
	const item = buildScanItem(details, { today: toIsoDate(new Date()), dueSoonDays: Number(config.userSettings?.stock_due_soon_days ?? 5) });
	const [buying, setBuying] = useState(item.amount <= 0);
	const { unit, factor, amount } = choosePurchaseUnit({ details, barcode, conversions, units: base.units });
	const withUnit = (value, valueUnit) => `${formatAmount(value, config.locale)} ${unitName(valueUnit, value)}`;
	const price = lastPrice(details);
	const priceText = price
		? t('scan.priceValue', { price: new Intl.NumberFormat(toLocaleTag(config.locale), { style: 'currency', currency: config.currency }).format(price.price), unit: price.unit.name })
		: t('scan.noPrice');
	const tracksDueDate = config.featureFlags.GROCY_FEATURE_FLAG_STOCK_BEST_BEFORE_DATE_TRACKING;

	const facts = [
		['product.amount', item.amount > 0 ? withUnit(item.amount, item.unit) : t('due.outOfStock')],
		['product.due', tracksDueDate && item.amount > 0 && html`
			${item.dueDate && html`<span>${formatDate(item.dueDate, config.locale)} </span>`}
			${item.status !== 'ok' && html`<span class=${'due due-' + item.status}>${dueText(item, t, config.locale)}</span>`}`],
		['scan.lastPurchase', details.last_purchased ? formatDate(details.last_purchased, config.locale) : t('scan.neverPurchased')],
		['scan.price', details.last_purchased && config.featureFlags.GROCY_FEATURE_FLAG_STOCK_PRICE_TRACKING && priceText]
	].filter(([, value]) => value);

	const store = async ({ amount: bought, dueDate, locationId }) =>
	{
		const { transactionId } = await purchase(api, item.id, { amount: Number((bought * factor).toFixed(6)), dueDate, locationId });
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
			<${PurchaseForm} t=${t} config=${config} product=${item.product} unit=${unit} stockUnit=${item.unit} factor=${factor} locations=${base.locations} amount=${amount} compact onSubmit=${store} onCancel=${item.amount > 0 ? () => setBuying(false) : onNext} />`}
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
	const preset = (name, options) =>
	{
		const id = Number(config.userSettings?.['product_presets_' + name]);
		return options.some(option => option.id === id) ? id : null;
	};
	const presetDays = Number(config.userSettings?.product_presets_default_due_days ?? 0);
	const [name, setName] = useState(result.name);
	const [locationId, setLocationId] = useState(preset('location_id', base.locations) ?? base.locations[0]?.id);
	const [unitId, setUnitId] = useState(preset('qu_id', base.units) ?? base.units[0]?.id);
	const [groupId, setGroupId] = useState(preset('product_group_id', base.groups));
	const [days, setDays] = useState(presetDays > 0 ? String(presetDays) : '');
	const [never, setNever] = useState(presetDays === -1);
	const [picture, setPicture] = useState(null);
	const progress = useRef({});
	const { busy, error, run } = useAction(t);
	const tracksDueDate = config.featureFlags.GROCY_FEATURE_FLAG_STOCK_BEST_BEFORE_DATE_TRACKING;
	const validDays = never || !tracksDueDate || /^\d{0,5}$/.test(days.trim());
	const existing = progress.current.productId ? null : base.products.find(product => normalize(product.name) === normalize(name));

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

	const submit = event =>
	{
		event.preventDefault();
		run(async () =>
		{
			const dueDays = never ? -1 : Number(days.trim() || 0);
			const productId = await createProduct(api, { code: result.code, data: { name: name.trim(), locationId, unitId, groupId, dueDays, picture }, progress: progress.current });
			await onCreated(productId);
		});
	};
	const link = () => run(async () =>
	{
		await linkBarcode(api, existing.id, result.code, existing.qu_id_purchase);
		await onCreated(existing.id);
	});
	const select = (label, value, onChange, options, empty) => html`
		<label class="form-row">
			<span>${t(label)}</span>
			<select class="field" value=${value ?? ''} onChange=${event => onChange(event.target.value ? Number(event.target.value) : null)}>
				${empty && html`<option value="">${t(empty)}</option>`}
				${options.map(option => html`<option key=${option.id} value=${option.id}>${option.name}</option>`)}
			</select>
		</label>`;

	return html`
		<h2>${t('scan.newTitle')}</h2>
		<p class="hint">${t(result.name ? 'scan.found' : result.lookupFailed ? 'scan.lookupFailed' : 'scan.notFound', { code: result.code })}</p>
		${picture && html`<img class="scan-picture" src=${picture.url} alt="" />`}
		<form class="form" onSubmit=${submit}>
			<label class="form-row">
				<span>${t('scan.name')}</span>
				<input class="field" type="text" autocomplete="off" value=${name} onInput=${event => setName(event.target.value)} />
			</label>
			${existing && html`
				<div class="notice">
					<p>${t('scan.exists', { name: existing.name })}</p>
					<button class="button" type="button" disabled=${busy} onClick=${link}>${t('scan.link')}</button>
				</div>`}
			${select('product.location', locationId, setLocationId, base.locations)}
			${select('scan.unit', unitId, setUnitId, base.units)}
			${base.groups.length > 0 && select('scan.group', groupId, setGroupId, base.groups, 'scan.noGroup')}
			${tracksDueDate && html`
				<label class="form-row">
					<span>${t('scan.days')}</span>
					<input class="field" type="text" inputmode="numeric" autocomplete="off" value=${never ? '' : days} disabled=${never} onInput=${event => setDays(event.target.value)} />
				</label>
				<label class="form-check">
					<input type="checkbox" checked=${never} onChange=${event => setNever(event.target.checked)} />
					<span>${t('product.noDueDate')}</span>
				</label>`}
			${error && html`<p class="notice notice-error" role="alert">${error}</p>`}
			${busy && html`<p class="hint" role="status">${t('scan.saving')}</p>`}
			<div class="actions">
				<button class="button" type="submit" disabled=${busy || !name.trim() || existing || !validDays || !locationId || !unitId}>${t('scan.create')}</button>
				<button class="button button-quiet" type="button" disabled=${busy} onClick=${onNext}>${t('purchase.back')}</button>
			</div>
		</form>`;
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
	const refresh = async ({ details, barcode }) =>
	{
		const request = latest.current;
		const result = await loadScannedProduct(api, details.product.id, barcode);
		if (request === latest.current)
		{
			setStep(current => current.name === 'result' ? { ...current, result } : current);
		}
	};
	const onCreated = productId =>
	{
		showToast({ text: t('toast.created') });
		return show(async () => (await Promise.all([loadScannedProduct(api, productId), loadBase()]))[0], next);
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
