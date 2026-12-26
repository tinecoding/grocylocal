export const toLocaleTag = locale => locale.replace('_', '-');

// Grocy's date for "no due date"
export const NEVER_EXPIRES = '2999-12-31';

export const DAY = 24 * 60 * 60 * 1000;

// ISO dates are parsed as UTC, so clock changes never shift a day
export const toDays = isoDate => Date.parse(isoDate) / DAY;

// Makes searching ignore case, accents and umlauts
export const normalize = text => text.trim().toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');

export function parseAmount(text)
{
	const normalized = String(text).trim().replace(',', '.');
	if (!/^(\d+(\.\d*)?|\.\d+)$/.test(normalized))
	{
		return null;
	}

	const amount = Number(normalized);
	return amount > 0 ? amount : null;
}

export function formatAmount(amount, locale)
{
	return new Intl.NumberFormat(toLocaleTag(locale), { maximumFractionDigits: 4 }).format(amount);
}

export function unitName(unit, amount)
{
	if (!unit)
	{
		return '';
	}

	return amount === 1 ? unit.name : unit.name_plural || unit.name;
}

export function toIsoDate(date)
{
	const pad = number => String(number).padStart(2, '0');
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const round = amount => Number(amount.toFixed(4));

export function editableAmount(amount, locale)
{
	return new Intl.NumberFormat(toLocaleTag(locale), { maximumFractionDigits: 4, useGrouping: false }).format(amount);
}

export function stepAmount(text, direction, step)
{
	const current = parseAmount(text) ?? 0;
	const next = round(current + direction * step);
	return next > 0 ? next : current || step;
}

// Amounts are shown with four decimals, so the whole stock may look slightly larger than it is
export function limitToStock(amount, stock)
{
	return amount !== null && Math.abs(amount - stock) < 0.0001 ? stock : amount;
}
