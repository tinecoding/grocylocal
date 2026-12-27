# Einfaches Produktformular

## Ziel
Die häufig genutzten Felder eines Produkts groß und direkt im Produktfenster bearbeiten; neue Produkte damit anlegen. Seltenes bleibt unter „Alle Felder“ im klassischen Formular.

Nicht dabei: Barcodes, Bild, Kalorien, Gefrier-Tage, Mehrere bearbeiten.

## Felder
Name, Gruppe, Lagerort, Haltbarkeit (kein Vorschlag / Tage / unbegrenzt), Tage nach dem Öffnen, Mindestbestand, gekauft in, verbraucht in, Umrechnungen. „Gelagert in“ ist nur bei neuen Produkten wählbar, weil eine Änderung den Bestand umrechnet.

## Regeln
- Gesendet wird nur, was sich geändert hat: neue und geänderte Umrechnungen, dann das Produkt, dann Löschungen. Scheitert ein Schritt, werden die vorigen zurückgenommen. Rückgängig nutzt denselben Weg.
- Grocy legt beim Speichern still „1 = 1“ an, wenn zwischen gelagerter und gekaufter, verbrauchter oder Preis-Einheit eine Umrechnung fehlt. Das Formular verlangt sie deshalb vor dem Speichern und weist auf vorhandene „1 = 1“ hin.
- Jede Umrechnung erscheint einmal und so, dass die Zahl mindestens 1 ist. Die Gegenrichtung pflegt Grocy.
- Mindestbestand entfällt, wenn das übergeordnete Produkt ihn für alle festlegt.
- Offene Änderungen: Schließen, Abbrechen und Zurück fragen nach.
- Neu: eine Einheit für alles, Voreinstellungen aus Grocy; danach öffnet sich das Produkt.

## Aufbau
`model/product-form.js` (Werte, Prüfung, Unterschiede), `saveProduct` in `actions.js`, `views/product-form.js`, eingebunden in `views/products.js`. Keine Änderung an Datenbank oder API.
