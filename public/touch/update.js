const INTERVAL = 5 * 60 * 1000;

// Pages stay open for days on phones and tablets and would keep running an old version of the frontend.
// The start page names the current one.
export function createUpdateCheck({ url, version, fetch, now })
{
	let lastCheck = now();

	return async () =>
	{
		if (now() - lastCheck < INTERVAL)
		{
			return false;
		}

		lastCheck = now();
		try
		{
			const response = await fetch(url, { cache: 'no-store', credentials: 'same-origin' });
			const current = response.ok && /\/touch\/main\.js\?v=(\w+)/.exec(await response.text())?.[1];
			return Boolean(current) && current !== version;
		}
		catch (error)
		{
			return false;
		}
	};
}
