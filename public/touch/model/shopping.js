const LIST_KEY = 'grocy.touch.shoppingListId';
const DEFAULT_LIST_ID = 1;

export function currentListId()
{
	return Number(window.localStorage.getItem(LIST_KEY)) || DEFAULT_LIST_ID;
}

export function rememberListId(listId)
{
	window.localStorage.setItem(LIST_KEY, String(listId));
}
