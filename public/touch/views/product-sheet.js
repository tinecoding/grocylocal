import { html, useRef, useState } from '../vendor/preact-htm.js';
import { addToList, consume, dropDueDates, open, purchase, undoAll, undoPurchase } from '../actions.js';
import { editableAmount, formatAmount, limitToStock, parseAmount, unitName } from '../model/format.js';
import { currentListId } from '../model/shopping.js';
import { dueText } from '../model/stock.js';
import { AmountInput, ProductImage, useAction } from '../ui.js';
import { MoveForm, OpenForm, PlaceList, PlaceSelect } from './places.js';
import { PurchaseForm } from './purchase-form.js';

// Opening a product adds a history entry, so the back button closes the sheet
export function useProductSheet({ area, keepOpen, api, reload, showToast })
{
	const openedFromList = useRef(false);

	const close = () =>
	{
		if (openedFromList.current && !keepOpen)
		{
			openedFromList.current = false;
			window.history.back();
		}
		else
		{
			window.location.replace('#/' + area);
		}
	};

	const onBooked = async ({ text, undo }) =>
	{
		if (!keepOpen)
		{
			close();
		}
		showToast({ text, undo: undo && (async () => { await undo(); await reload(); }) });
		await reload();
	};

	return { onSelect: () => { openedFromList.current = true; }, close, onBooked };
}

