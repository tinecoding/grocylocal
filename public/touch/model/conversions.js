// Conversions from the stock unit to the units used on the shopping list.
// Grocy needs seconds to calculate all resolved conversions, so only what cannot be read directly is
// requested, all at once because every request takes as long as the whole calculation. The order is the
// one Grocy uses: conversions of the product, then the general ones.
export async function loadConversions(api, { items, products, direct })
{
	const productsById = new Map(products.map(product => [product.id, product]));
	const withOwn = new Set(direct.map(conversion => conversion.product_id));
	const found = [];
	const unresolved = new Set();
	const unitIds = new Set();

	for (const { product_id: productId, qu_id: unitId } of items)
	{
		const product = productsById.get(productId);
		if (!product || !unitId || unitId === product.qu_id_stock)
		{
			continue;
		}

		const source = withOwn.has(productId) ? productId : null;
		const conversion = direct.find(c => c.product_id === source && c.from_qu_id === product.qu_id_stock && c.to_qu_id === unitId);
		if (conversion)
		{
			found.push({ ...conversion, product_id: productId });
		}
		else
		{
			unresolved.add(productId);
			unitIds.add(unitId);
		}
	}

	if (unresolved.size === 0)
	{
		return found;
	}

	return [...found, ...await calculateConversions(api, unresolved, unitIds)];
}

export function calculateConversions(api, productIds, unitIds)
{
	const oneOf = (field, ids) => 'query[]=' + encodeURIComponent(`${field}§${[...new Set(ids)].map(id => `^${id}$`).join('|')}`);
	return api.get(`/objects/quantity_unit_conversions_resolved?${oneOf('product_id', productIds)}&${oneOf('to_qu_id', unitIds)}`);
}
