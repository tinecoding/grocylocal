import { toLocaleTag } from './format.js';

export const NEVER_EXPIRES = '2999-12-31';

const DAY = 24 * 60 * 60 * 1000;
const DUE_TYPE_EXPIRATION = 2;

// ISO dates are parsed as UTC, so clock changes never shift a day
const toDays = isoDate => Date.parse(isoDate) / DAY;

function getStatus(product, amount, daysLeft, dueSoonDays)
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

function compareItems(a, b)
{
	const rank = item => item.amount <= 0 ? 2 : item.daysLeft === null ? 1 : 0;
	return rank(a) - rank(b) || (a.daysLeft ?? 0) - (b.daysLeft ?? 0) || a.name.localeCompare(b.name, 'de');
}

export function buildStockItems({ stock, products, missing, entries = [], units, locations, today, dueSoonDays })
{
	const rows = new Map(stock.map(row => [row.product_id, row]));
	const missingAmounts = new Map(missing.map(entry => [entry.id, entry.amount_missing]));
	const unitsById = new Map(units.map(unit => [unit.id, unit]));
	const locationsById = new Map(locations.map(location => [location.id, location]));
	const locationIds = new Map();
	for (const entry of entries)
	{
		locationIds.set(entry.product_id, (locationIds.get(entry.product_id) ?? new Set()).add(entry.location_id));
	}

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

			return {
				id: product.id,
				name: product.name,
				picture: product.picture_file_name,
				amount,
				amountOpened,
				unit: unitsById.get(product.qu_id_stock),
				locations: [...locationIds.get(product.id) ?? [product.location_id]].map(id => locationsById.get(id)).filter(Boolean),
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

const normalize = text => text.trim().toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');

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

export function defaultDueDate(product, today)
{
	const days = product.default_best_before_days;
	if (days === -1)
	{
		return NEVER_EXPIRES;
	}
	return days > 0 ? new Date((toDays(today) + days) * DAY).toISOString().slice(0, 10) : null;
}
