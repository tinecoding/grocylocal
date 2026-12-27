# Bereich „Produkte“

## Ziel
Unterprodukte beim übergeordneten Produkt zuweisen (mehrere auf einmal) und nach dem Bearbeiten an dieselbe Stelle der Liste zurückkommen.

Nicht dabei: eigenes Formular für alle Produktfelder, Löschen, Kopieren, Zusammenführen (bleiben klassisch).

## Wege
1. **Eigener Bereich in der neuen Oberfläche (gewählt).**
2. Klassische Liste um gemerkte Suche ergänzen: kleiner, das Zuweisen bliebe umständlich.

## Verhalten
- `#/products`: Suche (Name, übergeordnetes Produkt, Gruppe), Filter Alle / Übergeordnete / Ohne Zuordnung. Suche, Filter und Position bleiben für die Sitzung erhalten.
- `#/products/ID` öffnet das Produkt als Fenster über der Liste.
- Übergeordnet: Unterprodukte herausnehmen (mit Rückgängig in der Zeile), mehrere hinzufügen. Ohne Unterprodukte: übergeordnetes Produkt wählen, ändern, entfernen.
- Nur eine Ebene: Produkte mit Unterprodukten werden nicht als Unterprodukt angeboten, Unterprodukte nicht als übergeordnetes Produkt.
- Fehlt die Umrechnung zwischen den Lagereinheiten, kommt vor dem Speichern ein Hinweis.
- Scheitert ein Teil, wird der Rest zurückgenommen. Rückgängig stellt auch den Mindestbestand wieder her, den Grocy beim Zuweisen löschen kann.
- „Alles bearbeiten“ und „Neues Produkt“ öffnen das klassische Formular mit `returnto=/app#/products`.

## Aufbau
`model/products.js` (Regeln), `assignParents` in `actions.js`, `views/products.js`, Route in `main.js`, Eintrag in `more.js`. Keine Änderung an Datenbank oder API.
