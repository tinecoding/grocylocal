import { DAY, NEVER_EXPIRES, toDays } from './format.js';
import { baseUnit } from './price.js';
import { getStatus } from './stock.js';

// UPC codes are EAN codes without their leading zero, scanners report either form
export function barcodeVariants(code)
{
	if (/^\d{12}$/.test(code))
	{
		return [code, '0' + code];
	}
	return /^0\d{12}$/.test(code) ? [code, code.slice(1)] : [code];
}

const digitsOf = text => [...text].map(Number);

function hasValidCheckDigit(code)
{
	const sum = digitsOf(code.slice(0, 12)).reduce((total, digit, index) => total + digit * (index % 2 ? 3 : 1), 0);
	return (10 - sum % 10) % 10 === Number(code[12]);
}

// Tables of the GS1 check digit for a weight with five digits
const TWICE = [0, 2, 4, 6, 8, 9, 1, 3, 5, 7];
const FIVE_PLUS = [0, 5, 1, 6, 2, 7, 3, 8, 4, 9];
const FIVE_MINUS = [0, 5, 9, 4, 8, 3, 7, 2, 6, 1];

function weightCheckDigit(weight)
{
	const tables = [FIVE_PLUS, TWICE, FIVE_MINUS, FIVE_PLUS, TWICE];
	const sum = digitsOf(weight).reduce((total, digit, index) => total + tables[index][digit], 0);
	return FIVE_MINUS.indexOf((10 - sum % 10) % 10);
}

// Packed meat, fish and cheese: 28, article (4), check digit of the weight, weight in grams (5), check digit.
// Every pack has another code, only the first six digits stay the same.
export function parseWeightCode(code)
{
	if (!/^28\d{11}$/.test(code) || !hasValidCheckDigit(code) || weightCheckDigit(code.slice(7, 12)) !== Number(code[6]))
	{
		return null;
	}
	const grams = Number(code.slice(7, 12));
	return grams > 0 ? { article: code.slice(0, 6), grams } : null;
}

export function buildScanItem(details, { today, dueSoonDays })
{
	const { product } = details;
	const amount = details.is_aggregated_amount === 1 ? details.stock_amount_aggregated : details.stock_amount;
	const dueDate = amount > 0 && details.next_due_date && details.next_due_date !== NEVER_EXPIRES ? details.next_due_date : null;
	const daysLeft = dueDate ? toDays(dueDate) - toDays(today) : null;

	return {
		id: product.id,
		name: product.name,
		picture: product.picture_file_name,
		amount,
		unit: details.quantity_unit_stock,
		dueDate,
		daysLeft,
		status: getStatus(product, amount, daysLeft, dueSoonDays),
		canBook: product.enable_tare_weight_handling !== 1 && product.no_own_stock !== 1,
		product
	};
}

export function choosePurchaseUnit({ details, barcode, conversions, units, grams = null })
{
	const stockUnit = details.quantity_unit_stock;
	const base = grams && baseUnit(stockUnit);
	if (base?.unit === 'kg')
	{
		return { unit: stockUnit, factor: 1, amount: grams * base.factor / 1000 };
	}

	const factorOf = unitId => unitId === stockUnit.id ? 1 : conversions.find(entry => entry.from_qu_id === unitId && entry.to_qu_id === stockUnit.id)?.factor;

	for (const unitId of [barcode?.qu_id, details.product.qu_id_purchase])
	{
		const unit = units.find(candidate => candidate.id === unitId);
		const factor = unit && factorOf(unitId);
		if (factor)
		{
			return { unit, factor, amount: (unitId === barcode?.qu_id && Number(barcode.amount)) || 1 };
		}
	}

	return { unit: stockUnit, factor: 1, amount: 1 };
}

export function lastPrice(details)
{
	if (!details.last_price)
	{
		return null;
	}

	const factor = details.qu_conversion_factor_price_to_stock;
	return factor && details.quantity_unit_price
		? { price: details.last_price * factor, unit: details.quantity_unit_price }
		: { price: details.last_price, unit: details.quantity_unit_stock };
}

export function shiftDate(isoDate, { days = 0, months = 0 })
{
	const date = new Date((toDays(isoDate) + days) * DAY);
	const day = date.getUTCDate();
	date.setUTCMonth(date.getUTCMonth() + months);
	if (date.getUTCDate() !== day)
	{
		// The target month is shorter: use its last day
		date.setUTCDate(0);
	}
	return date.toISOString().slice(0, 10);
}
