import { html, useCallback, useEffect, useLayoutEffect, useRef, useState } from '../vendor/preact-htm.js';
import { assignParents } from '../actions.js';
import { errorText } from '../i18n.js';
import { createLoader } from '../loader.js';
import { buildProducts, childCandidates, filterProducts, missingConversions, parentCandidates } from '../model/products.js';
import { ProductImage, Sheet, useAction } from '../ui.js';
import { BulkEditSheet } from './bulk-edit.js';
import { useProductSheet } from './product-sheet.js';
import { ProductForm } from './product-form.js';
import { Check } from './recipe.js';

const VIEW_KEY = 'grocy.touch.products';
const FORM_RETURN = '?returnto=' + encodeURIComponent('/app#/products');
const MAX_RESULTS = 50;

async function loadProducts(api)
{
	const [products, groups, locations] = await Promise.all([api.get('/objects/products'), api.get('/objects/product_groups'), api.get('/objects/locations')]);
	return { items: buildProducts({ products, groups, locations }), groups, locations };
}

// Search, filter and position survive other areas and the classic form
function useRememberedView()
{
	const [view, setView] = useState(() => ({ search: '', filter: 'all', noGroup: false, scroll: 0, ...JSON.parse(window.sessionStorage.getItem(VIEW_KEY) ?? '{}') }));
	const current = useRef(view);
	current.current = { ...view, scroll: current.current.scroll };

	useLayoutEffect(() =>
	{
		const onScroll = () => { current.current.scroll = window.scrollY; };
		const save = () => window.sessionStorage.setItem(VIEW_KEY, JSON.stringify(current.current));
		window.addEventListener('scroll', onScroll, { passive: true });
		window.addEventListener('pagehide', save);
		return () =>
		{
			window.removeEventListener('scroll', onScroll);
			window.removeEventListener('pagehide', save);
			save();
		};
	}, []);

	return [view, changes => setView({ ...view, ...changes })];
}

const roleText = (item, t) => item.parent
	? t('products.belongsTo', { name: item.parent.name })
	: item.children.length > 0 && t(item.children.length === 1 ? 'products.oneChild' : 'products.children', { count: item.children.length });

function Picker({ title, parent, items, initialSearch, multiple, api, t, onSave, onBack })
{
	const [search, setSearch] = useState(() => items(initialSearch, []).length > 0 ? initialSearch : '');
	const [chosen, setChosen] = useState([]);
	const [unconverted, setUnconverted] = useState(null);
	const saving = useAction(t);
	const results = items(search, chosen.map(item => item.id));

	const choose = item =>
	{
		setUnconverted(null);
		const isChosen = chosen.some(other => other.id === item.id);
		const others = multiple ? chosen.filter(other => other.id !== item.id) : [];
		setChosen(isChosen ? others : [...others, item]);
	};

	const save = () => saving.run(async () =>
	{
		if (!unconverted)
		{
			const missing = await missingConversions(api, chosen.map(item => multiple ? { child: item, parent } : { child: parent, parent: item }));
			if (missing.length > 0)
			{
				setUnconverted(missing);
				return;
			}
		}
		await onSave(chosen);
	});

	const saveText = unconverted ? t('products.assignAnyway') : !multiple || chosen.length === 0 ? t('products.assign') : t(chosen.length === 1 ? 'products.assignOne' : 'products.assignMany', { count: chosen.length });

	return html`
		<div class="product-head"><h2>${title}</h2></div>
		<div class="toolbar">
			<input class="field" type="search" autocomplete="off" placeholder=${t('products.search')} aria-label=${t('products.search')} value=${search} onInput=${event => setSearch(event.target.value)} />
		</div>
		${results.length === 0 && html`<p class="hint" role="status">${t('shopping.assignNone')}</p>`}
		<ul class="shopping-list sheet-list" role=${multiple ? null : 'radiogroup'} aria-label=${multiple ? null : title}>
			${results.slice(0, MAX_RESULTS).map(item =>
			{
				const checked = chosen.some(other => other.id === item.id);
				return html`
					<li key=${item.id} class="shopping-item">
						<button class="shopping-row select-row" type="button" role=${multiple ? 'checkbox' : 'radio'} aria-checked=${String(checked)} disabled=${saving.busy} onClick=${() => choose(item)}>
							<${Check} checked=${checked} />
							<span class="shopping-text">
								<span class="stock-name">${item.name}</span>
								${roleText(item, t) && html`<span class="stock-location">${roleText(item, t)}</span>`}
							</span>
						</button>
					</li>`;
			})}
		</ul>
		${results.length > MAX_RESULTS && html`<p class="hint">${t('products.more', { count: results.length - MAX_RESULTS })}</p>`}
		<div class="sheet-submit">
			${unconverted && html`<p class="notice notice-error" role="alert">${t('products.noConversion', { names: unconverted.map(item => item.name).join(', ') })}</p>`}
			${saving.error && html`<p class="notice notice-error" role="alert">${saving.error}</p>`}
			<div class="actions">
				<button class="button" type="button" disabled=${saving.busy || chosen.length === 0} onClick=${save}>${saveText}</button>
				<button class="button button-quiet" type="button" disabled=${saving.busy} onClick=${onBack}>${t('purchase.back')}</button>
			</div>
		</div>`;
}

