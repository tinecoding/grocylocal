import { normalize } from './format.js';

const ALMOST = 2;

// The rounding Grocy uses for the shopping list, hides leftovers of unit conversions
const round = amount => Math.round(amount * 100) / 100;

export function kitchenAmount(amount)
{
	return amount >= 10 ? Math.round(amount * 10) / 10 : amount >= 1 ? round(amount) : Number(amount.toPrecision(2));
}

// Same product in several positions: the stock has to be enough for all of them
export function missingProducts(positions)
{
	const products = new Map();
	for (const position of positions)
	{
		const single = position.only_check_single_unit_in_stock === 1;
		const unchecked = position.need_fulfilled === 1 && !single && position.stock_amount < position.recipe_amount;
		if (unchecked || single && position.stock_amount > 0)
		{
			continue;
		}

		const key = `${position.product_id}/${single ? position.qu_id : ''}`;
		const entry = products.get(key) ?? { position, single, needed: 0 };
		entry.needed += position.recipe_amount;
		products.set(key, entry);
	}

	return [...products.values()]
		.map(({ position, single, needed }) =>
		{
			const amount = single ? needed : round(needed - position.stock_amount);
			const listed = position.amount_on_shopping_list;
			return {
				productId: position.product_id,
				name: position.product_name,
				amount,
				toOrder: single ? listed > 0 ? 0 : amount : Math.max(round(amount - listed), 0),
				unitId: position.qu_id,
				single
			};
		})
		.filter(product => product.amount > 0);
}

export function buildRecipes({ recipes, positions })
{
	const byRecipe = new Map();
	for (const position of positions)
	{
		byRecipe.set(position.recipe_id, [...byRecipe.get(position.recipe_id) ?? [], position]);
	}

	return recipes
		.filter(recipe => recipe.type === 'normal')
		.map(recipe =>
		{
			const own = byRecipe.get(recipe.id) ?? [];
			const missing = missingProducts(own);
			return {
				id: recipe.id,
				name: recipe.name.trim(),
				picture: recipe.picture_file_name,
				servings: recipe.desired_servings,
				baseServings: recipe.base_servings,
				productId: recipe.product_id,
				description: recipe.description,
				positions: own,
				missingProducts: missing,
				missing: missing.length,
				status: own.length === 0 ? 'unknown' : missing.length === 0 ? 'ready' : missing.length <= ALMOST ? 'almost' : 'missing',
				usesUp: own.some(position => position.due_score > 0 && position.stock_amount > 0)
			};
		})
		.sort((a, b) => (a.status === 'unknown') - (b.status === 'unknown') || a.missing - b.missing || b.usesUp - a.usesUp || a.name.localeCompare(b.name, 'de'));
}

export function filterRecipes(items, { search, filter })
{
	const text = normalize(search);
	return items.filter(item =>
		(filter === 'all' || item.status === filter)
		&& (normalize(item.name).includes(text) || item.positions.some(position => (position.options ?? [{ name: position.product_name }]).some(option => normalize(option.name).includes(text)))));
}

// Recipes that make an ingredient of this one, by product. A recipe that needs its own result is of no use.
export function findMixes(items, item)
{
	const needs = (recipe, productId) => recipe.positions.some(position => position.product_id === productId);
	return new Map(items
		.filter(other => other.id !== item.id && other.productId && other.positions.length > 0 && needs(item, other.productId) && !needs(other, other.productId))
		.map(other => [other.productId, other]));
}

// The servings of a recipe that makes a product are the amount of it in its stock unit
export function scaleRecipe(recipe, servings)
{
	const factor = servings / recipe.servings;
	return {
		...recipe, servings,
		positions: recipe.positions.map(position =>
		{
			const amount = position.recipe_amount * factor;
			const isFulfilled = position.only_check_single_unit_in_stock === 1 ? position.need_fulfilled : Number(position.stock_amount >= amount);
			return { ...position, recipe_amount: amount, need_fulfilled: isFulfilled };
		})
	};
}

export function buildIngredients({ recipeId, positions, recipes, products, units, conversions })
{
	const productsById = new Map(products.map(product => [product.id, product]));
	const unitsById = new Map(units.map(unit => [unit.id, unit]));
	const own = positions.filter(position => position.recipe_id === recipeId);
	const missing = new Set(missingProducts(own).map(product => product.productId));
	const groups = new Map([[null, []]]);

	for (const position of own)
	{
		const stockUnitId = productsById.get(position.product_id)?.qu_id_stock;
		// Amounts are in stock units, except when any stock is enough
		const keepsUnit = position.only_check_single_unit_in_stock === 1 || position.qu_id === stockUnitId;
		const factor = keepsUnit ? 1 : conversions.find(c => c.product_id === position.product_id && c.from_qu_id === stockUnitId && c.to_qu_id === position.qu_id)?.factor;
		const included = position.child_recipe_id !== recipeId ? recipes.find(recipe => recipe.id === position.child_recipe_id)?.name : null;
		const name = position.ingredient_group || included || null;

		groups.set(name, [...groups.get(name) ?? [], {
			key: `${position.child_recipe_id}-${position.recipe_pos_id}`,
			positionId: position.recipe_pos_id,
			options: position.options ?? null,
			productId: position.product_id,
			name: position.product_name,
			note: position.note,
			amount: position.recipe_amount * (factor ?? 1),
			unit: unitsById.get(factor ? position.qu_id : stockUnitId),
			variable: position.recipe_variable_amount || null,
			missing: missing.has(position.product_id)
		}]);
	}

	return [...groups].map(([name, items]) => ({ name, items })).filter(group => group.items.length > 0);
}

