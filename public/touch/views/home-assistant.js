import { html, useEffect, useState } from '../vendor/preact-htm.js';
import { errorText } from '../i18n.js';
import { toLocaleTag } from '../model/format.js';
import { useAction } from '../ui.js';

const ActionError = ({ action }) => action.error && html`<p class="notice notice-error" role="alert">${action.error}</p>`;

function ConnectionForm({ api, t, status, onConnected, onCancel })
{
	const [url, setUrl] = useState(status.url ?? '');
	const [token, setToken] = useState('');
	const saving = useAction(t);

	const submit = event =>
	{
		event.preventDefault();
		saving.run(async () => onConnected(await api.post('/homeassistant/connection', { url, token })));
	};

	return html`
		<form class="panel" onSubmit=${submit}>
			<h2>${t('ha.connection')}</h2>
			<label class="form-row">
				<span>${t('ha.url')}</span>
				<input class="field" type="text" inputmode="url" autocapitalize="none" autocorrect="off" spellcheck=${false} autocomplete="off" placeholder="http://homeassistant.local:8123" value=${url} onInput=${event => setUrl(event.target.value)} />
			</label>
			<label class="form-row">
				<span>${t('ha.token')}</span>
				<input class="field" type="password" autocomplete="off" placeholder=${status.connected ? t('ha.tokenKept') : ''} value=${token} onInput=${event => setToken(event.target.value)} />
			</label>
			<p class="hint">${t('ha.tokenHint')}</p>
			<${ActionError} action=${saving} />
			<div class="panel-actions">
				<button class="button" type="submit" disabled=${saving.busy || !url.trim() || (!status.connected && !token.trim())}>${t('ha.connect')}</button>
				${onCancel && html`<button class="button button-quiet" type="button" onClick=${onCancel}>${t('shopping.cancel')}</button>`}
			</div>
		</form>`;
}

function ListForm({ api, t, status, sources, targets, onSaved })
{
	const [entityId, setEntityId] = useState(status.entity_id ?? '');
	const [listId, setListId] = useState(targets.some(list => list.id === status.list_id) ? status.list_id : targets[0].id);
	const [enabled, setEnabled] = useState(status.enabled);
	const saving = useAction(t);
	// The saved list may be missing while Home Assistant starts
	const options = !status.entity_id || sources.some(list => list.id === status.entity_id) ? sources : [...sources, { id: status.entity_id, name: status.entity_id }];

	const submit = event =>
	{
		event.preventDefault();
		saving.run(async () => onSaved(await api.put('/homeassistant', { entity_id: entityId, list_id: listId, enabled })));
	};

	if (options.length === 0)
	{
		return html`<p class="notice notice-error" role="alert">${t('ha.noLists')}</p>`;
	}

	return html`
		<form onSubmit=${submit}>
			<label class="form-row">
				<span>${t('ha.sourceList')}</span>
				<select class="field" value=${entityId} onChange=${event => setEntityId(event.target.value)}>
					<option value="" disabled>${t('ha.choose')}</option>
					${options.map(list => html`<option key=${list.id} value=${list.id}>${list.name}</option>`)}
				</select>
			</label>
			${targets.length > 1 && html`
				<label class="form-row">
					<span>${t('ha.targetList')}</span>
					<select class="field" value=${listId} onChange=${event => setListId(Number(event.target.value))}>
						${targets.map(list => html`<option key=${list.id} value=${list.id}>${list.name}</option>`)}
					</select>
				</label>`}
			<label class="form-check">
				<input type="checkbox" checked=${enabled} onChange=${event => setEnabled(event.target.checked)} />
				<span>${t('ha.enabled')}</span>
			</label>
			${!status.last_run && html`<p class="hint">${t('ha.warning')}</p>`}
			<${ActionError} action=${saving} />
			<button class="button" type="submit" disabled=${saving.busy || !entityId}>${t('ha.save')}</button>
		</form>`;
}