// Removed sub products stay visible until the sheet is closed, so every single one can be put back
function ChildRow({ item, api, t, config, reload })
{
	const [undo, setUndo] = useState(null);
	const { busy, error, run } = useAction(t);

	const toggle = () => run(async () =>
	{
		if (undo)
		{
			await undo.run();
			setUndo(null);
		}
		else
		{
			setUndo({ run: await assignParents(api, [{ product: item.product, parentId: null }]) });
		}
		await reload();
	});

	return html`
		<li>
			<span class="shopping-text">
				<span class="stock-name">${item.name}</span>
				${(undo || !item.active) && html`<span class="stock-location">${t(undo ? 'products.removed' : 'products.inactive')}</span>`}
				${error && html`<span class="stock-location" role="alert">${error}</span>`}
			</span>
			${config.canEditProducts && html`
				<button class="button button-quiet" type="button" aria-label=${`${t(undo ? 'toast.undo' : 'products.remove')}: ${item.name}`} disabled=${busy} onClick=${toggle}>${t(undo ? 'toast.undo' : 'products.remove')}</button>`}
		</li>`;
}

function ProductPanel({ item, items, api, t, config, onChanged, onEdit, reload })
{
	const [mode, setMode] = useState('details');
	const removing = useAction(t);
	// Keeps removed sub products in their place
	const [children, setChildren] = useState(item.children);
	useEffect(() =>
	{
		setChildren(known => [...known, ...item.children.filter(child => !known.some(other => other.id === child.id))]);
	}, [item]);

	if (mode === 'children')
	{
		const save = async chosen =>
		{
			const undo = await assignParents(api, chosen.map(({ product }) => ({ product, parentId: item.id })));
			await onChanged({ text: t(chosen.length === 1 ? 'toast.childAdded' : 'toast.childrenAdded', { count: chosen.length, child: chosen[0].name, name: item.name }), undo });
		};
		return html`<${Picker} title=${t('products.childrenOf', { name: item.name })} parent=${item} items=${(search, ids) => childCandidates(items, item, search, ids)} initialSearch=${item.name.trim()} multiple api=${api} t=${t} onSave=${save} onBack=${() => setMode('details')} />`;
	}

	if (mode === 'parent')
	{
		const save = async ([parent]) =>
		{
			const undo = await assignParents(api, [{ product: item.product, parentId: parent.id }]);
			await onChanged({ text: t('toast.childAdded', { child: item.name, name: parent.name }), undo });
		};
		return html`<${Picker} title=${t('products.parentOf', { name: item.name })} parent=${item} items=${search => parentCandidates(items, item, search)} initialSearch="" api=${api} t=${t} onSave=${save} onBack=${() => setMode('details')} />`;
	}

	const removeParent = () => removing.run(async () =>
	{
		const undo = await assignParents(api, [{ product: item.product, parentId: null }]);
		await onChanged({ text: t('toast.childRemoved', { child: item.name, name: item.parent.name }), undo });
	});

	return html`
		<div class="product-head">
			<${ProductImage} item=${{ name: item.name, picture: item.product.picture_file_name }} baseUrl=${config.classicBase} />
			<h2>${item.name}</h2>
		</div>
		${removing.error && html`<p class="notice notice-error" role="alert">${removing.error}</p>`}
		${item.parent && html`
			<h3 class="group-title">${t('products.parent')}</h3>
			<ul class="name-list">
				<li>
					<a class="group-action" href=${'#/products/' + item.parent.id} onClick=${event => { event.preventDefault(); window.location.replace('#/products/' + item.parent.id); }}>${item.parent.name}</a>
					${config.canEditProducts && html`<button class="button button-quiet" type="button" aria-label=${`${t('products.remove')}: ${item.parent.name}`} disabled=${removing.busy} onClick=${removeParent}>${t('products.remove')}</button>`}
				</li>
			</ul>`}
		${children.length > 0 && html`
			<h3 class="group-title">${t('products.childrenTitle')}</h3>
			<ul class="name-list">
				${children.map(child => html`<${ChildRow} key=${child.id} item=${child} api=${api} t=${t} config=${config} reload=${reload} />`)}
			</ul>`}
		${config.canEditProducts && html`
			<button class="button button-wide" type="button" onClick=${onEdit}>${t('products.edit')}</button>
			${!item.parent && html`<button class="button button-quiet button-wide" type="button" onClick=${() => setMode('children')}>${t('products.addChildren')}</button>`}
			${item.children.length === 0 && html`<button class="button button-quiet button-wide" type="button" onClick=${() => setMode('parent')}>${t(item.parent ? 'products.changeParent' : 'products.chooseParent')}</button>`}
			<a class="button button-quiet button-link button-wide" href=${`${config.classicBase}/product/${item.id}${FORM_RETURN}`}>${t('products.allFields')}</a>`}`;
}

