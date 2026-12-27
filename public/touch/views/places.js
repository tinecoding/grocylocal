import { html, useState } from '../vendor/preact-htm.js';
import { open, transfer, undoAll } from '../actions.js';
import { editableAmount, formatAmount, limitToStock, parseAmount, unitName } from '../model/format.js';
import { placeAmountText } from '../model/stock.js';
import { AmountInput, useAction } from '../ui.js';

export function PlaceSelect({ label, places, value, onChange, t, config })
{
	return html`
		<label class="form-row">
			<span>${label}</span>
			<select class="field" value=${value} onChange=${event => onChange(Number(event.target.value))}>
				${places.map(place => html`<option key=${place.id} value=${place.id}>${t('place.option', { name: place.name, amount: placeAmountText(place, t, config.locale) })}</option>`)}
			</select>
		</label>`;
}

// Where a product is. What belongs to sub products can only be moved there.
export function PlaceList({ item, t, config, onMove })
{
	return html`
		<h3>${t('place.title')}</h3>
		<ul class="places">
			${item.places.map(place => html`
				<li key=${place.id} class="place">
					<span class="place-name">${place.name}</span>
					<strong>${item.placesKnown && `${placeAmountText(place, t, config.locale)}`}</strong>
					${item.canBook && place.ownAmount > 0 && html`<button class="button button-quiet" type="button" aria-label=${t('place.moveFrom', { name: place.name })} onClick=${() => onMove(place)}>${t('product.transfer')}</button>`}
				</li>`)}
		</ul>
		${item.children.length > 0 && html`
			<p class="hint">${t(item.placesKnown ? 'place.children' : 'place.unknown')}</p>
			<ul class="link-list">
				${item.children.map(child => html`<li key=${child.id}><a href=${'#/stock/' + child.id}>${child.name}</a></li>`)}
			</ul>`}`;
}

// A tap on the destination moves at once, it can be undone
export function MoveForm({ item, place, locations, api, t, config, onBooked, onDone })
{
	const [text, setText] = useState(editableAmount(Math.min(item.quickConsume, place.ownAmount), config.locale));
	const { busy, error, run } = useAction(t);
	const amount = limitToStock(parseAmount(text), place.ownAmount);
	const isValid = amount !== null && amount <= place.ownAmount;
	const withUnit = value => `${formatAmount(value, config.locale)} ${unitName(item.unit, value)}`;
	const used = id => item.places.some(other => other.id === id);
	const targets = locations.filter(({ id }) => id !== place.id).sort((a, b) => used(b.id) - used(a.id) || a.name.localeCompare(b.name, 'de'));

	const move = target => run(async () =>
	{
		const { transactions } = await transfer(api, item.id, amount, place.id, target.id);
		onDone();
		await onBooked({ text: t('toast.moved', { amount: withUnit(amount), name: item.name, place: target.name }), undo: () => undoAll(api, transactions) });
	});

	return html`
		<h3 class="question">${t('place.moveFrom', { name: place.name })}</h3>
		<${AmountInput} value=${text} onChange=${setText} step=${item.quickConsume} unit=${unitName(item.unit, amount)} t=${t} locale=${config.locale} />
		${amount > place.ownAmount && html`<p class="hint" role="status">${t('place.onlyThere', { amount: withUnit(place.ownAmount) })}</p>`}
		${place.ownUnopened < place.ownAmount && place.ownUnopened > 0 && html`<p class="hint">${t('place.openedFirst')}</p>`}
		${error && html`<p class="notice notice-error" role="alert">${error}</p>`}
		<h3 class="question">${t('place.target')}</h3>
		<div class="place-targets">
			${targets.map(target => html`<button key=${target.id} class="button button-quiet" type="button" disabled=${busy || !isValid} onClick=${() => move(target)}>${target.name}</button>`)}
		</div>
		<div class="actions"><button class="button button-quiet" type="button" disabled=${busy} onClick=${onDone}>${t('purchase.back')}</button></div>`;
}

export function OpenForm({ item, amount: initialAmount, locations, api, t, config, onBooked, onDone })
{
	const sources = item.places.filter(place => place.amount - place.opened > 1e-6);
	const [fromId, setFromId] = useState((sources.find(place => place.opened === 0) ?? sources[0]).id);
	const [toId, setToId] = useState(item.openTo);
	const [text, setText] = useState(editableAmount(initialAmount, config.locale));
	const { busy, error, run } = useAction(t);
	const place = sources.find(({ id }) => id === fromId) ?? sources[0];
	const unopened = Number((place.amount - place.opened).toFixed(6));
	const amount = limitToStock(parseAmount(text), unopened);
	const withUnit = value => `${formatAmount(value, config.locale)} ${unitName(item.unit, value)}`;

	const submit = () => run(async () =>
	{
		const { transactions } = await open(api, item, amount, { place, to: toId ?? place.id });
		onDone();
		await onBooked({ text: t('toast.opened', { amount: withUnit(amount), name: item.name }), undo: () => undoAll(api, transactions) });
	});

	return html`
		<h3 class="question">${t('product.open')}</h3>
		<${AmountInput} value=${text} onChange=${setText} step=${item.quickOpen || 1} unit=${unitName(item.unit, amount)} t=${t} locale=${config.locale} />
		${amount > unopened && html`<p class="hint" role="status">${t('place.onlyUnopened', { amount: withUnit(unopened) })}</p>`}
		<${PlaceSelect} label=${t('place.from')} places=${sources} value=${place.id} onChange=${setFromId} t=${t} config=${config} />
		<label class="form-row">
			<span>${t('place.openedTo')}</span>
			<select class="field" value=${toId ?? ''} onChange=${event => setToId(event.target.value ? Number(event.target.value) : null)}>
				<option value="">${t('place.stay')}</option>
				${locations.map(location => html`<option key=${location.id} value=${location.id}>${location.name}</option>`)}
			</select>
		</label>
		${error && html`<p class="notice notice-error" role="alert">${error}</p>`}
		<div class="actions">
			<button class="button" type="button" disabled=${busy || amount === null || amount > unopened} onClick=${submit}>${t('product.open')}</button>
			<button class="button button-quiet" type="button" disabled=${busy} onClick=${onDone}>${t('purchase.back')}</button>
		</div>`;
}
