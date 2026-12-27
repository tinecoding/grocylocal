import { html, useEffect, useState } from '../vendor/preact-htm.js';
import { loadPurchaseHelp } from '../actions.js';
import { NEVER_EXPIRES, editableAmount, formatAmount, parseAmount, toIsoDate, toLocaleTag, unitName } from '../model/format.js';
import { comparablePrice, latestShopPrices } from '../model/price.js';
import { shiftDate } from '../model/scan.js';
import { defaultDueDate } from '../model/stock.js';
import { AmountInput, useAction } from '../ui.js';

const shifts = [['purchase.minusDay', { days: -1 }], ['purchase.plusDay', { days: 1 }], ['purchase.plusWeek', { days: 7 }], ['purchase.plusMonth', { months: 1 }]];

export function priceText({ price, unit }, t, config)
{
	return t('scan.priceValue', { price: new Intl.NumberFormat(toLocaleTag(config.locale), { style: 'currency', currency: config.currency }).format(price), unit });
}

// "factor" converts the entered unit to the stock unit, "compact" only shows the location instead of asking for it.
// "details" of the product save loading them again, "shopId" is the shop of the barcode.
// onSubmit({ amount, dueDate, locationId, total, shopId }) does the booking, a rejection is shown in the form
export function PurchaseForm({ api, t, config, product, details, shopId: barcodeShop, unit, stockUnit = unit, factor = 1, compact = false, locations, amount: initialAmount, onSubmit, onCancel })
{
	const tracksDueDate = config.featureFlags.GROCY_FEATURE_FLAG_STOCK_BEST_BEFORE_DATE_TRACKING;
	const tracksPrice = config.featureFlags.GROCY_FEATURE_FLAG_STOCK_PRICE_TRACKING;
	const tracksLocation = config.featureFlags.GROCY_FEATURE_FLAG_STOCK_LOCATION_TRACKING;
	const [text, setText] = useState(editableAmount(initialAmount, config.locale));
	const [locationId, setLocationId] = useState(product.location_id);
	const today = toIsoDate(new Date());
	const dueDateAt = id => defaultDueDate(product, today, config.featureFlags.GROCY_FEATURE_FLAG_STOCK_PRODUCT_FREEZING ? locations.find(location => location.id === id) : null) ?? '';
	// null means: still the calculated date
	const [chosenDueDate, setDueDate] = useState(null);
	const dueDate = tracksDueDate ? chosenDueDate ?? dueDateAt(locationId) : NEVER_EXPIRES;
	const { busy, error, run } = useAction(t);
	const amount = parseAmount(text);
	const never = dueDate === NEVER_EXPIRES;
	const [totalText, setTotalText] = useState('');
	const total = parseAmount(totalText);
	const totalInvalid = totalText.trim() !== '' && total === null;
	const [help, setHelp] = useState({ shops: [], history: [], shopId: null });
	// undefined means: still the suggested shop
	const [chosenShop, setShop] = useState(undefined);
	const suggestedShop = help.shops.find(shop => shop.id === (barcodeShop ?? help.shopId))?.id ?? null;
	const shopId = chosenShop === undefined ? suggestedShop : chosenShop;
	const shopPrices = latestShopPrices(help.history, stockUnit);

	useEffect(() =>
	{
		if (tracksPrice)
		{
			loadPurchaseHelp(api, product.id, details).then(setHelp, () => {});
		}
	}, []);

	const location = locations.find(candidate => candidate.id === locationId);

	const submit = event =>
	{
		event.preventDefault();
		run(() => onSubmit({ amount, dueDate, locationId, total, shopId }));
	};

	return html`
		<form class="form" onSubmit=${submit}>
			<${AmountInput} value=${text} onChange=${setText} step=${1} unit=${unitName(unit, amount)} t=${t} locale=${config.locale} />
			${factor !== 1 && amount !== null && html`<p class="hint">${t('purchase.converted', { amount: formatAmount(amount * factor, config.locale), unit: unitName(stockUnit, amount * factor) })}</p>`}
			${tracksPrice && html`
				<label class="form-row">
					<span>${t('price.total', { currency: config.currency })}</span>
					<input class="field" type="text" inputmode="decimal" autocomplete="off" value=${totalText} aria-invalid=${String(totalInvalid)} onInput=${event => setTotalText(event.target.value)} />
				</label>
				${total !== null && amount !== null && html`<p class="hint" role="status">${t('price.equals', { price: priceText(comparablePrice(total / (amount * factor), stockUnit), t, config) })}</p>`}
				${totalInvalid && html`<p class="hint" role="alert">${t('price.invalid')}</p>`}
				${help.shops.length > 0 && html`
					<label class="form-row">
						<span>${t('price.shop')}</span>
						<select class="field" value=${shopId ?? ''} onChange=${event => setShop(Number(event.target.value) || null)}>
							<option value="">${t('price.noShop')}</option>
							${help.shops.map(shop => html`<option key=${shop.id} value=${shop.id}>${shop.name}</option>`)}
						</select>
					</label>`}
				${shopPrices.length > 0 && html`
					<p class="hint">${t('price.last')}</p>
					<ul class="shop-prices">
						${shopPrices.map(entry => html`<li key=${entry.shop}><span>${entry.shop}</span><span>${priceText(entry, t, config)}</span></li>`)}
					</ul>`}`}
			${tracksDueDate && html`
				<label class="form-row">
					<span>${t('purchase.due')}</span>
					<input class="field" type="date" value=${never ? '' : dueDate} disabled=${never} onInput=${event => setDueDate(event.target.value)} />
				</label>
				${!never && html`
					<div class="date-shifts" role="group" aria-label=${t('purchase.adjust')}>
						${shifts.map(([key, by]) => html`<button key=${key} class="button button-quiet" type="button" onClick=${() => setDueDate(shiftDate(dueDate || today, by))}>${t(key)}</button>`)}
					</div>`}
				<label class="form-check">
					<input type="checkbox" checked=${never} onChange=${event => setDueDate(event.target.checked ? NEVER_EXPIRES : '')} />
					<span>${t('purchase.never')}</span>
				</label>`}
			${tracksLocation && compact && location && html`<p class="hint">${t('purchase.location', { name: location.name })}</p>`}
			${tracksLocation && !compact && locations.length > 1 && html`
				<label class="form-row">
					<span>${t('product.location')}</span>
					<select class="field" value=${locationId} onChange=${event => setLocationId(Number(event.target.value))}>
						${locations.map(location => html`<option key=${location.id} value=${location.id}>${location.name}</option>`)}
					</select>
				</label>`}
			${error && html`<p class="notice notice-error" role="alert">${error}</p>`}
			<div class="actions">
				<button class="button" type="submit" disabled=${busy || amount === null || !dueDate || totalInvalid}>${t('purchase.submit')}</button>
				<button class="button button-quiet" type="button" disabled=${busy} onClick=${onCancel}>${t('purchase.back')}</button>
			</div>
		</form>`;
}
