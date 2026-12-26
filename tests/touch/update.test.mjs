import test from 'node:test';
import assert from 'node:assert/strict';
import { createUpdateCheck } from '../../public/touch/update.js';

const page = version => ({ ok: true, text: async () => `<script type="module" src="/touch/main.js?v=${version}"></script>` });

function setup(response)
{
	let time = 0;
	let requests = 0;
	const check = createUpdateCheck({
		url: '/app',
		version: 'aaa',
		now: () => time,
		fetch: async () => { requests++; if (response instanceof Error) { throw response; } return response; }
	});
	return { check, requests: () => requests, wait: minutes => { time += minutes * 60000; } };
}

test('a newer version on the server is noticed, the same one is not', async () =>
{
	for (const [version, expected] of [['bbb', true], ['aaa', false]])
	{
		const { check, wait } = setup(page(version));
		wait(5);
		assert.equal(await check(), expected);
	}
});

test('the server is asked every five minutes at most, and not right after loading', async () =>
{
	const { check, requests, wait } = setup(page('aaa'));
	await check();
	assert.equal(requests(), 0);
	wait(5);
	await check();
	await check();
	assert.equal(requests(), 1);
	wait(5);
	await check();
	assert.equal(requests(), 2);
});

test('a login page, an error or no connection is no update', async () =>
{
	for (const response of [{ ok: true, text: async () => '<form>Login</form>' }, { ok: false, text: async () => '' }, new TypeError('offline')])
	{
		const { check, wait } = setup(response);
		wait(5);
		assert.equal(await check(), false);
	}
});