export function ProductsView({ api, t, config, routeId, showToast })
{
	const [data, setData] = useState(null);
	const items = data?.items ?? null;
	const [error, setError] = useState(null);
	const [view, changeView] = useRememberedView();
	const [loader] = useState(() => createLoader(() => loadProducts(api)));
	const startScroll = useRef(view.scroll);

	const reload = useCallback(async () =>
	{
		try
		{
			await loader.run(setData);
			setError(null);
		}
		catch (reason)
		{
			setError(reason);
		}
	}, []);

	const { onSelect, close, onBooked } = useProductSheet({ area: 'products', api, reload, showToast });

	useEffect(() =>
	{
		reload();

		const onVisible = () => document.visibilityState === 'visible' && reload();
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	}, []);

	const loaded = items !== null;
	useLayoutEffect(() =>
	{
		if (loaded)
		{
			window.scrollTo(0, startScroll.current);
		}
	}, [loaded]);

	// Opening the address of a new product starts its form, leaving a changed form has to be confirmed
	const [editing, setEditing] = useState(null);
	const [leaving, setLeaving] = useState(null);
	const dirty = useRef(false);
	const stopEditing = () =>
	{
		dirty.current = false;
		setLeaving(null);
		setEditing(null);
	};
	useEffect(() =>
	{
		if (routeId === 'new' && config.canEditProducts)
		{
			setEditing('new');
		}
		else if (editing && editing !== routeId)
		{
			dirty.current === true ? setLeaving('route') : !dirty.current && stopEditing();
		}
	}, [routeId]);

	const leave = target =>
	{
		if (dirty.current === 'saving')
		{
			return;
		}
		if (dirty.current)
		{
			setLeaving(target);
			return;
		}
		stopEditing();
		if (target === 'close' || (target === 'back' && editing === 'new'))
		{
			close();
		}
	};
	const discard = () =>
	{
		dirty.current = false;
		leave(leaving);
	};
	const keepEditing = () =>
	{
		setLeaving(null);
		if (editing !== routeId)
		{
			onSelect();
			window.location.hash = '#/products/' + editing;
		}
	};
	const saved = async ({ name, id, undo }) =>
	{
		const isOpen = window.location.hash === '#/products/' + editing;
		stopEditing();
		if (!isOpen)
		{
			// Left with the back button while saving
			showToast({ text: t('toast.saved', { name }), undo: undo && (async () => { await undo(); await reload(); }) });
			await reload();
			return;
		}
		if (id)
		{
			await reload();
			window.location.replace('#/products/' + id);
			return;
		}
		await onBooked({ text: t('toast.saved', { name }), undo });
	};

	const visible = items && filterProducts(items, view);
	const selected = items?.find(item => String(item.id) === routeId);
	const edited = items?.find(item => String(item.id) === editing);
	const count = filter => filterProducts(items, { ...view, filter }).length;

	// null while products are opened by a tap instead of chosen
	const [chosenIds, setChosenIds] = useState(null);
	const [changing, setChanging] = useState(false);
	const [failed, setFailed] = useState([]);
	const chosen = chosenIds && items ? items.filter(item => chosenIds.includes(item.id)) : [];
	const allVisibleChosen = Boolean(chosenIds) && visible?.every(item => chosenIds.includes(item.id));
	const toggle = (list, on) =>
	{
		const ids = list.map(item => item.id);
		setChosenIds(current => on ? [...new Set([...current, ...ids])] : current.filter(id => !ids.includes(id)));
	};
	const startChoosing = start =>
	{
		setFailed([]);
		setChosenIds(start ? [] : null);
	};
	const onBulkChanged = async ({ changed, failed: notChanged, undo }) =>
	{
		setChanging(false);
		// What failed stays chosen for another try
		setChosenIds(notChanged.map(({ product }) => product.id));
		setFailed(notChanged);
		showToast({
			text: t(changed === 1 ? 'toast.bulkOne' : 'toast.bulk', { count: changed }),
			undo: changed > 0 && (async () =>
			{
				try
				{
					await undo((done, count) => showToast({ text: t('bulk.undoing', { done, count }) }));
				}
				finally
				{
					await reload();
				}
			})
		});
		await reload();
	};


	return html`
		<div class="narrow">
			<div class="group-head">
				<a class="group-action" href="#/more">${t('ha.back')}</a>
				${config.canEditProducts && html`<a class="group-action" href="#/products/new" onClick=${onSelect}>${t('products.new')}</a>`}
			</div>
			<div class="group-head products-head">
				<header class="page-header"><h1>${t('products.title')}</h1></header>
				${config.canEditProducts && items && html`<button class="group-action" type="button" onClick=${() => startChoosing(!chosenIds)}>${t(chosenIds ? 'bulk.done' : 'bulk.start')}</button>`}
			</div>
			${error && html`
				<div class="notice notice-error" role="alert">
					<p>${errorText(error, t)}</p>
					<button class="button" type="button" onClick=${reload}>${t('error.retry')}</button>
				</div>`}
			${!items && !error && html`<p class="notice" role="status">${t('products.loading')}</p>`}
			${items && html`
				<div class="toolbar">
					<input class="field" type="search" autocomplete="off" placeholder=${t('products.search')} aria-label=${t('products.search')} value=${view.search} onInput=${event => changeView({ search: event.target.value })} />
					<div class="chips chips-stacked" role="group" aria-label=${t('recipes.filter')}>
						${['all', 'parents', 'single'].map(name => html`
							<button key=${name} class="chip" type="button" aria-pressed=${String(view.filter === name)} onClick=${() => changeView({ filter: name })}>
								${t('products.' + name)} <span class="chip-count">${count(name)}</span>
							</button>`)}
					</div>
					<button class="chip chip-single" type="button" aria-pressed=${String(view.noGroup)} onClick=${() => changeView({ noGroup: !view.noGroup })}>
						${t('products.noGroup')} <span class="chip-count">${filterProducts(items, { ...view, noGroup: true }).length}</span>
					</button>
				</div>
				${failed.length > 0 && html`<p class="notice notice-error" role="alert">${t('bulk.failed', { names: failed.map(({ product }) => product.name).join(', '), reason: errorText(failed[0].error, t) })}</p>`}
				${chosenIds && visible.length > 0 && html`<button class="group-action" type="button" onClick=${() => toggle(visible, !allVisibleChosen)}>${t(allVisibleChosen ? 'bulk.selectNone' : 'bulk.selectAll', { count: visible.length })}</button>`}
				${visible.length === 0 && html`<p class="notice" role="status">${t('products.noMatch')}</p>`}
				${chosenIds && html`
					<ul class="shopping-list">
						${visible.map(item =>
						{
							const isChosen = chosenIds.includes(item.id);
							return html`
								<li key=${item.id} class="shopping-item">
									<button class="shopping-row select-row" type="button" role="checkbox" aria-checked=${String(isChosen)} onClick=${() => toggle([item], !isChosen)}>
										<${Check} checked=${isChosen} />
										<span class="shopping-text">
											<span class="stock-name">${item.name}</span>
											<span class="stock-location">${[item.group?.name ?? t('bulk.noGroup'), item.location?.name].filter(Boolean).join(', ')}</span>
										</span>
									</button>
								</li>`;
						})}
					</ul>
					${chosen.length > 0 && html`<div class="submit-bar"><button class="button" type="button" onClick=${() => setChanging(true)}>${t(chosen.length === 1 ? 'bulk.changeOne' : 'bulk.change', { count: chosen.length })}</button></div>`}`}
				${!chosenIds && html`<ul class="link-list">
					${visible.map(item => html`
						<li key=${item.id}>
							<a href=${'#/products/' + item.id} onClick=${onSelect}>
								<span class="stock-name">${item.name}</span>
								${roleText(item, t) && html`<span class="link-hint">${roleText(item, t)}</span>`}
							</a>
						</li>`)}
				</ul>`}`}
			${changing && chosen.length > 0 && html`<${BulkEditSheet} items=${chosen} groups=${data.groups} locations=${data.locations} api=${api} t=${t} config=${config} onChanged=${onBulkChanged} onClose=${() => setChanging(false)} />`}
			${editing && items && (editing === 'new' || edited) && html`
				<${Sheet} key=${'form-' + editing} title=${edited?.name ?? t('products.new')} closeLabel=${t('close')} onClose=${() => leaving ? keepEditing() : leave('close')}>
					${leaving && html`
						<div class="product-head"><h2>${t('form.leaveQuestion')}</h2></div>
						<p class="hint">${t('form.leaveHint')}</p>
						<div class="actions">
							<button class="button" type="button" onClick=${keepEditing}>${t('form.keepEditing')}</button>
							<button class="button button-quiet" type="button" onClick=${discard}>${t('form.discard')}</button>
						</div>`}
					<div hidden=${Boolean(leaving)}>
						<${ProductForm} item=${edited} api=${api} t=${t} config=${config} onDirty=${value => { dirty.current = value; }} onSaved=${saved} onCancel=${() => leave('back')} />
					</div>
				<//>`}
			${selected && !editing && html`
				<${Sheet} key=${selected.id} title=${selected.name} closeLabel=${t('close')} onClose=${close}>
					<${ProductPanel} item=${selected} items=${items} api=${api} t=${t} config=${config} onChanged=${onBooked} onEdit=${() => setEditing(routeId)} reload=${reload} />
				<//>`}
		</div>`;
}