export function HomeAssistantView({ api, t, config, showToast })
{
	const [data, setData] = useState(null);
	const [sources, setSources] = useState(null);
	const [error, setError] = useState(null);
	const [editing, setEditing] = useState(false);
	const working = useAction(t);

	const loadSources = async () =>
	{
		setError(null);
		try
		{
			setSources(await api.get('/homeassistant/lists'));
		}
		catch (reason)
		{
			setError(reason);
		}
	};

	const load = async () =>
	{
		setError(null);
		try
		{
			const [status, targets, products] = await Promise.all([api.get('/homeassistant'), api.get('/objects/shopping_lists'), api.get('/objects/products')]);
			setData({ status, targets, products });
			if (status.connected)
			{
				await loadSources();
			}
		}
		catch (reason)
		{
			setError(reason);
		}
	};

	useEffect(() =>
	{
		load();
	}, []);

	const setStatus = status => setData(current => ({ ...current, status }));
	const refresh = async () => setStatus(await api.get('/homeassistant'));

	const connected = async lists =>
	{
		await refresh();
		setSources(lists);
		setError(null);
		setEditing(false);
	};

	const saved = status =>
	{
		setStatus(status);
		showToast({ text: t('ha.saved') });
	};

	const disconnect = () => working.run(async () =>
	{
		await api.del('/homeassistant/connection');
		await refresh();
		setSources(null);
		setError(null);
		showToast({ text: t('ha.disconnected') });
	});

	const syncNow = () => working.run(async () => setStatus(await api.post('/homeassistant/sync')));

	const forget = name => working.run(async () =>
	{
		await api.put('/homeassistant/names', { name, product_id: null });
		await refresh();
	});

	const status = data?.status;
	const time = status?.last_run && new Intl.DateTimeFormat(toLocaleTag(config.locale), { dateStyle: 'short', timeStyle: 'short' }).format(new Date(status.last_run));
	const productName = id => data.products.find(product => product.id === id)?.name ?? t('ha.productGone');

	return html`
		<div class="narrow">
			<a class="group-action" href="#/more">${t('ha.back')}</a>
			<header class="page-header"><h1>${t('ha.title')}</h1></header>
			<p class="page-intro">${t('ha.intro')}</p>
			${error && html`
				<div class="notice notice-error" role="alert">
					<p>${errorText(error, t)}</p>
					<button class="button" type="button" onClick=${data ? loadSources : load}>${t('error.retry')}</button>
				</div>`}
			${!data && !error && html`<p class="notice" role="status">${t('ha.loading')}</p>`}
			${data && (!status.connected || editing) && html`<${ConnectionForm} api=${api} t=${t} status=${status} onConnected=${connected} onCancel=${editing && (() => setEditing(false))} />`}
			${data && status.connected && !editing && html`
				<section class="panel">
					<h2>${t('ha.connected', { url: status.url })}</h2>
					${sources && html`<${ListForm} key=${status.url} api=${api} t=${t} status=${status} sources=${sources} targets=${data.targets} onSaved=${saved} />`}
				</section>
				<section class="panel">
					<h2>${time ? t('ha.lastRun', { time }) : t('ha.neverRun')}</h2>
					${status.last_error && html`<p class="notice notice-error" role="alert">${errorText({ message: status.last_error }, t)}</p>`}
					<${ActionError} action=${working} />
					<div class="panel-actions">
						<button class="button" type="button" disabled=${working.busy || !status.enabled} onClick=${syncNow}>${t('ha.syncNow')}</button>
						<button class="button button-quiet" type="button" onClick=${() => setEditing(true)}>${t('ha.change')}</button>
						<button class="button button-quiet" type="button" disabled=${working.busy} onClick=${disconnect}>${t('ha.disconnect')}</button>
					</div>
				</section>`}
			${data && html`
				<section class="panel">
					<h2>${t('ha.names')}</h2>
					${status.names.length === 0
						? html`<p class="hint">${t('ha.namesEmpty')}</p>`
						: html`
							<ul class="name-list">
								${status.names.map(({ name, product_id: productId }) => html`
									<li key=${name}>
										<span class="shopping-text"><span class="stock-name">${name}</span><span class="stock-location">${productName(productId)}</span></span>
										<button class="button button-quiet" type="button" aria-label=${`${t('ha.forget')}: ${name}`} disabled=${working.busy} onClick=${() => forget(name)}>${t('ha.forget')}</button>
									</li>`)}
							</ul>`}
				</section>`}
		</div>`;
}
