// Keeps slow answers from overwriting what the user changed in the meantime
export function createLoader(load)
{
	let changes = 0;
	let latest = 0;

	return {
		changed()
		{
			changes++;
		},
		async run(apply)
		{
			const id = ++latest;
			let data;
			let seen;
			do
			{
				seen = changes;
				data = await load();
			}
			while (id === latest && seen !== changes);

			if (id === latest)
			{
				apply(data);
			}
		}
	};
}
