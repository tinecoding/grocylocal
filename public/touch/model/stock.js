import { DAY, NEVER_EXPIRES, formatAmount, normalize, toDays, toLocaleTag } from './format.js';

const DUE_TYPE_EXPIRATION = 2;

export function getStatus(product, amount, daysLeft, dueSoonDays)
{
	if (amount <= 0 || daysLeft === null)
	{
		return 'none';
	}
	if (daysLeft < 0)
	{
		return product.due_type === DUE_TYPE_EXPIRATION ? 'expired' : 'overdue';
	}
	return daysLeft <= dueSoonDays ? 'soon' : 'ok';
}

function groupByProduct(entries)
{
	const groups = new Map();
	for (const entry of entries)
	{
		if (!groups.has(entry.product_id))
		{
			groups.set(entry.product_id, []);
		}
		groups.get(entry.product_id).push(entry);
	}
	return groups;
}

// What is opened gets used first, then the place set for the product
function suggestSource(places, product)
{
	const opened = places.filter(place => place.opened > 0);
	return (opened.find(place => place.id === product.default_consume_location_id) ?? opened.sort((a, b) => b.opened - a.opened)[0] ?? places.find(place => place.id === product.default_consume_location_id) ?? places[0])?.id ?? null;
}

function compareItems(a, b)
{
	const rank = item => item.amount <= 0 ? 2 : item.daysLeft === null ? 1 : 0;
	return rank(a) - rank(b) || (a.daysLeft ?? 0) - (b.daysLeft ?? 0) || a.name.localeCompare(b.name, 'de');
}

const round = value => Number(value.toFixed(6));

// How much of a product and its sub products is where, in the stock unit of the product.
// "ownAmount" is what is stored of the product itself, only that can be moved.
function buildPlaces(product, family, entriesByProduct, conversions, locationsById)
{
	const places = new Map();
	for (const member of family)
	{
		const own = member.id === product.id;
		const factorFor = productId => conversions.find(c => c.product_id === productId && c.from_qu_id === member.qu_id_stock && c.to_qu_id === product.qu_id_stock)?.factor;
		// Without a conversion Grocy counts 1:1 as well
		const factor = member.qu_id_stock === product.qu_id_stock ? 1 : factorFor(member.id) ?? factorFor(null) ?? 1;
		for (const { location_id: id, amount, open } of entriesByProduct.get(member.id) ?? [])
		{
			const location = locationsById.get(id);
			if (!location)
			{
				continue;
			}
			const place = places.get(id) ?? { id, name: location.name, amount: 0, opened: 0, ownAmount: 0, ownUnopened: 0 };
			place.amount += amount * factor;
			place.opened += open === 1 ? amount * factor : 0;
			place.ownAmount += own ? amount : 0;
			place.ownUnopened += own && open !== 1 ? amount : 0;
			places.set(id, place);
		}
	}

	return [...places.values()]
		.map(place => ({ ...place, amount: round(place.amount), opened: round(place.opened), ownAmount: round(place.ownAmount), ownUnopened: round(place.ownUnopened) }))
		.sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'de'));
}

