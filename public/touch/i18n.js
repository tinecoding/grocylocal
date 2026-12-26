export const texts = {
	de: {
		'nav.label': 'Hauptnavigation',
		'nav.stock': 'Vorrat',
		'nav.more': 'Mehr',
		'more.title': 'Mehr',
		'more.intro': 'Diese Bereiche öffnen sich noch in der klassischen Ansicht.',
		'more.shopping': 'Einkaufsliste',
		'more.recipes': 'Rezepte',
		'more.mealplan': 'Essensplan',
		'more.tasks': 'Aufgaben',
		'more.chores': 'Hausarbeiten',
		'more.calendar': 'Kalender',
		'more.products': 'Produkte verwalten',
		'more.settings': 'Einstellungen',
		'more.classic': 'Klassische Ansicht',
		'due.expiredYesterday': 'Seit gestern abgelaufen',
		'due.expiredDays': 'Seit {days} Tagen abgelaufen',
		'due.overdueYesterday': 'Seit gestern überfällig',
		'due.overdueDays': 'Seit {days} Tagen überfällig',
		'due.today': 'Läuft heute ab',
		'due.tomorrow': 'Läuft morgen ab',
		'due.inDays': 'Läuft in {days} Tagen ab',
		'due.date': 'Haltbar bis {date}',
		'due.never': 'Unbegrenzt haltbar',
		'due.outOfStock': 'Nicht vorrätig',
		'error.network': 'Keine Verbindung zu Grocy.',
		'error.unknown': 'Grocy hat einen Fehler gemeldet ({status}).',
		'error.retry': 'Erneut versuchen'
	},
	en: {
		'nav.label': 'Main navigation',
		'nav.stock': 'Stock',
		'nav.more': 'More',
		'more.title': 'More',
		'more.intro': 'These areas still open in the classic view.',
		'more.shopping': 'Shopping list',
		'more.recipes': 'Recipes',
		'more.mealplan': 'Meal plan',
		'more.tasks': 'Tasks',
		'more.chores': 'Chores',
		'more.calendar': 'Calendar',
		'more.products': 'Manage products',
		'more.settings': 'Settings',
		'more.classic': 'Classic view',
		'due.expiredYesterday': 'Expired yesterday',
		'due.expiredDays': 'Expired {days} days ago',
		'due.overdueYesterday': 'Overdue since yesterday',
		'due.overdueDays': 'Overdue for {days} days',
		'due.today': 'Due today',
		'due.tomorrow': 'Due tomorrow',
		'due.inDays': 'Due in {days} days',
		'due.date': 'Good until {date}',
		'due.never': 'Never expires',
		'due.outOfStock': 'Out of stock',
		'error.network': 'No connection to Grocy.',
		'error.unknown': 'Grocy reported an error ({status}).',
		'error.retry': 'Try again'
	}
};

export function createT(locale)
{
	const language = /^de(_|-|$)/i.test(locale) ? 'de' : 'en';

	return (key, vars = {}) => (texts[language][key] ?? key).replace(/\{(\w+)\}/g, (match, name) => vars[name] ?? match);
}

export function errorText(error, t)
{
	if (error.message)
	{
		return error.message;
	}

	return error.status === 0 ? t('error.network') : t('error.unknown', { status: error.status });
}
