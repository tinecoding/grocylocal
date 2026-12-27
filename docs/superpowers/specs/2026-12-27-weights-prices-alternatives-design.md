# Gewicht, Preis und Laden beim Einkauf, Tausch-Zutaten

Ein Produkt je Lebensmittel, nicht je Laden. Grocy erlaubt nur eine Ebene von Unterprodukten, und die soll nicht für Läden verbraucht werden.

## Einkauf
- Barcodes mit `28` am Anfang: 4 Stellen Artikel, Prüfziffer des Gewichts, 5 Stellen Gramm, Prüfziffer. Jede Packung hat einen anderen Code, gleich bleiben nur die ersten 6 Stellen. Ein Code gilt nur als Gewichtscode, wenn beide Prüfziffern stimmen.
- Ist der genaue Code unbekannt, wird das Produkt über diese 6 Stellen gefunden. Das Gewicht wird übernommen, wenn das Produkt in Gramm oder Kilogramm geführt wird.
- Gefragt wird nach dem Gesamtpreis. Gespeichert wird wie in Grocy der Preis je Lagereinheit, angezeigt je kg oder Liter. Einheiten werden am Namen erkannt, weil Grocy keine festen kennt.
- Der Laden wird vorgeschlagen: zuletzt mit diesem Barcode, sonst zuletzt beim Produkt, sonst der Standard des Produkts.
- Ein unbekannter Barcode lässt sich einem vorhandenen Produkt zuordnen.

## Tausch-Zutaten
- Neue Tabelle `recipes_pos_alternatives` (`migrations/7002.sql`): Zutat, Produkt und Menge je Menge des Originals. Tabellen von Grocy ändern sich nicht.
- `model/alternatives.js` setzt vor allem anderen das benutzte Produkt in die Zutat ein. Status, Einkaufsliste und Abbuchen arbeiten damit unverändert weiter.
- Ohne Wahl gilt das Original. Fehlt es und ist ein Ersatz ausreichend da, wird der Ersatz genommen. Eine Wahl gilt bis zum Abbuchen oder bis der Browser geschlossen wird.
- Die alte Oberfläche und der Essensplan kennen nur das Original.
