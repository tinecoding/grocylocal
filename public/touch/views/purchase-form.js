import { html, useState } from '../vendor/preact-htm.js';
import { editableAmount, parseAmount, toIsoDate, unitName } from '../model/format.js';
import { NEVER_EXPIRES, defaultDueDate } from '../model/stock.js';
import { AmountInput, useAction } from '../ui.js';

// onSubmit({ amount, dueDate, locationId }) does the booking, a rejection is shown in the form
export function PurchaseForm({ t, config, product, unit, locations, amount: initialAmount, onSubmit, onCancel })
{
	const tracksDueDate = config.featureFlags.GROCY_FEATURE_FLAG_STOCK_BEST_BEFORE_DATE_TRACKING;
	const tracksLocation = config.featureFlags.GROCY_FEATURE_FLAG_STOCK_LOCATION_TRACKING;
	const [text, setText] = useState(editableAmount(initialAmount, config.locale));
	const [dueDate, setDueDate] = useState(tracksDueDate ? defaultDueDate(product, toIsoDate(new Date())) ?? '' : NEVER_EXPIRES);
	const [locationId, setLocationId] = useState(product.location_id);
	const { busy, error, run } = useAction(t);
	const amount = parseAmount(text);
	const never = dueDate === NEVER_EXPIRES;

	const submit = event =>
	{
		event.preventDefault();
		run(() => onSubmit({ amount, dueDate, locationId }));
	};

	return html`
		<form class="form" onSubmit=${submit}>
			<${AmountInput} value=${text} onChange=${setText} step=${1} unit=${unitName(unit, amount)} t=${t} locale=${config.locale} />
			${tracksDueDate && html`
				<label class="form-row">
					<span>${t('purchase.due')}</span>
					<input class="field" type="date" value=${never ? '' : dueDate} disabled=${never} onInput=${event => setDueDate(event.target.value)} />
				</label>
				<label class="form-check">
					<input type="checkbox" checked=${never} onChange=${event => setDueDate(event.target.checked ? NEVER_EXPIRES : '')} />
					<span>${t('purchase.never')}</span>
				</label>`}
			${tracksLocation && locations.length > 1 && html`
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
