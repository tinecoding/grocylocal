# Touch-Oberfläche Etappe 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Eine Touch-Oberfläche unter `/app` mit Vorrat, Einkaufen und Mehr.

**Architecture:** Eine Blade-Seite liefert Konfiguration und lädt eine Preact-App aus ES-Modulen. Die App nutzt nur die vorhandene API mit der Sitzung des Browsers. Reine Logik liegt getrennt von den Ansichten und wird mit Node getestet.

**Tech Stack:** PHP 8.5/Slim/Blade, Preact + htm (`htm/preact/standalone.module.js`), `node --test`

**Spec:** `docs/superpowers/specs/2026-12-26-touch-frontend-design.md`

## Global Constraints

- Branch `touch-frontend` von `master`. Nicht pushen ohne Auftrag.
- Kein Build-Schritt, keine Änderung an `package.json`, `composer.json`, Datenbank, Services oder API.
- Bestehende Dateien: nur `routes.php` und `views/layout/default.blade.php` ändern.
- Einrückung mit Tabs, PHP-Klammern auf eigener Zeile wie im Bestand.
- Breakpoints 700 px und 1100 px. Tippflächen mindestens 48 × 48 px, Fließtext und Eingabefelder mindestens 16 px, Nebentexte und Navigation mindestens 13 px.
- Alle sichtbaren Texte über `t(key)`, Deutsch und Englisch, Rückfall Englisch.
- Status nie nur über Farbe. Rückgängig ist 8 Sekunden sichtbar.
- URLs immer aus `config.baseUrl` bzw. `config.classicBase` bilden, damit Unterverzeichnisse funktionieren.
- Dev-Server: `http://192.168.8.171:8080`. Test: `node --test tests/touch/*.test.mjs`

## Review Focus

- Produktbild antwortet mit 404 → Anfangsbuchstabe statt kaputtem Bild (Task 3)
- Doppeltes Antippen von „Verbrauchen“ → genau eine Buchung (Task 4)
- Fehlendes Produkt ohne Bestandszeile → erscheint mit Menge 0 (Task 2)
- Listeneintrag ohne Produkt oder mit gelöschtem Produkt → wird angezeigt, nichts bricht (Task 5)
- Komma als Dezimalzeichen, z. B. `0,5` → wird als 0.5 gebucht (Task 2)

## Dateien

| Datei | Aufgabe |
|---|---|
| `controllers/AppController.php` | liefert die Seite |
| `views/app.blade.php` | HTML-Hülle mit Konfiguration, ohne altes Layout |
| `public/touch/vendor/preact-htm.js` | mitgelieferte Bibliothek samt Lizenzhinweis |
| `public/touch/main.js` | Start, Navigation, Hash-Routen `#/stock`, `#/shopping`, `#/more` |
| `public/touch/api.js` | Schnittstellenaufrufe und Fehler |
| `public/touch/i18n.js` | Texte |
| `public/touch/model/stock.js`, `public/touch/model/shopping.js`, `public/touch/model/format.js` | reine Logik |
| `public/touch/ui.js` | Sheet, Toast, Stepper, ProductImage |
| `public/touch/views/{stock,shopping,more,product-sheet,purchase-form}.js` | Ansichten |
| `public/touch/app.css` | gesamte Gestaltung |
| `tests/touch/*.test.mjs` | Tests |

---

### Task 1: Seite, Navigation und Schnittstelle

**Files:** Create `controllers/AppController.php`, `views/app.blade.php`, `public/touch/{main,api,i18n}.js`, `public/touch/app.css`, `public/touch/views/more.js`, `public/touch/vendor/preact-htm.js`; Modify `routes.php`, `views/layout/default.blade.php`; Test `tests/touch/api.test.mjs`, `tests/touch/i18n.test.mjs`

**Interfaces (Produces):**
- `window.GrocyApp = { baseUrl, classicBase, locale, currency, featureFlags, userSettings, version }`
- `createApi({ baseUrl, fetch, onUnauthorized })` → `{ get(path), post(path, body), put(path, body), del(path) }`. Pfade ohne `/api`, 204 ergibt `null`.
- `class ApiError extends Error { status }`, `message` ist `error_message` von Grocy
- `createT(locale)` → `t(key, vars = {})`

- [ ] **Step 1: Tests schreiben**

