# Mehrere Produkte bearbeiten, gemeinsame Maske beim Scan

## Scan
Ein unbekannter Barcode öffnet `ProductForm` mit dem Namen aus Open Food Facts. Barcode und Bild werden mitgespeichert, „Speichern und einkaufen“ führt zum Einkauf. Gibt es den Namen schon, wird statt des Speicherns das Verknüpfen angeboten. Ein zweiter Versuch nach einem Fehler legt das Produkt nicht doppelt an.

## Mehrere bearbeiten
- Auswahlmodus in der Produktliste; die Auswahl bleibt beim Ändern der Suche bestehen. „Alle sichtbaren auswählen“ wirkt nur auf die gefilterte Liste.
- Zusätzlicher Filter „Ohne Gruppe“, wird wie die anderen gemerkt.
- Gruppe und/oder Lagerort setzen, leer heißt „Nicht ändern“. Der Lagerort gilt nur für neue Einkäufe.
- Produkte werden einzeln und nacheinander gespeichert, solche ohne Unterschied übersprungen. Fehlgeschlagene werden genannt, der Rest bleibt. Rückgängig setzt alle gespeicherten zurück und zeigt den Fortschritt.
