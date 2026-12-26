// Conversions from the stock unit to the units used on the shopping list.
// Grocy needs seconds to calculate all resolved conversions, so only what cannot be read directly is
// requested, all at once because every request takes as long as the whole calculation. The order is the
// one Grocy uses: conversions of the product, then the general ones.
export function loadConversions(api, { items, products, direct })
{
	const productsById = new Map(products.map(product => [product.id, product]));
	const wanted = items.flatMap(({ product_id: productId, qu_id: to }) =>
	{
		const from = productsById.get(productId)?.qu_id_stock;
		return from && to && to !== from ? [{ productId, from, to }] : [];
	});
	return resolveConversions(api, wanted, direct);
}

export async function resolveConversions(api, wanted, direct)
{
	const withOwn = new Set(direct.map(conversion => conversion.product_id));
	const found = [];
	const unresolved = [];

	for (const { productId, from, to } of wanted)
	{
		const source = withOwn.has(productId) ? productId : null;
		const conversion = direct.find(c => c.product_id === source && c.from_qu_id === from && c.to_qu_id === to);
		if (conversion)
		{
			found.push({ ...conversion, product_id: productId });
		}
		else
		{
			unresolved.push({ productId, to });
		}
	}

	if (unresolved.length === 0)
	{
		return found;
	}

	return [...found, ...await calculateConversions(api, unresolved.map(({ productId }) => productId), unresolved.map(({ to }) => to))];
}

function calculateConversions(api, productIds, unitIds)
{
	const oneOf = (field, ids) => 'query[]=' + encodeURIComponent(`${field}§${[...new Set(ids)].map(id => `^${id}$`).join('|')}`);
	return api.get(`/objects/quantity_unit_conversions_resolved?${oneOf('product_id', productIds)}&${oneOf('to_qu_id', unitIds)}`);
}
