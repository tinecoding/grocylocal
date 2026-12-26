# Neue Touch-Oberfläche für Grocy: Entwurf

Stand: 26.12.2026. Die Richtung ist freigegeben. Punkte mit **(Vorschlag)** hat Claude ergänzt, sie sind noch zu bestätigen.

## Worum es geht

Das heutige Grocy ist für Maus und großen Bildschirm gebaut: breite Tabellen, viele kleine Knöpfe, Erklärungen nur beim Überfahren mit der Maus. Neben der alten Oberfläche entsteht eine neue, die sich auf Handy und Tablet mit dem Finger bedienen lässt und ruhiger aussieht.

**Annahme:** Im Alltag zählen vor allem schnelle Handgriffe in Küche und Laden, nicht die Verwaltung.

## Ziele

- Alle Alltagsaktionen sind mit dem Daumen erreichbar.
- Jede Ansicht zeigt nur, was man gerade braucht. Seltenes liegt eine Ebene tiefer.
- Dieselbe Oberfläche passt sich an Handy, Tablet und Desktop an.
- Die alte Oberfläche bleibt vollständig nutzbar.
- Updates vom offiziellen Grocy lassen sich weiter leicht übernehmen.

## Nicht-Ziele

- Datenbank, Geschäftslogik oder Schnittstelle von Grocy ändern
- Stammdaten und Einstellungen neu bauen
- Offline-Betrieb
- Barcodes per Kamera, denn das braucht HTTPS und wird eine eigene Etappe

## Das wäre misslungen

- Die alten Tabellen sind nur größer geworden.
- Eine Aktion geht nur per Maus oder versteckter Wischgeste.
- Eine Buchung scheitert, und man merkt es nicht.

## Wege, die zur Wahl standen

| Weg | Dafür | Dagegen |
|---|---|---|
| Alte Seiten umstylen | schnell sichtbar | Tabellen und Menüs bleiben, Konflikte bei jedem Update |
| **Neue Oberfläche im selben Projekt, über die vorhandene Schnittstelle (gewählt)** | freie Gestaltung, gleiche Anmeldung, kaum Eingriffe in alten Code | Ansichten entstehen neu, zeitweise zwei Oberflächen |
| Eigenständige App | völlig unabhängig | eigene Anmeldung und Auslieferung, mehr Pflege |

## Etappen

1. **Vorrat und Einkaufen**, dazu „Mehr“ mit Links in die alte Oberfläche
2. **Heute:** was abläuft, was fehlt, anstehende Aufgaben und Hausarbeiten
3. **Rezepte:** große Bilder, „jetzt kochbar“, Kochansicht fürs Tablet
4. **Barcodes per Kamera** samt HTTPS

Jede Etappe bekommt einen eigenen Plan. Ein Bereich erscheint erst in der Navigation, wenn er fertig ist. Bis Etappe 2 startet die Oberfläche mit „Vorrat“.

## Etappe 1 im Detail

### Grundgerüst

- Adresse: `/app`. Die alte Startseite bleibt vorerst Standard, ihr Menü bekommt einen Link „Neue Oberfläche“.
- Unter 700 px: Navigation unten, Details als Blatt von unten.
- Ab 700 px: Navigation links, Karten mehrspaltig.
- Ab 1100 px: Details stehen fest rechts neben der Liste.

### Vorrat

```
┌──────────────────────────┐
│ Vorrat               🔍  │
│ (Alle)(Läuft ab)(Fehlt)  │
│ (Alle Orte ▾)            │
│ ┌──────────────────────┐ │
│ │ ▣ Joghurt    3 Becher│ │
│ │   Kühlschrank        │ │
│ │   läuft in 2 Tagen ab│ │
│ └──────────────────────┘ │
├──────────────────────────┤
│  Vorrat  Einkaufen  Mehr │
└──────────────────────────┘
```

- Gezeigt werden aktive Produkte mit Bestand sowie fehlende. Ausgeblendete Produkte bleiben ausgeblendet.
- Sortierung: Haltbarkeit zuerst, dann Name.
- Antippen öffnet das Detail: Menge mit − und +, darunter **Verbrauchen**, **Öffnen**, **Einkauf einlagern** und **Auf die Einkaufsliste**.
- „Mehr“ im Detail führt zu Umlagern, Inventur, Verlauf und Bearbeiten in der alten Oberfläche.
- Nach dem Verbrauchen, Öffnen oder Einlagern erscheint 8 Sekunden lang „Rückgängig“.
- Produkte mit Behältergewicht führen für Buchungen zur alten Ansicht, weil dort brutto gewogen wird.

### Einkaufen

```
┌──────────────────────────┐
│ Einkaufszettel ▾      ⋮  │
│ [ Was fehlt?         + ] │
│ OBST & GEMÜSE            │
│ ○ Tomaten          500 g │
│ KÜHLREGAL                │
│ ○ Milch       2 Packungen│
│ ▸ Erledigt (3)           │
└──────────────────────────┘
```

