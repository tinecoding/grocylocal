import { DAY, normalize, toDays, toIsoDate, toLocaleTag } from './format.js';

const LIST_KEY = 'grocy.touch.shoppingListId';
const SORT_KEY = 'grocy.touch.shoppingSort';
const DEFAULT_LIST_ID = 1;

export const SORTS = ['group', 'date'];

export function currentListId()
{
	return Number(window.localStorage.getItem(LIST_KEY)) || DEFAULT_LIST_ID;
}

export function rememberListId(listId)
{
	window.localStorage.setItem(LIST_KEY, String(listId));
}

export function currentSort()
{
	const sort = window.localStorage.getItem(SORT_KEY);
	return SORTS.includes(sort) ? sort : SORTS[0];
}

export function rememberSort(sort)
{
	window.localStorage.setItem(SORT_KEY, sort);
}

export function pickList(lists, listId)
{
	return lists.find(list => list.id === listId) ?? lists[0];
}

const byTitle = (a, b) => a.title.localeCompare(b.title, 'de');
const byNewest = (a, b) => b.added.localeCompare(a.added) || byTitle(a, b);

// Sections without a name come last
const byGroup = (a, b) => (a.name === null) - (b.name === null) || (a.name ?? '').localeCompare(b.name ?? '', 'de');
const byNewestDay = (a, b) => (b.name ?? '').localeCompare(a.name ?? '');

export function buildShoppingList({ items, products, groups, units, conversions, listId, sort = 'group' })
{
	const productsById = new Map(products.map(product => [product.id, product]));
	const groupsById = new Map(groups.map(group => [group.id, group]));
	const unitsById = new Map(units.map(unit => [unit.id, unit]));

	const sections = new Map();
	const done = [];
	const byDate = sort === 'date';

	for (const entry of items.filter(item => item.shopping_list_id === listId))
	{
		const product = productsById.get(entry.product_id);
		const conversion = product && conversions.find(c => c.product_id === product.id && c.from_qu_id === product.qu_id_stock && c.to_qu_id === entry.qu_id);
		const item = {
			id: entry.id,
			title: product?.name ?? (entry.note || '#' + entry.id),
			note: product ? entry.note : null,
			amount: entry.amount,
			displayAmount: conversion ? entry.amount * conversion.factor : entry.amount,
			unit: product && unitsById.get(conversion ? entry.qu_id : product.qu_id_stock),
			productId: product?.id ?? null,
			product,
			done: entry.done === 1,
			added: entry.row_created_timestamp ?? '',
			entry
		};

		if (item.done)
		{
			done.push(item);
		}
		else
		{
			const name = (byDate ? item.added.slice(0, 10) : groupsById.get(product?.product_group_id)?.name) || null;
			sections.set(name, [...sections.get(name) ?? [], item]);
		}
	}

	return {
		sections: [...sections]
			.map(([name, sectionItems]) => ({ name, items: sectionItems.sort(byDate ? byNewest : byTitle) }))
			.sort(byDate ? byNewestDay : byGroup),
		done: done.sort(byDate ? byNewest : byTitle)
	};
}

export function dayText(day, t, locale, now = new Date())
{
	const age = toDays(toIsoDate(now)) - toDays(day);
	if (age === 0 || age === 1)
	{
		return t(age === 0 ? 'shopping.today' : 'shopping.yesterday');
	}

	return new Intl.DateTimeFormat(toLocaleTag(locale), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(toDays(day) * DAY));
}

export function suggestProducts(products, text, limit = 6)
{
	const search = normalize(text);
	if (!search)
	{
		return [];
	}

	const startsLate = product => !normalize(product.name).startsWith(search);
	return products
		.filter(product => product.active === 1 && normalize(product.name).includes(search))
		.sort((a, b) => startsLate(a) - startsLate(b) || a.name.localeCompare(b.name, 'de'))
		.slice(0, limit);
}

export function findProduct(products, text)
{
	return products.find(product => product.active === 1 && normalize(product.name) === normalize(text));
}