```js
test('error carries Grocy message', async () => {
	const api = createApi({ baseUrl: 'http://x/g', fetch: fake(400, { error_message: 'Nope' }), onUnauthorized() {} });
	await assert.rejects(api.get('/stock'), e => e instanceof ApiError && e.status === 400 && e.message === 'Nope');
});
// base URL: get('/stock') requests 'http://x/g/api/stock'
// 204 resolves to null; 401 calls onUnauthorized once and rejects
// network failure rejects with ApiError status 0
// createT('de_AT')('nav.stock') === 'Vorrat'; createT('fr')('nav.stock') === 'Stock'
// every key exists in de and en
```

- [ ] **Step 2:** Test ausführen, erwartet: FAIL, Modul fehlt.
- [ ] **Step 3:** `api.js` und `i18n.js` schreiben, Tests erneut ausführen, erwartet: PASS.
- [ ] **Step 4:** Bibliothek mit `npm pack htm` in einem temporären Ordner holen, `preact/standalone.module.js` übernehmen, Version und Lizenzen von htm und Preact in den Dateikopf schreiben.
- [ ] **Step 5:** Route `GET /app` → `AppController::App(Request, Response, array): Response`, gerendert über `RenderPage($response, 'app')`. Konfiguration mit `json_encode(..., JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT)` ausgeben. Viewport ohne Zoomsperre, `viewport-fit=cover`. Manifest über die vorhandene Route `/manifest`.
- [ ] **Step 6:** Hülle bauen: Navigation unten bzw. links, `more.js` mit Links in die alte Oberfläche (Rezepte, Aufgaben, Hausarbeiten, Kalender, Produkte, Einstellungen, Klassische Ansicht). Links zu Funktionen, deren `GROCY_FEATURE_FLAG_*` aus ist, weglassen. Im alten Seitenmenü einen Eintrag „Neue Oberfläche“ ergänzen.
- [ ] **Step 7:** Prüfen: `curl -s -o /dev/null -w '%{http_code}' http://192.168.8.171:8080/app` ergibt `200`, `/stockoverview` ergibt weiter `200`. Mit `GROCY_MODE=production` und eigenem, temporärem Datenverzeichnis leitet `/app` ohne Anmeldung auf `/login`.
- [ ] **Step 8:** Commit `Add touch frontend shell at /app`

### Task 2: Vorratslogik

**Files:** Create `public/touch/model/{stock,format}.js`; Test `tests/touch/{stock,format}.test.mjs`

**Interfaces (Produces):**
- `buildStockItems({ stock, products, missing, units, locations, today, dueSoonDays })` → `StockItem[]`
- `StockItem = { id, name, picture, amount, amountOpened, unit, location, groupId, dueDate, daysLeft, status, missingAmount, quickConsume, quickOpen, canBook, canOpen, product }`
- `status`: `'expired' | 'overdue' | 'soon' | 'ok' | 'none'`
- `filterStock(items, { search, filter, locationId })`, `filter`: `'all' | 'due' | 'missing'`
- `defaultDueDate(product, today)` → `'YYYY-MM-DD' | null`
- `parseAmount(text)` → `number | null`, `formatAmount(n, locale)`, `unitName(unit, amount)`

- [ ] **Step 1: Tests schreiben**, `today = '2026-12-26'`, `dueSoonDays = 5`

```js
// 2026-12-25, due_type 1 → 'overdue'; due_type 2 → 'expired'
// 2026-12-26 → 'soon', daysLeft 0; 2026-12-31 → 'soon'; 2027-01-01 → 'ok'
// 2999-12-31 → status 'none', daysLeft null
// missing product without stock row → amount 0, missingAmount 4
// hide_on_stock_overview 1 → not in result
// enable_tare_weight_handling 1 → canBook false; disable_open 1 → canOpen false
// all units opened (amount 2, amountOpened 2) → canOpen false
// is_aggregated_amount 1 → amount is amount_aggregated
// sort: dated by date, then undated by name with German collation
// filterStock search 'mu' finds 'Müsli'
assert.equal(defaultDueDate({ default_best_before_days: -1 }, today), '2999-12-31');
assert.equal(defaultDueDate({ default_best_before_days: 0 }, today), null);
assert.equal(defaultDueDate({ default_best_before_days: 7 }, today), '2027-01-02');
assert.equal(parseAmount('0,5'), 0.5);
assert.equal(parseAmount('abc'), null);
assert.equal(parseAmount('-1'), null);
assert.equal(formatAmount(0.30000000000000004, 'de'), '0,3');
```

- [ ] **Step 2:** Ausführen, erwartet: FAIL.
- [ ] **Step 3:** Umsetzen. Tage als Kalendertage über `Date.UTC` rechnen, damit die Zeitumstellung nichts verschiebt. Ausführen, erwartet: PASS.
- [ ] **Step 4:** Commit `Add stock model for touch frontend`

