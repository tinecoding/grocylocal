export class ApiError extends Error
{
	constructor(message, status)
	{
		super(message);
		this.name = 'ApiError';
		this.status = status;
	}
}

export function createApi({ baseUrl, fetch, onUnauthorized })
{
	const root = baseUrl.replace(/\/+$/, '') + '/api';

	async function request(method, path, body, file)
	{
		const options = { method, headers: { 'Accept': 'application/json' }, credentials: 'same-origin' };
		if (body !== undefined)
		{
			options.headers['Content-Type'] = 'application/json';
			options.body = JSON.stringify(body);
		}

		if (file !== undefined)
		{
			options.headers['Content-Type'] = 'application/octet-stream';
			options.body = file;
		}

		let response;
		try
		{
			response = await fetch(root + path, options);
		}
		catch (error)
		{
			throw new ApiError('', 0);
		}

		if (response.status === 401)
		{
			onUnauthorized();
			throw new ApiError('', 401);
		}

		const text = await response.text();
		let data = null;
		try
		{
			data = text ? JSON.parse(text) : null;
		}
		catch (error)
		{
			throw new ApiError('', response.status);
		}

		if (!response.ok)
		{
			throw new ApiError(data?.error_message ?? '', response.status);
		}

		return data;
	}

	return {
		get: path => request('GET', path),
		post: (path, body = {}) => request('POST', path, body),
		put: (path, body) => request('PUT', path, body),
		putFile: (path, file) => request('PUT', path, undefined, file),
		del: path => request('DELETE', path)
	};
}
