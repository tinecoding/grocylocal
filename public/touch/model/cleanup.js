// Products whose own stock has a due date, by product group
export function buildCleanup({ items, groups, onlyOverdue })
{
	const names = new Map(groups.map(group => [group.id, group.name]));
	const sections = new Map();

	for (const item of items)
	{
		if (item.ownAmount > 0 && item.daysLeft !== null && (!onlyOverdue || item.daysLeft < 0))
		{
			const name = names.get(item.groupId) ?? null;
			sections.set(name, [...sections.get(name) ?? [], item]);
		}
	}

	return [...sections]
		.map(([name, sectionItems]) => ({ name, items: sectionItems }))
		.sort((a, b) => (a.name === null) - (b.name === null) || (a.name ?? '').localeCompare(b.name ?? '', 'de'));
}
