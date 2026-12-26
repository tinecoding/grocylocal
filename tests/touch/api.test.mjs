import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, ApiError } from '../../public/touch/api.js';

function fakeFetch(status, body, calls = [])
{
	return async (url, options) =>
	{
		calls.push({ url, options });
		return new Response(body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body), { status });
	};
}

test('requests are built from the base URL, also in a subdirectory', async () =>
{
	const calls = [];
	const api = createApi({ baseUrl: 'http://x/g/', fetch: fakeFetch(200, [1], calls), onUnauthorized() { } });
	assert.deepEqual(await api.get('/stock'), [1]);
	assert.equal(calls[0].url, 'http://x/g/api/stock');
	assert.equal(calls[0].options.method, 'GET');
	assert.equal(calls[0].options.body, undefined);
});

test('post, put and del send method and JSON body', async () =>
{
	const calls = [];
	const api = createApi({ baseUrl: 'http://x', fetch: fakeFetch(200, {}, calls), onUnauthorized() { } });
	await api.post('/a', { amount: 1 });
	await api.put('/b', { done: 1 });
	await api.del('/c');
	assert.deepEqual(calls.map(c => c.options.method), ['POST', 'PUT', 'DELETE']);
	assert.equal(calls[0].options.body, '{"amount":1}');
	assert.equal(calls[0].options.headers['Content-Type'], 'application/json');
});

test('204 resolves to null', async () =>
{
	const api = createApi({ baseUrl: 'http://x', fetch: fakeFetch(204), onUnauthorized() { } });
	assert.equal(await api.put('/x', {}), null);
});

test('error carries the Grocy message', async () =>
{
	const api = createApi({ baseUrl: 'http://x/g', fetch: fakeFetch(400, { error_message: 'Nope' }), onUnauthorized() { } });
	await assert.rejects(api.get('/stock'), e => e instanceof ApiError && e.status === 400 && e.message === 'Nope');
});

test('an error without JSON body still rejects with its status', async () =>
{
	const api = createApi({ baseUrl: 'http://x', fetch: fakeFetch(502, '<html>'), onUnauthorized() { } });
	await assert.rejects(api.get('/stock'), e => e instanceof ApiError && e.status === 502);
});

test('401 calls onUnauthorized once and rejects', async () =>
{
	let count = 0;
	const api = createApi({ baseUrl: 'http://x', fetch: fakeFetch(401), onUnauthorized() { count++; } });
	await assert.rejects(api.get('/stock'), e => e.status === 401);
	assert.equal(count, 1);
});

test('network failure rejects with status 0', async () =>
{
	const api = createApi({ baseUrl: 'http://x', fetch: async () => { throw new TypeError('offline'); }, onUnauthorized() { } });
	await assert.rejects(api.get('/stock'), e => e instanceof ApiError && e.status === 0);
});

test('putFile sends the file itself instead of JSON', async () =>
{
	let sent;
	const api = createApi({ baseUrl: '', fetch: async (url, options) => { sent = { url, options }; return new Response(null, { status: 204 }); }, onUnauthorized: () => {} });
	const blob = new Blob(['x']);
	await api.putFile('/files/a/b', blob);
	assert.equal(sent.options.method, 'PUT');
	assert.equal(sent.options.body, blob);
	assert.equal(sent.options.headers['Content-Type'], 'application/octet-stream');
});
