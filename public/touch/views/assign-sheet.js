import { html, useState } from '../vendor/preact-htm.js';
import { suggestProducts } from '../model/shopping.js';
import { Sheet, useAction } from '../ui.js';

const MAX_RESULTS = 20;

export function AssignSheet({ t, name, title = t('shopping.assignTitle', { name }), hint = t('shopping.assignHint'), products, onAssign, onClose })
{
	const [text, setText] = useState(name);
	const saving = useAction(t);
	const results = suggestProducts(products, text, MAX_RESULTS);

	return html`
		<${Sheet} title=${title} closeLabel=${t('close')} onClose=${onClose}>
			<div class="product-head"><h2>${title}</h2></div>
			<p class="hint">${hint}</p>
			<div class="toolbar">
				<input class="field" type="search" autocomplete="off" placeholder=${t('shopping.assignSearch')} aria-label=${t('shopping.assignSearch')} value=${text} onInput=${event => setText(event.target.value)} />
			</div>
			${saving.error && html`<p class="notice notice-error" role="alert">${saving.error}</p>`}
			${results.length > 0
				? html`
					<ul class="suggestions">
						${results.map(product => html`<li key=${product.id}><button type="button" disabled=${saving.busy} onClick=${() => saving.run(() => onAssign(product))}>${product.name}</button></li>`)}
					</ul>`
				: html`<p class="hint" role="status">${t('shopping.assignNone')}</p>`}
		<//>`;
}
