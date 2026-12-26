import test from 'node:test';
import assert from 'node:assert/strict';
import { editableAmount, formatAmount, limitToStock, parseAmount, stepAmount, toIsoDate, unitName } from '../../public/touch/model/format.js';

test('parseAmount accepts comma and point, rejects anything not positive', () =>
{
	assert.equal(parseAmount('0,5'), 0.5);
	assert.equal(parseAmount(' 2.25 '), 2.25);
	assert.equal(parseAmount('3'), 3);
	for (const invalid of ['', 'abc', '-1', '0', '1,2,3', '1e3'])
	{
		assert.equal(parseAmount(invalid), null, invalid);
	}
});

test('formatAmount hides floating point noise', () =>
{
	assert.equal(formatAmount(0.30000000000000004, 'de'), '0,3');
	assert.equal(formatAmount(12, 'de'), '12');
	assert.equal(formatAmount(1.5, 'pt_BR'), '1,5');
});

test('unitName picks singular and plural', () =>
{
	const unit = { name: 'Packung', name_plural: 'Packungen' };
	assert.equal(unitName(unit, 1), 'Packung');
	assert.equal(unitName(unit, 0), 'Packungen');
	assert.equal(unitName({ name: 'g', name_plural: null }, 5), 'g');
	assert.equal(unitName(undefined, 5), '');
});

test('toIsoDate uses the local calendar day', () =>
{
	assert.equal(toIsoDate(new Date(2026, 11, 26, 0, 5)), '2026-12-26');
});

test('stepAmount moves by the step and never reaches zero', () =>
{
	assert.equal(stepAmount('1', 1, 1), 2);
	assert.equal(stepAmount('1', -1, 1), 1);
	assert.equal(stepAmount('0,5', 1, 1), 1.5);
	assert.equal(stepAmount('0,2', 1, 0.1), 0.3);
	assert.equal(stepAmount('abc', 1, 1), 1);
	assert.equal(stepAmount('500', -1, 100), 400);
});

test('editableAmount uses the decimal sign of the language and no grouping', () =>
{
	assert.equal(editableAmount(2000.5, 'de'), '2000,5');
	assert.equal(editableAmount(2000.5, 'en'), '2000.5');
});

test('limitToStock treats a rounded amount as the whole stock', () =>
{
	assert.equal(limitToStock(0.6667, 2 / 3), 2 / 3);
	assert.equal(limitToStock(2, 1), 2);
	assert.equal(limitToStock(0.5, 1), 0.5);
	assert.equal(limitToStock(null, 1), null);
});
