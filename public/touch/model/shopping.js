import { normalize } from './format.js';

const LIST_KEY = 'grocy.touch.shoppingListId';
const DEFAULT_LIST_ID = 1;

export function currentListId()
{
	return Number(window.localStorage.getItem(LIST_KEY)) || DEFAULT_LIST_ID;
}

export function rememberListId(listId)
{
	window.localStorage.setItem(LIST_KEY, String(listId));
}

export function pickList(lists, listId)
{
	return lists.find(list => list.id === listId) ?? lists[0];
}

const byTitle = (a, b) => a.title.localeCompare(b.title, 'de');

export function buildShoppingList({ items, products, groups, units, conversions, listId })
{
	const productsById = new Map(products.map(product => [product.id, product]));
	const groupsById = new Map(groups.map(group => [group.id, group]));
	const unitsById = new Map(units.map(unit => [unit.id, unit]));

	const sections = new Map();
	const done = [];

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
			entry
		};

		if (item.done)
		{
			done.push(item);
		}
		else
		{
			const name = groupsById.get(product?.product_group_id)?.name ?? null;
			sections.set(name, [...sections.get(name) ?? [], item]);
		}
	}

	return {
		sections: [...sections]
			.map(([name, sectionItems]) => ({ name, items: sectionItems.sort(byTitle) }))
			.sort((a, b) => (a.name === null) - (b.name === null) || (a.name ?? '').localeCompare(b.name ?? '', 'de')),
		done: done.sort(byTitle)
	};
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