export function ProductDetails({ item, locations, api, t, config, onBooked })
{
	const flags = config.featureFlags;
	const [mode, setMode] = useState('details');
	const [fromId, setFromId] = useState(null);
	const [moving, setMoving] = useState(null);
	const tracksPlaces = flags.GROCY_FEATURE_FLAG_STOCK_LOCATION_TRACKING;
	const canChoose = tracksPlaces && item.placesKnown && item.places.length > 1;
	// The chosen place may be empty after a booking
	const from = canChoose ? item.places.find(place => place.id === fromId) ?? item.places.find(place => place.id === item.consumeFrom) : null;
	const available = from?.amount ?? item.amount;
	const [text, setText] = useState(editableAmount(available > 0 ? Math.min(item.quickConsume, available) : item.quickConsume, config.locale));
	const { busy, error, run } = useAction(t);
	const amount = limitToStock(parseAmount(text), available);
	const unopened = item.amount - item.amountOpened;
	const withUnit = value => `${formatAmount(value, config.locale)} ${unitName(item.unit, value)}`;

	const facts = [
		['product.amount', withUnit(item.amount)],
		['product.opened', item.amountOpened > 0 && withUnit(item.amountOpened)],
		['product.missing', item.missingAmount > 0 && withUnit(item.missingAmount)],
		['product.due', item.amount > 0 && dueText(item, t, config.locale)],
		['product.location', !(tracksPlaces && item.places.length > 0) && item.locations.map(location => location.name).join(', ')]
	].filter(([, value]) => value);
	const links = [
		['product.consume', `/consume?product=${item.id}`, !item.canBook],
		['product.purchase', `/purchase?product=${item.id}`, !item.canBook],
		['product.inventory', `/inventory?product=${item.id}`, true],
		['product.journal', `/stockjournal?product=${item.id}`, true],
		['product.edit', `/product/${item.id}`, true]
	].filter(([, , visible]) => visible);

	const head = html`
		<div class="product-head">
			<${ProductImage} item=${item} baseUrl=${config.classicBase} />
			<h2>${item.name}</h2>
		</div>`;

	if (mode === 'purchase')
	{
		const store = async data =>
		{
			const { transactionId } = await purchase(api, item.id, data);
			setMode('details');
			await onBooked({ text: t('toast.purchased', { amount: withUnit(data.amount), name: item.name }), undo: () => undoPurchase(api, item.id, transactionId) });
		};

		return html`
			${head}
			<${PurchaseForm} api=${api} t=${t} config=${config} product=${item.product} unit=${item.unit} locations=${locations} amount=${item.missingAmount || 1} onSubmit=${store} onCancel=${() => setMode('details')} />`;
	}

	if (mode === 'move')
	{
		return html`${head}<${MoveForm} item=${item} place=${moving} locations=${locations} api=${api} t=${t} config=${config} onBooked=${onBooked} onDone=${() => setMode('details')} />`;
	}
	if (mode === 'open' && item.canOpen)
	{
		return html`${head}<${OpenForm} item=${item} amount=${Math.min(amount ?? 1, unopened)} locations=${locations} api=${api} t=${t} config=${config} onBooked=${onBooked} onDone=${() => setMode('details')} />`;
	}

	const book = (action, message, place) => () => run(async () =>
	{
		const { transactions } = await action(api, item, amount, place);
		await onBooked({ text: t(message, { amount: withUnit(amount), name: item.name }), undo: () => undoAll(api, transactions) });
	});
	const list = () => run(async () =>
	{
		await addToList(api, item.id, amount, currentListId());
		await onBooked({ text: t('toast.listed', { name: item.name }) });
	});
	const removeDueDate = () => run(async () =>
	{
		await dropDueDates(api, item.id);
		setMode('details');
		await onBooked({ text: t('toast.cleaned') });
	});
	const inStock = item.amount > 0;
	// Only asks when there is something to choose
	const asksOnOpen = tracksPlaces && item.placesKnown && (item.places.length > 1 || item.openTo !== null);

	if (mode === 'dueDate')
	{
		return html`
			${head}
			<h3 class="question">${t('cleanup.question')}</h3>
			<p class="hint">${t('cleanup.hint')}</p>
			${error && html`<p class="notice notice-error" role="alert">${error}</p>`}
			<div class="actions">
				<button class="button" type="button" disabled=${busy} onClick=${removeDueDate}>${t('cleanup.confirm')}</button>
				<button class="button button-quiet" type="button" disabled=${busy} onClick=${() => setMode('details')}>${t('purchase.back')}</button>
			</div>`;
	}

	return html`
		${head}
		${item.canBook && html`
			<${AmountInput} value=${text} onChange=${setText} step=${item.quickConsume} unit=${unitName(item.unit, amount)} t=${t} locale=${config.locale} />
			${inStock && amount > available && html`<p class="hint" role="status">${t(from ? 'place.onlyThere' : 'product.onlyInStock', { amount: withUnit(available) })}</p>`}
			${from && html`<${PlaceSelect} label=${t('place.consumeFrom')} places=${item.places} value=${from.id} onChange=${setFromId} t=${t} config=${config} />`}
			${error && html`<p class="notice notice-error" role="alert">${error}</p>`}
			<div class="actions">
				${inStock && html`<button class="button" type="button" disabled=${busy || amount === null || amount > available} onClick=${book(consume, 'toast.consumed', from)}>${t('product.consume')}</button>`}
				${inStock && item.canOpen && flags.GROCY_FEATURE_FLAG_STOCK_PRODUCT_OPENED_TRACKING && html`
					<button class="button button-quiet" type="button" disabled=${busy || (!asksOnOpen && (amount === null || amount > unopened))} onClick=${asksOnOpen ? () => setMode('open') : book(open, 'toast.opened')}>${t(asksOnOpen ? 'place.open' : 'product.open')}</button>`}
				<button class="button button-quiet" type="button" disabled=${busy} onClick=${() => setMode('purchase')}>${t('product.purchase')}</button>
				${flags.GROCY_FEATURE_FLAG_SHOPPINGLIST && html`
					<button class="button button-quiet" type="button" disabled=${busy || amount === null} onClick=${list}>${t('product.addToList')}</button>`}
			</div>`}
		${!item.canBook && html`<p class="hint">${t('product.tare')}</p>`}
		<dl class="facts">
			${facts.map(([key, value]) => html`<div key=${key}><dt>${t(key)}</dt><dd>${value}</dd></div>`)}
		</dl>
		${tracksPlaces && item.places.length > 0 && html`<${PlaceList} item=${item} t=${t} config=${config} onMove=${place => { setMoving(place); setMode('move'); }} />`}
		${flags.GROCY_FEATURE_FLAG_STOCK_BEST_BEFORE_DATE_TRACKING && item.ownAmount > 0 && item.daysLeft !== null && html`
			<button class="button button-quiet button-wide button-after-facts" type="button" onClick=${() => setMode('dueDate')}>${t('product.noDueDate')}</button>`}
		<h3>${t('product.classic')}</h3>
		<ul class="link-list">
			${links.map(([key, path]) => html`<li key=${key}><a href=${config.classicBase + path}>${t(key)}</a></li>`)}
		</ul>`;
}
