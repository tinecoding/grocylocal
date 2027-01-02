import { html, useCallback, useEffect, useRef, useState } from '../vendor/preact-htm.js';
import { addToList, assignListItem, restoreListItem, storeListItem, undoPurchase } from '../actions.js';
import { errorText } from '../i18n.js';
import { createLoader } from '../loader.js';
import { loadConversions } from '../model/conversions.js';
import { formatAmount, unitName } from '../model/format.js';
import { buildShoppingList, currentListId, currentSort, dayText, findProduct, pickList, rememberListId, rememberSort, SORTS, suggestProducts } from '../model/shopping.js';
import { Sheet, useAction } from '../ui.js';
import { AssignSheet } from './assign-sheet.js';
import { PurchaseForm } from './purchase-form.js';

async function loadShopping(api)
{
	const [items, lists, products, groups, units, direct, locations] = await Promise.all([
		api.get('/objects/shopping_list'),
		api.get('/objects/shopping_lists'),
		api.get('/objects/products'),
		api.get('/objects/product_groups'),
		api.get('/objects/quantity_units'),
		api.get('/objects/quantity_unit_conversions'),
		api.get('/objects/locations')
	]);
	const conversions = await loadConversions(api, { items, products, direct });

	return { items, lists, products, groups, units, conversions, locations: locations.filter(location => location.active === 1) };
}

function ItemRow({ item, t, config, onToggle, onStore, onAssign })
{
	return html`
		<li class="shopping-item">
			<button class="shopping-row" type="button" role="checkbox" aria-checked=${String(item.done)} onClick=${() => onToggle(item)}>
				<svg class="check" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" />${item.done && html`<path d="M7.5 12.5l3 3 6-6.5" />`}</svg>
				<span class="shopping-text">
					<span class="stock-name">${item.title}</span>
					${item.note && html`<span class="stock-location">${item.note}</span>`}
				</span>
				${(item.unit || item.amount !== 1) && html`<span class="shopping-amount">${formatAmount(item.displayAmount, config.locale)} ${unitName(item.unit, item.displayAmount)}</span>`}
			</button>
			${onStore && html`<button class="button button-quiet shopping-store" type="button" aria-label=${`${t('shopping.store')}: ${item.title}`} onClick=${() => onStore(item)}>${t('shopping.store')}</button>`}
			${onAssign && html`<button class="button button-quiet shopping-store" type="button" aria-label=${`${t('shopping.assign')}: ${item.title}`} onClick=${() => onAssign(item)}>${t('shopping.assign')}</button>`}
		</li>`;
}

