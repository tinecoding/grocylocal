import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAmount, parseAmount, toIsoDate, unitName } from '../../public/touch/model/format.js';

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
