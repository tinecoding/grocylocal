# Mengen je Lagerort

- Vorratsliste und Produktfenster zeigen, wie viel an welchem Ort liegt und was davon offen ist. Mit dem Ortsfilter steht nur die Menge dort.
- Übergeordnete Produkte zählen die Orte ihrer Unterprodukte zusammen. Passt die Summe nicht zu der von Grocy (Umrechnung über mehrere Schritte oder fehlend), stehen nur die Orte da.
- Umlagern: Menge, dann ein Tipp auf das Ziel. Nur beim Produkt selbst, nicht über das übergeordnete.
- Verbrauchen fragt nach dem Ort, wenn es mehrere gibt. Vorgeschlagen wird, wo etwas offen ist.
- Öffnen fragt nach Herkunft und Ziel, wenn es mehrere Orte gibt oder für das Produkt ein Umzug beim Öffnen eingestellt ist. Buchungen: `open` am Ort, danach `transfer` der geöffneten Packung, falls Grocy sie nicht schon dorthin gelegt hat.

## Rückgängig in Grocy
Einträge aus einem Einkauf teilen sich die `stock_id`, auch an verschiedenen Orten. `StockService::UndoBooking` nahm davon irgendeinen und hinterließ negative Mengen, falsche Orte oder weiter geöffnete Packungen. Jetzt zählen auch Ort, geöffnet und Menge; gibt es keinen passenden Eintrag, wird nichts geändert. Tests: `php tests/stock/run.php`.
