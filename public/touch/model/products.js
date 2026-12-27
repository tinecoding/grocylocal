import { resolveConversions } from './conversions.js';
import { normalize } from './format.js';

const byName = (a, b) => a.name.localeCompare(b.name, 'de');

// Only active products are listed, but inactive sub products also decide what Grocy allows
export function buildProducts({ products, groups, locations })
{
	const items = new Map(products.map(product => [product.id, { id: product.id, name: product.name, active: product.active === 1, product, parent: null, children: [] }]));
	for (const item of items.values())
	{
		const parent = items.get(item.product.parent_product_id);
		if (parent)
		{
			item.parent = parent;
			parent.children.push(item);
		}
	}

	for (const item of items.values())
	{
		item.group = groups.find(entry => entry.id === item.product.product_group_id);
		item.location = locations.find(entry => entry.id === item.product.location_id);
		item.children.sort(byName);
		item.searchText = [item.name, item.parent?.name, item.group?.name].filter(Boolean).map(normalize).join('\n');
	}

	return [...items.values()].filter(item => item.active).sort(byName);
}

const roles = {
	all: () => true,
	parents: item => item.children.length > 0,
	single: item => item.children.length === 0 && !item.parent
};

export function filterProducts(items, { search, filter, noGroup = false })
{
	const text = normalize(search);
	return items.filter(item => roles[filter](item) && (!noGroup || !item.group) && item.searchText.includes(text));
}

// Grocy supports a single level: a product with sub products cannot become one itself
export function childCandidates(items, parent, search, chosenIds)
{
	const text = normalize(search);
	return items
		.filter(item => item.id !== parent.id && item.parent?.id !== parent.id && item.children.length === 0)
		.filter(item => chosenIds.includes(item.id) || item.searchText.includes(text));
}

export function parentCandidates(items, child, search)
{
	const text = normalize(search);
	const childName = normalize(child.name);
	const rank = item => childName.includes(normalize(item.name)) ? 0 : item.children.length > 0 ? 1 : 2;
	return items
		.filter(item => item.id !== child.id && item.id !== child.parent?.id && !item.parent && item.searchText.includes(text))
		.sort((a, b) => rank(a) - rank(b));
}

// Grocy adds up sub products in the stock unit of the parent, which is wrong without a conversion
export async function missingConversions(api, pairs)
{
	const wanted = pairs
		.map(({ child, parent }) => ({ child, productId: child.id, from: child.product.qu_id_stock, to: parent.product.qu_id_stock }))
		.filter(({ from, to }) => from !== to);
	if (wanted.length === 0)
	{
		return [];
	}

	const found = await resolveConversions(api, wanted, await api.get('/objects/quantity_unit_conversions'));
	return wanted
		.filter(({ productId, from, to }) => !found.some(c => c.product_id === productId && c.from_qu_id === from && c.to_qu_id === to))
		.map(({ child }) => child);
}
