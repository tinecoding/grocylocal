import test from 'node:test';
import assert from 'node:assert/strict';
import { initial, pictureUrl } from '../../public/touch/ui.js';

test('pictureUrl encodes the file name like Grocy expects it', () =>
{
	assert.equal(pictureUrl('http://x', 'cookies.jpg'), 'http://x/api/files/productpictures/Y29va2llcy5qcGc%3D?force_serve_as=picture&best_fit_width=200');
	const encoded = pictureUrl('http://x', 'Müsli.jpg').match(/productpictures\/([^?]+)/)[1];
	assert.equal(Buffer.from(decodeURIComponent(encoded), 'base64').toString('utf8'), 'Müsli.jpg');
});

test('initial is an upper case letter or a placeholder', () =>
{
	assert.equal(initial('äpfel'), 'Ä');
	assert.equal(initial(' brot'), 'B');
	assert.equal(initial(''), '?');
});