export function ShoppingView({ api, t, config, showToast })
{
	const [data, setData] = useState(null);
	const [error, setError] = useState(null);
	const [chosenListId, setChosenListId] = useState(currentListId);
	const [sort, setSort] = useState(currentSort);
	const [text, setText] = useState('');
	const [storing, setStoring] = useState(null);
	const [assigning, setAssigning] = useState(null);
	const [confirming, setConfirming] = useState(false);
	const saving = useRef(new Set());
	const input = useRef(null);
	const [loader] = useState(() => createLoader(() => loadShopping(api)));
	const adding = useAction(t);
	const clearing = useAction(t);

	const reload = useCallback(async () =>
	{
		try
		{
			await loader.run(loaded =>
			{
				setData(loaded);
				// The product details add to the remembered list, so it has to exist
				rememberListId(pickList(loaded.lists, currentListId()).id);
			});
			setError(null);
		}
		catch (reason)
		{
			setError(reason);
		}
	}, []);

	useEffect(() =>
	{
		reload();

		const onVisible = () => document.visibilityState === 'visible' && reload();
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	}, []);

	const errorBox = error && html`
		<div class="notice notice-error" role="alert">
			<p>${errorText(error, t)}</p>
			<button class="button" type="button" onClick=${reload}>${t('error.retry')}</button>
		</div>`;

	if (!data)
	{
		return html`
			<header class="page-header"><h1>${t('shopping.title')}</h1></header>
			${errorBox ?? html`<p class="notice" role="status">${t('shopping.loading')}</p>`}`;
	}

	const list = pickList(data.lists, chosenListId);
	const { sections, done } = buildShoppingList({ ...data, listId: list.id, sort });
	const suggestions = suggestProducts(data.products, text);

	const chooseList = id =>
	{
		rememberListId(id);
		setChosenListId(id);
	};

	const chooseSort = value =>
	{
		rememberSort(value);
		setSort(value);
	};

	const sectionTitle = name => name === null ? t('shopping.other') : sort === 'date' ? dayText(name, t, config.locale) : name;

	const setDone = (id, value) => setData(current => ({ ...current, items: current.items.map(entry => entry.id === id ? { ...entry, done: value } : entry) }));

	const toggle = async item =>
	{
		if (saving.current.has(item.id))
		{
			return;
		}

		saving.current.add(item.id);
		loader.changed();
		const value = item.done ? 0 : 1;
		setDone(item.id, value);
		try
		{
			await api.put(`/objects/shopping_list/${item.id}`, { done: value });
		}
		catch (reason)
		{
			setDone(item.id, 1 - value);
			showToast({ text: errorText(reason, t), isError: true });
		}
		finally
		{
			saving.current.delete(item.id);
			loader.changed();
		}
	};

	const add = product => adding.run(async () =>
	{
		if (product)
		{
			await addToList(api, product.id, 1, list.id);
		}
		else
		{
			await api.post('/objects/shopping_list', { note: text.trim(), amount: 1, shopping_list_id: list.id });
		}
		setText('');
		input.current?.focus();
		await reload();
	});

	const submit = event =>
	{
		event.preventDefault();
		if (text.trim())
		{
			add(findProduct(data.products, text));
		}
	};

	const addMissing = () => adding.run(async () =>
	{
		await api.post('/stock/shoppinglist/add-missing-products', { list_id: list.id });
		showToast({ text: t('toast.missingAdded') });
		await reload();
	});

	const clear = () => clearing.run(async () =>
	{
		await api.post('/stock/shoppinglist/clear', { list_id: list.id, done_only: true });
		setConfirming(false);
		await reload();
	});

	const store = async purchaseData =>
	{
		const { item } = storing;
		const { transactionId, removeError } = await storeListItem(api, item.entry, purchaseData);
		const amount = `${formatAmount(purchaseData.amount, config.locale)} ${unitName(storing.stockUnit, purchaseData.amount)}`;
		setStoring(null);
		showToast({
			text: removeError ? t('toast.notRemoved', { reason: errorText(removeError, t) }) : t('toast.purchased', { amount, name: item.title }),
			isError: Boolean(removeError),
			undo: async () =>
			{
				await undoPurchase(api, item.entry.product_id, transactionId);
				if (!removeError)
				{
					await restoreListItem(api, item.entry);
				}
				await reload();
			}
		});
		await reload();
	};

	const assign = async product =>
	{
		const name = assigning.entry.note;
		const undo = await assignListItem(api, assigning.entry, product, data.items);
		setAssigning(null);
		showToast({
			text: t('toast.assigned', { name, product: product.name }),
			undo: async () =>
			{
				await undo();
				await reload();
			}
		});
		await reload();
	};

	const canAssign = item => !item.product && Boolean(item.entry.note);
	const canStore = item => config.featureFlags.GROCY_FEATURE_FLAG_STOCK && item.product?.active === 1 && item.product.enable_tare_weight_handling !== 1;
	const startStoring = item => setStoring({ item, stockUnit: data.units.find(unit => unit.id === item.product.qu_id_stock) });

	return html`
		<div class="narrow">
			<header class="page-header"><h1>${list.name}</h1></header>
			${errorBox}
			<div class="toolbar">
				${data.lists.length > 1 && html`
					<select class="field" aria-label=${t('shopping.list')} value=${list.id} onChange=${event => chooseList(Number(event.target.value))}>
						${data.lists.map(entry => html`<option key=${entry.id} value=${entry.id}>${entry.name}</option>`)}
					</select>`}
				<form class="add-form" onSubmit=${submit}>
					<input class="field" ref=${input} type="text" enterkeyhint="done" autocomplete="off" placeholder=${t('shopping.add')} aria-label=${t('shopping.add')} value=${text} onInput=${event => setText(event.target.value)} />
					<button class="button add-button" type="submit" aria-label=${t('shopping.addButton')} disabled=${adding.busy || !text.trim()}>
						<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
					</button>
				</form>
				<div class="chips" role="group" aria-label=${t('shopping.sort')}>
					${SORTS.map(name => html`<button key=${name} class="chip" type="button" aria-pressed=${String(sort === name)} onClick=${() => chooseSort(name)}>${t('shopping.sort.' + name)}</button>`)}
				</div>
			</div>
			${suggestions.length > 0 && html`
				<ul class="suggestions">
					${suggestions.map(product => html`<li key=${product.id}><button type="button" disabled=${adding.busy} onClick=${() => add(product)}>${product.name}</button></li>`)}
				</ul>`}
			${adding.error && html`<p class="notice notice-error" role="alert">${adding.error}</p>`}
			${sections.length === 0 && html`<p class="notice" role="status">${t(done.length > 0 ? 'shopping.allDone' : 'shopping.empty')}</p>`}
			${sections.map(section => html`
				<section key=${section.name}>
					<h2 class="group-title">${sectionTitle(section.name)}</h2>
					<ul class="shopping-list">
						${section.items.map(item => html`<${ItemRow} key=${item.id} item=${item} t=${t} config=${config} onToggle=${toggle} onAssign=${canAssign(item) && setAssigning} />`)}
					</ul>
				</section>`)}
			${config.featureFlags.GROCY_FEATURE_FLAG_STOCK && html`<button class="button button-quiet button-wide" type="button" disabled=${adding.busy} onClick=${addMissing}>${t('shopping.addMissing')}</button>`}
			${done.length > 0 && html`
				<details class="done">
					<summary>${t('shopping.done')} (${done.length})</summary>
					<ul class="shopping-list">
						${done.map(item => html`<${ItemRow} key=${item.id} item=${item} t=${t} config=${config} onToggle=${toggle} onStore=${canStore(item) && startStoring} />`)}
					</ul>
					<button class="button button-quiet button-wide" type="button" onClick=${() => setConfirming(true)}>${t('shopping.clear')}</button>
				</details>`}
			${storing && html`
				<${Sheet} title=${storing.item.title} closeLabel=${t('close')} onClose=${() => setStoring(null)}>
					<div class="product-head"><h2>${storing.item.title}</h2></div>
					<${PurchaseForm} api=${api} t=${t} config=${config} product=${storing.item.product} unit=${storing.stockUnit} locations=${data.locations} amount=${storing.item.amount} onSubmit=${store} onCancel=${() => setStoring(null)} />
				<//>`}
			${assigning && html`<${AssignSheet} t=${t} name=${assigning.entry.note} products=${data.products} onAssign=${assign} onClose=${() => setAssigning(null)} />`}
			${confirming && html`
				<${Sheet} title=${t('shopping.clearQuestion')} closeLabel=${t('close')} onClose=${() => setConfirming(false)}>
					<div class="product-head"><h2>${t('shopping.clearQuestion')}</h2></div>
					<p class="hint">${t('shopping.clearHint')}</p>
					${clearing.error && html`<p class="notice notice-error" role="alert">${clearing.error}</p>`}
					<div class="actions">
						<button class="button" type="button" disabled=${clearing.busy} onClick=${clear}>${t('shopping.clear')}</button>
						<button class="button button-quiet" type="button" onClick=${() => setConfirming(false)}>${t('shopping.cancel')}</button>
					</div>
				<//>`}
		</div>`;
}
