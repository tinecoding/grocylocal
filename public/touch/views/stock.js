import { html, useCallback, useEffect, useState } from '../vendor/preact-htm.js';
import { errorText } from '../i18n.js';
import { createLoader } from '../loader.js';
import { formatAmount, toIsoDate, unitName } from '../model/format.js';
import { buildStockItems, dueText, filterStock, placesText } from '../model/stock.js';
import { ProductImage, Sheet, useMediaQuery } from '../ui.js';
import { CleanupView } from './cleanup.js';
import { ProductDetails, useProductSheet } from './product-sheet.js';

export async function loadStock(api, config)
{
	const dueSoonDays = Number(config.userSettings?.stock_due_soon_days ?? 5);
	const [stock, volatile, products, entries, units, locations, conversions] = await Promise.all([
		api.get('/stock'),
		api.get('/stock/volatile'),
		api.get('/objects/products'),
		api.get('/objects/stock'),
		api.get('/objects/quantity_units'),
		api.get('/objects/locations'),
		api.get('/objects/quantity_unit_conversions')
	]);

	return {
		items: buildStockItems({ stock, products, missing: volatile.missing_products, entries, conversions, units, locations, today: toIsoDate(new Date()), dueSoonDays }),
		locations: locations.filter(location => location.active === 1)
	};
}

const groups = [
	['stock.groupOverdue', item => item.status === 'expired' || item.status === 'overdue'],
	['stock.groupSoon', item => item.status === 'soon'],
	['stock.groupOk', item => item.amount > 0 && (item.status === 'ok' || item.status === 'none')],
	['stock.groupEmpty', item => item.amount <= 0]
];

export function StockRow({ item, area = 'stock', locationId = null, selected, t, config, onSelect })
{
	const place = item.placesKnown ? item.places.find(({ id }) => id === locationId) : null;
	const amount = place?.amount ?? item.amount;

	return html`
		<li>
			<a class="stock-row" href=${`#/${area}/${item.id}`} aria-current=${selected ? 'true' : null} onClick=${onSelect}>
				<${ProductImage} item=${item} baseUrl=${config.classicBase} />
				<span class="stock-text">
					<span class="stock-name">${item.name}</span>
					<span class="stock-location">${place ? `${place.name}${place.opened > 0 ? `, ${t('place.opened', { amount: formatAmount(place.opened, config.locale) })}` : ''}` : placesText(item, t, config.locale)}</span>
					<span class=${'due due-' + item.status}>${dueText(item, t, config.locale)}</span>
				</span>
				<span class="stock-amount">
					<strong>${formatAmount(amount, config.locale)}</strong>
					<span>${unitName(item.unit, amount)}</span>
				</span>
			</a>
		</li>`;
}

export function StockView(props)
{
	return props.routeId === 'cleanup' ? html`<${CleanupView} ...${props} load=${loadStock} />` : html`<${StockOverview} ...${props} />`;
}

function StockOverview({ api, t, config, routeId, showToast })
{
	const [data, setData] = useState(null);
	const [error, setError] = useState(null);
	const [search, setSearch] = useState('');
	const [filter, setFilter] = useState(routeId === 'due' ? 'due' : 'all');
	const [locationId, setLocationId] = useState(null);
	const wide = useMediaQuery('(min-width: 1100px)');
	const [loader] = useState(() => createLoader(() => loadStock(api, config)));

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

	useEffect(() =>
	{
		reload();

		// A tablet in the kitchen stays open for days
		const onVisible = () => document.visibilityState === 'visible' && reload();
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	}, []);

	const { onSelect, close, onBooked } = useProductSheet({ area: 'stock', keepOpen: wide, api, reload, showToast });

	const errorBox = error && html`
		<div class="notice notice-error" role="alert">
			<p>${errorText(error, t)}</p>
			<button class="button" type="button" onClick=${reload}>${t('error.retry')}</button>
		</div>`;

	if (!data)
	{
		return html`
			<header class="page-header"><h1>${t('nav.stock')}</h1></header>
			${errorBox ?? html`<p class="notice" role="status">${t('stock.loading')}</p>`}`;
	}

	const visible = filterStock(data.items, { search, filter, locationId });
	const count = name => filterStock(data.items, { search: '', filter: name, locationId }).length;
	const selected = data.items.find(item => String(item.id) === routeId);
	const details = selected && html`<${ProductDetails} key=${selected.id} item=${selected} locations=${data.locations} api=${api} t=${t} config=${config} onBooked=${onBooked} />`;

	return html`
		<div class="split">
			<div class="split-list">
				<header class="page-header"><h1>${t('nav.stock')}</h1></header>
				${errorBox}
				<div class="toolbar">
					<input class="field" type="search" placeholder=${t('stock.search')} aria-label=${t('stock.search')} value=${search} onInput=${event => setSearch(event.target.value)} />
					<div class="chips" role="group" aria-label=${t('stock.filter')}>
						${['all', 'due', 'missing'].map(name => html`
							<button key=${name} class="chip" type="button" aria-pressed=${String(filter === name)} onClick=${() => setFilter(name)}>
								${t('stock.' + name)}${name !== 'all' && html` <span class="chip-count">${count(name)}</span>`}
							</button>`)}
					</div>
					${data.locations.length > 1 && html`
						<select class="field field-select" aria-label=${t('stock.location')} value=${locationId ?? ''} onChange=${event => setLocationId(event.target.value ? Number(event.target.value) : null)}>
							<option value="">${t('stock.allLocations')}</option>
							${data.locations.map(location => html`<option key=${location.id} value=${location.id}>${location.name}</option>`)}
						</select>`}
				</div>
				${visible.length === 0 && html`<p class="notice" role="status">${t(data.items.length === 0 ? 'stock.empty' : 'stock.noMatch')}</p>`}
				${groups.map(([key, belongs]) =>
				{
					const items = visible.filter(belongs);
					return items.length > 0 && html`
						<section key=${key}>
							<div class="group-head">
								<h2 class="group-title">${t(key)}</h2>
								${key === 'stock.groupOverdue' && html`<a class="group-action" href="#/stock/cleanup">${t('cleanup.open')}</a>`}
							</div>
							<ul class="stock-list">
								${items.map(item => html`<${StockRow} key=${item.id} item=${item} locationId=${locationId} selected=${item === selected} t=${t} config=${config} onSelect=${onSelect} />`)}
							</ul>
						</section>`;
				})}
			</div>
			${wide && html`<aside class="split-details">${details ?? html`<p class="notice">${t('stock.pick')}</p>`}</aside>`}
			${!wide && selected && html`<${Sheet} title=${selected.name} closeLabel=${t('close')} onClose=${close}>${details}<//>`}
		</div>`;
}
