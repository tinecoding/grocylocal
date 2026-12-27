const isEnough = (single, amount, stock) => single ? stock > 0 : Math.round((amount - stock) * 100) <= 0;

// Puts the product that is really used into each ingredient that allows several.
// Without a choice the original is only replaced when it is missing and another one is there.
// "factor" is the amount of the alternative for one unit of the original, both in their stock unit.
export function applyAlternatives({ positions, alternatives, products, stock, shoppingList, choices })
{
	const productsById = new Map(products.map(product => [product.id, product]));

	return positions.map(position =>
	{
		const single = position.only_check_single_unit_in_stock === 1;
		const others = alternatives
			.filter(entry => entry.recipe_pos_id === position.recipe_pos_id && entry.product_id !== position.product_id && productsById.get(entry.product_id)?.active === 1)
			.map(entry =>
			{
				const product = productsById.get(entry.product_id);
				const amount = single ? position.recipe_amount : position.recipe_amount * entry.factor;
				const available = stock.find(row => row.product_id === product.id)?.amount_aggregated ?? 0;
				return { productId: product.id, name: product.name, enough: isEnough(single, amount, available), amount, available, product };
			});
		if (others.length === 0)
		{
			return position;
		}

		const original = { productId: position.product_id, name: position.product_name, enough: position.need_fulfilled === 1 || isEnough(single, position.recipe_amount, position.stock_amount) };
		const all = [original, ...others];
		const used = all.find(option => option.productId === choices[position.recipe_pos_id]) ?? all.find(option => option.enough) ?? original;
		const options = all.map(({ productId, name, enough }) => ({ productId, name, enough }));
		if (used === original)
		{
			return { ...position, options };
		}

		return {
			...position,
			options,
			product_id: used.productId,
			product_name: used.name,
			recipe_amount: used.amount,
			stock_amount: used.available,
			need_fulfilled: Number(used.enough),
			amount_on_shopping_list: shoppingList.filter(entry => entry.product_id === used.productId).reduce((sum, entry) => sum + entry.amount, 0),
			qu_id: single ? position.qu_id : used.product.qu_id_stock,
			due_score: 0
		};
	});
}
