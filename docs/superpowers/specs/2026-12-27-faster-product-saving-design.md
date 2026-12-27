# Produkte schneller speichern

Der Trigger `products_UPD` löste bei jedem Speichern alle Umrechnungen des Produkts neu auf (mehrere Sekunden auf dem Pi), auch wenn sich nur die Gruppe änderte. `migrations/7001.sql` beschränkt ihn auf geänderte Einheiten und fehlende nötige Umrechnungen und berechnet den Zwischenspeicher einmal neu.

## Neue Grocy-Versionen
- Die Nummer 7001 liegt weit über denen von Grocy. Mit der nächsten freien Nummer würde Grocy seine eigene Migration überspringen.
- Der Trigger behält seinen Namen. Legt eine neue Version ihn neu an, gilt deren Fassung und das Speichern ist wieder langsam. Dann eine neue Migration (7002) mit der Bedingung zur neuen Fassung anlegen.
- Kontrolle: `php tests/stock/run.php`.