export function buildStockItems({ stock, products, missing, entries = [], conversions = [], units, locations, today, dueSoonDays })
{
	const rows = new Map(stock.map(row => [row.product_id, row]));
	const missingAmounts = new Map(missing.map(entry => [entry.id, entry.amount_missing]));
	const unitsById = new Map(units.map(unit => [unit.id, unit]));
	const locationsById = new Map(locations.map(location => [location.id, location]));
	const entriesByProduct = groupByProduct(entries);
	const childrenOf = id => products.filter(product => product.parent_product_id === id && product.active === 1);

	return products
		.filter(product => product.active === 1 && product.hide_on_stock_overview !== 1 && (rows.has(product.id) || missingAmounts.has(product.id)))
		.map(product =>
		{
			const row = rows.get(product.id);
			const aggregated = row?.is_aggregated_amount === 1;
			const amount = (aggregated ? row.amount_aggregated : row?.amount) ?? 0;
			const amountOpened = (aggregated ? row.amount_opened_aggregated : row?.amount_opened) ?? 0;
			const dueDate = amount > 0 && row.best_before_date !== NEVER_EXPIRES ? row.best_before_date : null;
			const daysLeft = dueDate ? toDays(dueDate) - toDays(today) : null;
			const canBook = product.enable_tare_weight_handling !== 1;
			const children = childrenOf(product.id);
			const family = [product, ...children];
			const places = amount > 0 ? buildPlaces(product, family, entriesByProduct, conversions, locationsById) : [];
			// Conversions over several steps are not known here, then the sum differs from Grocy's
			const placesKnown = Math.abs(places.reduce((sum, place) => sum + place.amount, 0) - amount) <= Math.max(amount * 1e-3, 1e-4);
			const movesOnOpen = family.find(member => member.move_on_open === 1 && member.default_consume_location_id && entriesByProduct.has(member.id));

			return {
				id: product.id,
				name: product.name,
				picture: product.picture_file_name,
				amount,
				ownAmount: row?.amount ?? 0,
				ownUnopened: (row?.amount ?? 0) - (row?.amount_opened ?? 0),
				amountOpened,
				unit: unitsById.get(product.qu_id_stock),
				locations: places.length > 0 ? places.map(({ id }) => locationsById.get(id)) : [locationsById.get(product.location_id)].filter(Boolean),
				places,
				placesKnown,
				consumeFrom: suggestSource(places, product),
				openTo: movesOnOpen?.default_consume_location_id ?? null,
				children: children.filter(child => entriesByProduct.has(child.id)).map(({ id, name }) => ({ id, name })),
				groupId: product.product_group_id,
				dueDate,
				daysLeft,
				status: getStatus(product, amount, daysLeft, dueSoonDays),
				missingAmount: missingAmounts.get(product.id) ?? 0,
				quickConsume: product.quick_consume_amount,
				quickOpen: product.quick_open_amount,
				canBook,
				canOpen: canBook && product.disable_open !== 1 && amount > amountOpened,
				product
			};
		})
		.sort(compareItems);
}

export function matchesSearch(name, search)
{
	return normalize(name).includes(normalize(search));
}

export function filterStock(items, { search, filter, locationId })
{
	return items.filter(item =>
		matchesSearch(item.name, search)
		&& (filter !== 'due' || ['expired', 'overdue', 'soon'].includes(item.status))
		&& (filter !== 'missing' || item.missingAmount > 0)
		&& (locationId === null || item.locations.some(location => location.id === locationId)));
}

// "Keller 12, Kühlschrank 1 offen", a single place needs no amount
export function placesText(item, t, locale)
{
	if (item.places.length < 2 || !item.placesKnown)
	{
		return item.locations.map(location => location.name).join(', ');
	}
	return item.places.map(place => `${place.name} ${placeAmountText(place, t, locale)}`).join(', ');
}

export function placeAmountText({ amount, opened }, t, locale)
{
	const text = formatAmount(amount, locale);
	return opened <= 0 ? text : opened >= amount ? t('place.allOpened', { amount: text }) : t('place.someOpened', { amount: text, opened: formatAmount(opened, locale) });
}

export function dueText(item, t, locale)
{
	if (item.amount <= 0)
	{
		return t('due.outOfStock');
	}
	if (item.daysLeft === null)
	{
		return t('due.never');
	}
	if (item.daysLeft < 0)
	{
		const days = -item.daysLeft;
		return days === 1 ? t(`due.${item.status}Yesterday`) : t(`due.${item.status}Days`, { days });
	}
	if (item.daysLeft === 0)
	{
		return t('due.today');
	}
	if (item.daysLeft === 1)
	{
		return t('due.tomorrow');
	}
	if (item.status === 'soon')
	{
		return t('due.inDays', { days: item.daysLeft });
	}
	return t('due.date', { date: new Intl.DateTimeFormat(toLocaleTag(locale), { timeZone: 'UTC' }).format(new Date(item.dueDate)) });
}

export function defaultDueDate(product, today, location = null)
{
	const freezerDays = location?.is_freezer === 1 ? product.default_best_before_days_after_freezing : 0;
	const days = freezerDays || product.default_best_before_days;
	if (days === -1)
	{
		return NEVER_EXPIRES;
	}
	return days > 0 ? new Date((toDays(today) + days) * DAY).toISOString().slice(0, 10) : null;
}
