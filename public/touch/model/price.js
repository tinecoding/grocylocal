import { normalize } from './format.js';

const BASE_UNITS = [
	{ unit: 'kg', factor: 1000, names: ['g', 'gramm', 'gram', 'grams'] },
	{ unit: 'kg', factor: 1, names: ['kg', 'kilo', 'kilogramm', 'kilogram', 'kilograms'] },
	{ unit: 'l', factor: 1000, names: ['ml', 'milliliter', 'mililiter', 'milliliters', 'millilitre', 'millilitres'] },
	{ unit: 'l', factor: 1, names: ['l', 'liter', 'liters', 'litre', 'litres'] }
];

// Grocy has no fixed units, so they can only be recognized by name. "factor" of the unit make one kilogram or litre.
export const baseUnit = unit => BASE_UNITS.find(({ names }) => names.includes(normalize(unit?.name ?? ''))) ?? null;

export function comparablePrice(price, unit)
{
	const base = baseUnit(unit);
	return base ? { price: price * base.factor, unit: base.unit } : { price, unit: unit.name };
}

// The history starts with the newest purchase
export function latestShopPrices(history, unit)
{
	const shops = new Map();
	for (const { date, price, shopping_location: shop } of history)
	{
		if (shop && !shops.has(shop.id))
		{
			shops.set(shop.id, { shop: shop.name, date, ...comparablePrice(price, unit) });
		}
	}
	return [...shops.values()].sort((a, b) => a.price - b.price);
}
