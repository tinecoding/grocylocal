import { editableAmount, parseAmount } from './format.js';

const NO_SUGGESTION = 0;
const NEVER = -1;

const isZero = text => /^0*([.,]0*)?$/.test(String(text).trim());
const parseNumber = text => isZero(text) ? 0 : parseAmount(text);

function parseDays(text)
{
	const days = parseNumber(text);
	return Number.isInteger(days) ? days : null;
}

const ownConversions = (product, direct) => direct.filter(conversion => conversion.product_id === product.id);
const isPair = (a, from, to) => a.from_qu_id === from && a.to_qu_id === to;

// Grocy stores both directions, the one with the larger number is easier to read
export function conversionRows(product, direct, locale)
{
	const rows = [];
	for (const conversion of ownConversions(product, direct))
	{
		const { id, from_qu_id: from, to_qu_id: to, factor } = conversion;
		const inverse = ownConversions(product, direct).find(other => isPair(other, to, from));
		const preferInverse = factor < 1 || (factor === 1 && to === product.qu_id_stock);
		if (preferInverse && !inverse)
		{
			rows.push({ id, from: to, to: from, text: editableAmount(1 / factor, locale), inverted: true });
		}
		else if (!preferInverse)
		{
			rows.push({ id, from, to, text: editableAmount(factor, locale) });
		}
	}
	return rows;
}

const dueFields = (days, locale) => ({
	dueMode: days === NEVER ? 'never' : days > 0 ? 'days' : 'none',
	dueDays: days > 0 ? editableAmount(days, locale) : ''
});

const optionalNumber = (number, locale) => number > 0 ? editableAmount(number, locale) : '';

export function buildForm(product, direct, locale)
{
	return {
		name: product.name,
		groupId: product.product_group_id || null,
		locationId: product.location_id || null,
		...dueFields(product.default_best_before_days, locale),
		openDays: optionalNumber(product.default_best_before_days_after_open, locale),
		minStock: optionalNumber(product.min_stock_amount, locale),
		stockId: product.qu_id_stock,
		purchaseId: product.qu_id_purchase,
		consumeId: product.qu_id_consume,
		conversions: conversionRows(product, direct, locale)
	};
}

export function newForm({ settings, locations, groups, units, locale })
{
	const preset = (name, options) => options.find(option => option.id === Number(settings?.['product_presets_' + name]))?.id;
	return {
		name: '',
		groupId: preset('product_group_id', groups) ?? null,
		locationId: preset('location_id', locations) ?? locations[0]?.id ?? null,
		...dueFields(Number(settings?.product_presets_default_due_days ?? 0), locale),
		openDays: '',
		minStock: '',
		stockId: preset('qu_id', units) ?? units[0]?.id ?? null,
		conversions: []
	};
}

function productFields(form)
{
	return {
		name: form.name.trim(),
		product_group_id: form.groupId,
		location_id: form.locationId,
		default_best_before_days: { never: NEVER, none: NO_SUGGESTION, days: parseDays(form.dueDays) }[form.dueMode],
		default_best_before_days_after_open: parseDays(form.openDays),
		min_stock_amount: parseNumber(form.minStock)
	};
}

export function newProduct(form)
{
	const unit = form.stockId;
	return { ...productFields(form), qu_id_stock: unit, qu_id_purchase: unit, qu_id_consume: unit, qu_id_price: unit };
}

// Follows conversions over several steps, like Grocy does
function reachableUnits(start, pairs)
{
	const reached = new Set([start]);
	for (const unit of reached)
	{
		for (const [from, to] of pairs)
		{
			if (from === unit)
			{
				reached.add(to);
			}
			else if (to === unit)
			{
				reached.add(from);
			}
		}
	}
	return reached;
}

// "missing" are the units Grocy needs a conversion for
export function checkForm(product, direct, form)
{
	const { name, location_id: locationId, default_best_before_days: dueDays, default_best_before_days_after_open: openDays, min_stock_amount: minStock } = productFields(form);
	const errors = [
		!name && 'name',
		!locationId && 'locationId',
		(dueDays === null || (form.dueMode === 'days' && dueDays === 0)) && 'dueDays',
		openDays === null && 'openDays',
		minStock === null && 'minStock',
		form.conversions.some(row => parseAmount(row.text) === null || !row.from || !row.to || row.from === row.to) && 'conversions'
	].filter(Boolean);

	const pairs = [
		...direct.filter(conversion => !conversion.product_id).map(conversion => [conversion.from_qu_id, conversion.to_qu_id]),
		...form.conversions.map(row => [row.from, row.to])
	];
	const reached = reachableUnits(form.stockId, pairs);
	const needed = product ? [form.purchaseId, form.consumeId, product.qu_id_price] : [];
	const missing = [...new Set(needed)].filter(unit => unit && !reached.has(unit));

	return { valid: errors.length === 0 && missing.length === 0, missing, errors };
}

export function diffForm(product, direct, form, locale)
{
	const fields = values => ({ ...productFields(values), qu_id_purchase: values.purchaseId, qu_id_consume: values.consumeId });
	// Compared with the untouched form, so rounding for display is no change
	const untouched = fields(buildForm(product, direct, locale));
	const changes = Object.fromEntries(Object.entries(fields(form)).filter(([key, value]) => value !== untouched[key]));

	const before = conversionRows(product, direct, locale);
	const stored = id => direct.find(conversion => conversion.id === id);
	const kept = new Set(form.conversions.map(row => row.id).filter(Boolean));
	const removed = new Map(before.filter(row => !kept.has(row.id)).map(row => [row.id, stored(row.id)]));
	const added = [];
	const changed = [];
	const change = (conversion, factor) => changed.push({ id: conversion.id, before: { factor: conversion.factor }, after: { factor } });

	for (const row of form.conversions)
	{
		const factor = parseAmount(row.text);
		if (row.id)
		{
			if (row.text !== before.find(other => other.id === row.id).text)
			{
				change(stored(row.id), row.inverted ? 1 / factor : factor);
			}
			continue;
		}

		// Entered again after removing it: Grocy allows every pair only once
		const again = [...removed.values()].find(old => isPair(old, row.from, row.to) || isPair(old, row.to, row.from));
		if (again)
		{
			removed.delete(again.id);
			change(again, isPair(again, row.from, row.to) ? factor : 1 / factor);
		}
		else
		{
			added.push({ product_id: product.id, from_qu_id: row.from, to_qu_id: row.to, factor });
		}
	}

	return {
		changes, added, changed,
		removed: [...removed.values()].map(({ id, product_id, from_qu_id, to_qu_id, factor }) => ({ id, product_id, from_qu_id, to_qu_id, factor }))
	};
}
