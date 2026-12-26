import { html, useEffect, useState } from '../vendor/preact-htm.js';
import { dropDueDatesForAll } from '../actions.js';
import { errorText } from '../i18n.js';
import { buildCleanup } from '../model/cleanup.js';
import { dueText } from '../model/stock.js';
import { Sheet, useAction } from '../ui.js';

export function CleanupView({ api, t, config, showToast, load })
{
	const [data, setData] = useState(null);
	const [error, setError] = useState(null);
	const [onlyOverdue, setOnlyOverdue] = useState(true);
	const [selected, setSelected] = useState(new Set());
	const [confirming, setConfirming] = useState(false);
	const [done, setDone] = useState(0);
	const [failed, setFailed] = useState([]);
	const changing = useAction(t);

	const reload = async () =>
	{
		try
		{
			const [stock, groups] = await Promise.all([load(api, config), api.get('/objects/product_groups')]);
			setData({ items: stock.items, groups });
			setError(null);
		}
		catch (reason)
		{
			setError(reason);
		}
	};

	useEffect(() => { reload(); }, []);

	const header = html`
		<a class="group-action" href="#/stock">${t('cleanup.back')}</a>
		<header class="page-header"><h1>${t('cleanup.title')}</h1></header>
		<p class="page-intro">${t('cleanup.intro')}</p>
		${error && html`
			<div class="notice notice-error" role="alert">
				<p>${errorText(error, t)}</p>
				<button class="button" type="button" onClick=${reload}>${t('error.retry')}</button>
			</div>`}`;

	if (!data)
	{
		return html`<div class="narrow">${header}${!error && html`<p class="notice" role="status">${t('stock.loading')}</p>`}</div>`;
	}

	const sections = buildCleanup({ ...data, onlyOverdue });
	// Only what is visible gets changed
	const chosen = sections.flatMap(section => section.items).filter(item => selected.has(item.id));

	const toggle = (items, on) => setSelected(current =>
	{
		const next = new Set(current);
		items.forEach(item => on ? next.add(item.id) : next.delete(item.id));
		return next;
	});

	const change = () => changing.run(async () =>
	{
		setDone(0);
		const failures = await dropDueDatesForAll(api, chosen.map(item => item.id), setDone);
		setFailed(failures.map(({ id, error: reason }) => `${chosen.find(item => item.id === id).name} (${errorText(reason, t)})`));
		setSelected(new Set(failures.map(({ id }) => id)));
		setConfirming(false);
		if (failures.length < chosen.length)
		{
			showToast({ text: t('toast.cleaned') });
		}
		await reload();
	});

	const submitText = chosen.length === 1 ? t('cleanup.submitOne') : t('cleanup.submit', { count: chosen.length });

	return html`
		<div class="narrow">
			${header}
			<div class="toolbar">
				<div class="chips" role="group" aria-label=${t('cleanup.show')}>
					<button class="chip" type="button" aria-pressed=${String(onlyOverdue)} onClick=${() => setOnlyOverdue(true)}>${t('cleanup.overdue')}</button>
					<button class="chip" type="button" aria-pressed=${String(!onlyOverdue)} onClick=${() => setOnlyOverdue(false)}>${t('cleanup.all')}</button>
				</div>
			</div>
			${failed.length > 0 && html`<p class="notice notice-error" role="alert">${t('cleanup.failed', { names: failed.join(', ') })}</p>`}
			${sections.length === 0 && html`<p class="notice" role="status">${t('cleanup.nothing')}</p>`}
			${sections.map(section =>
			{
				const all = section.items.every(item => selected.has(item.id));
				const name = section.name ?? t('shopping.other');
				return html`
					<section key=${section.name}>
						<div class="group-head">
							<h2 class="group-title">${name}</h2>
							<button class="group-action" type="button" aria-label=${`${name}: ${t(all ? 'cleanup.selectNone' : 'cleanup.selectAll')}`} onClick=${() => toggle(section.items, !all)}>${t(all ? 'cleanup.selectNone' : 'cleanup.selectAll')}</button>
						</div>
						<ul class="shopping-list">
							${section.items.map(item => html`
								<li class="shopping-item" key=${item.id}>
									<button class="shopping-row select-row" type="button" role="checkbox" aria-checked=${String(selected.has(item.id))} onClick=${() => toggle([item], !selected.has(item.id))}>
										<svg class="check" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="4" />${selected.has(item.id) && html`<path d="M7.5 12.5l3 3 6-6.5" />`}</svg>
										<span class="shopping-text">
											<span class="stock-name">${item.name}</span>
											<span class=${'due due-' + item.status}>${dueText(item, t, config.locale)}</span>
										</span>
									</button>
								</li>`)}
						</ul>
					</section>`;
			})}
			${chosen.length > 0 && html`<div class="submit-bar"><button class="button" type="button" onClick=${() => setConfirming(true)}>${submitText}</button></div>`}
			${confirming && html`
				<${Sheet} title=${t('cleanup.question')} closeLabel=${t('close')} onClose=${() => !changing.busy && setConfirming(false)}>
					<div class="product-head"><h2>${t('cleanup.question')}</h2></div>
					<p class="hint">${t('cleanup.hint')}</p>
					${changing.busy && html`<p class="hint" role="status">${t('cleanup.progress', { done, count: chosen.length })}</p>`}
					<div class="actions">
						<button class="button" type="button" disabled=${changing.busy} onClick=${change}>${submitText}</button>
						<button class="button button-quiet" type="button" disabled=${changing.busy} onClick=${() => setConfirming(false)}>${t('purchase.back')}</button>
					</div>
				<//>`}
		</div>`;
}