### Task 3: Vorratsansicht

**Files:** Create `public/touch/ui.js`, `public/touch/views/stock.js`; Modify `public/touch/{main,i18n}.js`, `public/touch/app.css`; Test `tests/touch/ui.test.mjs`

**Interfaces:**
- Consumes: `buildStockItems`, `filterStock`, `createApi`
- Produces: `loadStock(api)` → `StockItem[]`, `StockView({ api, t, config })`, `ProductImage({ item })`, `Sheet({ open, onClose, title, children })`, `useToast()` → `showToast({ text, undo, isError })`, `pictureUrl(baseUrl, fileName)`, `initial(name)`

- [ ] **Step 1: Tests schreiben**

```js
assert.equal(pictureUrl('http://x', 'cookies.jpg'),
	'http://x/api/files/productpictures/Y29va2llcy5qcGc%3D?force_serve_as=picture&best_fit_width=200');
// file name with umlaut is Base64 of its UTF-8 bytes
// initial('') === '?'; initial('äpfel') === 'Ä'
```

- [ ] **Step 2:** Ausführen, erwartet: FAIL. `pictureUrl` und `initial` umsetzen, erwartet: PASS.
- [ ] **Step 3:** Karten, Suche, Filter und Ortsauswahl bauen. Quellen parallel laden: `/stock`, `/stock/volatile`, `/objects/products`, `/objects/quantity_units`, `/objects/locations`. Ladezustand, Leerzustand und Fehler mit „Erneut versuchen“ anzeigen. Bei Bildfehler (`onError`) den Anfangsbuchstaben zeigen.
- [ ] **Step 4:** `Sheet` baut auf `<dialog>` auf: Escape, Zurück-Taste und Tippen daneben schließen, der Fokus kehrt zurück. Ab 1100 px feste Spalte rechts.
- [ ] **Step 5:** Im Browser prüfen: 390, 820 und 1280 px, hell und dunkel, kein waagerechtes Scrollen, Produkt „Cookies“ zeigt „C“.
- [ ] **Step 6:** Commit `Add touch stock view`. **Danach Halt: Aussehen gemeinsam ansehen, bevor es weitergeht.**

### Task 4: Buchen im Vorrat

**Files:** Create `public/touch/views/{product-sheet,purchase-form}.js`, `public/touch/actions.js`; Modify `public/touch/views/stock.js`, `public/touch/{ui,i18n}.js`, `public/touch/app.css`; Test `tests/touch/actions.test.mjs`

**Interfaces (Produces):**
- `consume(api, id, amount)`, `open(api, id, amount)`, `purchase(api, id, { amount, dueDate, locationId })` → `{ transactionId }`
- `undo(api, transactionId)`, `addToList(api, id, amount, listId)`
- `once(fn)` → Funktion, die während eines laufenden Aufrufs dasselbe Promise zurückgibt
- `PurchaseForm({ api, t, config, product, amount, onDone })`, `onDone(transactionId)`

- [ ] **Step 1: Tests schreiben**

```js
// consume posts { amount: 2, transaction_type: 'consume', spoiled: false } to /stock/products/7/consume
// purchase posts { amount: 1, transaction_type: 'purchase', best_before_date, location_id } to /stock/products/7/add
// transactionId comes from response[0].transaction_id
// undo posts to /stock/transactions/abc/undo
// addToList posts { product_id: 7, product_amount: 2, list_id: 1 } to /stock/shoppinglist/add-product
// once: two calls before the first settles → fn runs once; after rejection it can run again
```

- [ ] **Step 2:** Ausführen, erwartet: FAIL. `actions.js` umsetzen, erwartet: PASS.
- [ ] **Step 3:** Produktdetail bauen: Mengenwahl startet bei `quickConsume`, für „Öffnen“ gilt dieselbe Menge. Ungültige Menge sperrt die Knöpfe. Bei `canBook === false` stattdessen Link zur alten Ansicht. „Öffnen“ entfällt ohne `GROCY_FEATURE_FLAG_STOCK_PRODUCT_OPENED_TRACKING`.
- [ ] **Step 4:** Einlagern: Datum aus `defaultDueDate` vorbelegen, bei `null` Pflichtfeld mit zusätzlichem Knopf „Unbegrenzt haltbar“ (`2999-12-31`). Ohne `GROCY_FEATURE_FLAG_STOCK_BEST_BEFORE_DATE_TRACKING` Feld ausblenden und `2999-12-31` senden. Ort mit Standardort des Produkts vorbelegen.
- [ ] **Step 5:** Nach jeder Buchung Bestand neu laden und Meldung mit „Rückgängig“ zeigen. Fehler zeigen die Meldung von Grocy, das Detail bleibt offen.
- [ ] **Step 6:** Am Dev-Server prüfen: 1 Packung „Cookies“ verbrauchen, Bestand 12 → 11, Rückgängig → 12. Menge 9999 zeigt eine Fehlermeldung.
- [ ] **Step 7:** Commit `Add stock bookings to touch frontend`

