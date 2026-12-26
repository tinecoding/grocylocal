import { html, useState } from '../vendor/preact-htm.js';
import { NEVER_EXPIRES, editableAmount, formatAmount, parseAmount, toIsoDate, unitName } from '../model/format.js';
import { shiftDate } from '../model/scan.js';
import { defaultDueDate } from '../model/stock.js';
import { AmountInput, useAction } from '../ui.js';

const shifts = [['purchase.minusDay', { days: -1 }], ['purchase.plusDay', { days: 1 }], ['purchase.plusWeek', { days: 7 }], ['purchase.plusMonth', { months: 1 }]];

// "factor" converts the entered unit to the stock unit, "compact" only shows the location instead of asking for it.
// onSubmit({ amount, dueDate, locationId }) does the booking, a rejection is shown in the form
export function PurchaseForm({ t, config, product, unit, stockUnit, factor = 1, compact = false, locations, amount: initialAmount, onSubmit, onCancel })
{
	const tracksDueDate = config.featureFlags.GROCY_FEATURE_FLAG_STOCK_BEST_BEFORE_DATE_TRACKING;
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

	const location = locations.find(candidate => candidate.id === locationId);

	const submit = event =>
	{
		event.preventDefault();
		run(() => onSubmit({ amount, dueDate, locationId }));
	};

	return html`
		<form class="form" onSubmit=${submit}>
			<${AmountInput} value=${text} onChange=${setText} step=${1} unit=${unitName(unit, amount)} t=${t} locale=${config.locale} />
			${factor !== 1 && amount !== null && html`<p class="hint">${t('purchase.converted', { amount: formatAmount(amount * factor, config.locale), unit: unitName(stockUnit, amount * factor) })}</p>`}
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
				<button class="button" type="submit" disabled=${busy || amount === null || !dueDate}>${t('purchase.submit')}</button>
				<button class="button button-quiet" type="button" disabled=${busy} onClick=${onCancel}>${t('purchase.back')}</button>
			</div>
		</form>`;
}