export const subProducts = (products, productId) => products.filter(product => product.active === 1 && product.parent_product_id === productId);

// Grocy refuses to take a product that is only in stock as sub products, so each one is booked itself.
// The amounts are in the stock unit of the booked product.
export function planBookings(positions, data)
{
	return distribute(positions, data).bookings;
}

// Null when there is not enough in stock
export function planAmount(productId, amount, data)
{
	const { bookings, shortage } = distribute([{ product_id: productId, recipe_amount: amount }], data);
	return shortage > amount * 1e-6 ? null : bookings;
}

function distribute(positions, { products, stock, conversions })
{
	const productsById = new Map(products.map(product => [product.id, product]));
	const rows = new Map(stock.map(row => [row.product_id, row]));
	const taken = new Map();
	let shortage = 0;

	for (const position of positions.filter(({ only_check_single_unit_in_stock: single }) => single !== 1))
	{
		const unitId = productsById.get(position.product_id)?.qu_id_stock;
		const children = subProducts(products, position.product_id)
			.filter(product => rows.has(product.id))
			.sort((a, b) => rows.get(a.id).best_before_date.localeCompare(rows.get(b.id).best_before_date))
			.map(product => ({
				id: product.id,
				factor: product.qu_id_stock === unitId ? 1 : conversions.find(c => c.product_id === product.id && c.from_qu_id === unitId && c.to_qu_id === product.qu_id_stock)?.factor
			}));

		let needed = position.recipe_amount;
		for (const { id, factor } of [{ id: position.product_id, factor: 1 }, ...children])
		{
			const before = taken.get(id) ?? 0;
			const available = (rows.get(id)?.amount ?? 0) - before;
			if (!factor || available <= 0 || needed <= 0)
			{
				continue;
			}

			// The whole stock is booked with Grocy's own figure, calculated ones could be a trace too large
			const wanted = needed * factor;
			taken.set(id, wanted >= available ? rows.get(id).amount : before + wanted);
			needed = wanted > available ? (wanted - available) / factor : 0;
		}
		shortage += needed;
	}

	return { bookings: [...taken].map(([productId, amount]) => ({ productId, amount })), shortage };
}

const SKIPPED = ['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'IFRAME'];
const BLOCKS = ['P', 'DIV', 'UL', 'OL', 'LI', 'BR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TR', 'TABLE', 'BLOCKQUOTE', 'HR', 'PRE'];

// Turns the free text of a recipe into plain blocks. Nothing of its HTML reaches the page.
export function readDescription(root)
{
	const blocks = [];
	let source = null;
	let line = '';

	const flush = type =>
	{
		let text = line.replace(/\s+/g, ' ').trim();
		line = '';
		// Left behind by recipe imports: the address is kept as source, the folder name says nothing
		if (!text || /^Cookbook-Ordner:/.test(text) || source && /^(Original|Quelle|Source):?\s*https?:\/\/\S+$/i.test(text))
		{
			return;
		}

		const heading = type === 'heading' || /^#{1,6}\s/.test(text) || text.length < 40 && text.endsWith(':');
		if (heading)
		{
			text = text.replace(/^#{1,6}\s+/, '').replace(/:$/, '');
		}
		blocks.push({ type: heading ? 'heading' : type, text });
	};

	const walk = (node, type) =>
	{
		for (const child of node.childNodes)
		{
			if (child.nodeType === 3)
			{
				line += child.nodeValue;
			}
			else if (child.nodeType === 1 && !SKIPPED.includes(child.nodeName))
			{
				const isBlock = BLOCKS.includes(child.nodeName);
				const childType = child.nodeName === 'LI' ? 'item' : /^H[1-6]$/.test(child.nodeName) ? 'heading' : type;
				if (isBlock)
				{
					flush(type);
				}
				const address = child.nodeName === 'A' ? child.getAttribute('href') : null;
				if (address && /^https?:\/\//i.test(address))
				{
					source ??= address;
				}
				walk(child, childType);
				if (isBlock)
				{
					flush(childType);
				}
			}
		}
	};

	walk(root, 'text');
	flush('text');
	return { blocks, source };
}

const PREPARATION = /^(zubereitung|anleitung|preparation|instructions|directions|method)$/i;

export function cookingSteps(blocks)
{
	const start = blocks.findIndex(block => block.type === 'heading' && PREPARATION.test(block.text));
	return blocks.slice(start + 1);
}