### Task 5: Einkaufsliste

**Files:** Create `public/touch/model/shopping.js`, `public/touch/views/shopping.js`; Modify `public/touch/{main,actions,i18n}.js`, `public/touch/app.css`; Test `tests/touch/shopping.test.mjs`

**Interfaces:**
- Consumes: `PurchaseForm`, `addToList`, `formatAmount`, `unitName`
- Produces: `buildShoppingList({ items, products, groups, units, conversions, listId })` → `{ sections: [{ name, items: ShoppingItem[] }], done: ShoppingItem[] }`
- `ShoppingItem = { id, title, note, amount, displayAmount, unit, productId, done }`, `amount` in Bestandseinheit
- `suggestProducts(products, text, limit = 6)`

- [ ] **Step 1: Tests schreiben**

```js
// item without product → title is its note, section name null, last section
// item whose product is unknown → title is the note or '#<id>', no exception
// groups sorted by name; done items only in `done`
// other list ids are left out
// qu_id 5, factor 1000 from stock unit → amount 0.5 has displayAmount 500
// no matching conversion → displayAmount equals amount, stock unit
// suggestProducts ignores inactive products and matches umlauts
```

- [ ] **Step 2:** Ausführen, erwartet: FAIL. Umsetzen, erwartet: PASS.
- [ ] **Step 3:** Ansicht bauen. Abhaken: `PUT /objects/shopping_list/{id}` mit `{ done: 1 }`, sofort anzeigen, bei Fehler zurücksetzen. Listenauswahl nur bei mehreren Listen. Gewählte Liste in `localStorage` merken, unbekannte ID fällt auf die erste Liste zurück.
- [ ] **Step 4:** Hinzufügen: Vorschlag antippen → `addToList` mit Menge 1. Freier Text → `POST /objects/shopping_list` mit `{ note, amount: 1, shopping_list_id }`. Leerer Text macht nichts.
- [ ] **Step 5:** Menü: `/stock/shoppinglist/add-missing-products` mit `{ list_id }` und `/stock/shoppinglist/clear` mit `{ list_id, done_only: true }`, letzteres mit Nachfrage.
- [ ] **Step 6:** Einlagern bei erledigten Produkten über `PurchaseForm`. Nach Erfolg `DELETE /objects/shopping_list/{id}`. Scheitert nur das Löschen, bleibt der Eintrag und die Meldung nennt beides. Rückgängig bucht aus und legt den Eintrag wieder an.
- [ ] **Step 7:** Am Dev-Server prüfen: Eintrag anlegen, abhaken, zurückholen, entfernen. Danach entspricht die Liste dem Ausgangszustand.
- [ ] **Step 8:** Commit `Add touch shopping list`

### Task 6: Abschlussprüfung

- [ ] **Step 1:** `node --test tests/touch/*.test.mjs`, erwartet: alles PASS.
- [ ] **Step 2:** Beide Bereiche bei 390, 820 und 1280 px, hell und dunkel, durchgehen und Bildschirmfotos sichern. Per Skript messen: keine sichtbare Tippfläche unter 48 × 48 px, kein Eingabefeld unter 16 px, kein Text unter 13 px, kein waagerechtes Scrollen, keine Konsolenfehler außer den erwarteten 404 für zu große Bilder.
- [ ] **Step 3:** Nur mit Tastatur: Produkt öffnen, verbrauchen, schließen. Fokus bleibt sichtbar.
- [ ] **Step 4:** Alte Seiten prüfen: `/stockoverview`, `/shoppinglist`, `/recipes` antworten mit `200`. `git diff --stat master` zeigt an bestehenden Dateien nur `routes.php` und `views/layout/default.blade.php`.
- [ ] **Step 5:** Hinweis für echte Installationen in die Commit-Nachricht: Nach dem Einspielen `data/viewcache` leeren, sonst kennt Grocy `/app` nicht.