- Die ganze Zeile hakt ab. Erledigtes wandert in einen eingeklappten Bereich unten.
- Das Eingabefeld schlägt Produkte vor und nimmt auch freien Text.
- Erledigte Produkte lassen sich direkt einlagern. Danach verschwindet der Eintrag.
- Im Menü: „Fehlendes ergänzen“ und „Erledigte entfernen“. Beim Entfernen wird nachgefragt, weil es sich nicht rückgängig machen lässt.

### Aussehen **(Vorschlag)**

- Ruhige, helle Flächen, ein Grün als einzige Akzentfarbe. Orange heißt „läuft bald ab“, Rot heißt „abgelaufen“.
- Ein Status steht immer auch als Text da, nie nur als Farbe.
- Systemschrift, mindestens 16 px im Fließtext und in Eingabefeldern, mindestens 13 px bei Nebentexten.
- Tippflächen mindestens 48 × 48 px.
- Hell oder dunkel nach Geräteeinstellung.

### Verhalten bei Fehlern

- Jede fehlgeschlagene Aktion meldet sich sichtbar mit der Begründung von Grocy.
- Abhaken wirkt sofort und springt zurück, wenn das Speichern scheitert.
- Während einer Buchung sind die Knöpfe gesperrt, damit nichts doppelt gebucht wird.
- Ist die Anmeldung abgelaufen, geht es zur Anmeldeseite.
- Lässt sich ein Bild nicht laden, steht dort der Anfangsbuchstabe. Das kommt vor: Grocy verweigert Fotos über 15 Megapixel.

## Etappe 2 im Detail: Heute

- „Heute“ ist die Startseite der neuen Oberfläche.
- **Bald aufbrauchen:** die fünf dringendsten Produkte, Antippen öffnet das Produktblatt. „Alle ansehen“ führt zum gefilterten Vorrat.
- **Zu erledigen:** Aufgaben und Hausarbeiten gemeinsam nach Termin, Überfälliges zuerst, Aufgaben ohne Termin am Ende. Antippen erledigt, mit „Rückgängig“.
- **Fehlt im Vorrat:** was unter dem Mindestbestand liegt, getrennt nach „noch nicht auf der Liste“ und „steht schon drauf“.
- Leere Bereiche erscheinen nicht. Wie weit vorausgeschaut wird, folgt den Einstellungen in Grocy.
- Nach dem Rückgängig einer Hausarbeit wird ihr alter Termin bei Bedarf über `rescheduled_date` wiederhergestellt, weil Grocy zurückgenommene Buchungen bei wöchentlichen Hausarbeiten weiter mitrechnet.

## Scannen im Detail

- Knopf auf „Heute“, eigene Ansicht `#/today/scan`. Die Kamera braucht HTTPS, eintippen geht immer.
- **Mit Bestand:** Menge, Haltbarkeit, letzter Einkauf, letzter Preis. **Ohne Bestand:** Einkaufsformular direkt offen.
- Eingekauft wird in der Einheit des Barcodes, sonst in der Einkaufseinheit, umgerechnet in die Bestandseinheit.
- **Unbekannt:** Suche über Grocys Open-Food-Facts-Anbindung, danach kurzes Produktformular. Angelegt wird erst beim Speichern.
- Erkennung mit zxing-wasm, lokal ausgeliefert.

## Etappe 3 im Detail: Rezepte

- **Liste:** „Jetzt kochbar“, „Es fehlt wenig“ (1–2 Produkte), „Es fehlt mehr“. Suche nach Rezept oder Zutat. Karten funktionieren auch ohne Bild.
- **Rezeptseite:** Portionen ändern (wird in Grocy gespeichert), Zutaten, Zubereitung, Link zum Original, Foto aufnehmen, Fehlendes auf die Einkaufsliste.
- **Kochansicht:** ohne Navigation, Bildschirm bleibt an, Zutaten und Schritte zum Abhaken. Die Haken überstehen ein Neuladen.
- **Beschreibungen** werden in Überschriften, Schritte und Quelle zerlegt. Ihr HTML gelangt nie in die Seite.
- **Abbuchen:** jedes Produkt einzeln, weil Grocy ein Rezept ablehnt, sobald eine Zutat nur als Unterprodukt vorrätig ist. Schlägt eine Buchung fehl, werden die vorigen zurückgenommen.
- **Rückgängig:** Hergestellte Produkte kann Grocy nicht zurücknehmen, deshalb wird genau dieser Bestand wieder ausgebucht.
- Rezepte anlegen und bearbeiten bleibt in der klassischen Ansicht.

## Technische Festlegungen **(Vorschlag)**

- Preact mit htm als eine mitgelieferte Datei, kein Build-Schritt. Nach dem Speichern reicht Neuladen, und `package.json` bleibt unverändert.
- Alles Neue liegt in eigenen Dateien. Am alten Code ändern sich nur `routes.php` und eine Stelle im Seitenmenü.
- Texte auf Deutsch und Englisch in einer eigenen Datei. Andere Sprachen sehen Englisch.

## Prüfung

- Automatische Tests für Datenaufbereitung und Schnittstellenaufrufe
- Durchlauf im Browser bei 390, 820 und 1280 px Breite, hell und dunkel
