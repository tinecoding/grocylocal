import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoader } from '../../public/touch/loader.js';

function deferredLoad()
{
	const pending = [];
	return { pending, load: () => new Promise(resolve => pending.push(resolve)) };
}

const tick = () => new Promise(resolve => setImmediate(resolve));

test('data loaded while something changed is thrown away and loaded again', async () =>
{
	const { pending, load } = deferredLoad();
	const applied = [];
	const loader = createLoader(load);
	const run = loader.run(data => applied.push(data));
	loader.changed();
	pending[0]('stale');
	await tick();
	assert.deepEqual(applied, []);
	pending[1]('fresh');
	await run;
	assert.deepEqual(applied, ['fresh']);
});

test('an older load never replaces a newer one', async () =>
{
	const { pending, load } = deferredLoad();
	const applied = [];
	const loader = createLoader(load);
	const first = loader.run(data => applied.push(data));
	const second = loader.run(data => applied.push(data));
	pending[1]('new');
	await second;
	pending[0]('old');
	await first;
	assert.deepEqual(applied, ['new']);
});
