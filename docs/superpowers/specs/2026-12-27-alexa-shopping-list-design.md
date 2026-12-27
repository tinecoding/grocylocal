# Alexa-Einkaufsliste über Home Assistant

## Ziel
Was per Alexa auf die Einkaufsliste gesetzt wird, steht nach etwa einer Minute in Grocy und verschwindet bei Alexa. Grocy ist die einzige maßgebliche Liste.

Nicht dabei: Abgleich in beide Richtungen, Sensoren, Automatisierungen, Mengen aus dem gesprochenen Text.

## Wege
1. **Home Assistant (gewählt):** Alexa-Anbindung und Einkaufsliste sind dort schon vorhanden, Grocy braucht nur Adresse und Token.
2. Eigenes Programm mit Amazon-Anmeldung: hängt an einer inoffiziellen Schnittstelle.
3. Alexa-Skill: braucht eigene Sprachbefehle, die normale Einkaufsliste bliebe außen vor.

## Regeln beim Abholen
- Nur offene Einträge. Abgehakte bleiben unberührt.
- Reihenfolge: gemerkte Zuordnung, dann genau gleicher Name, dann Einzahl/Mehrzahl, wenn nur ein Produkt passt. Sonst freier Text. Groß-/Kleinschreibung und Umlautpunkte zählen nicht.
- Steht der Eintrag offen auf der Liste, ändert sich nichts. Ist er dort als erledigt markiert, wird er wieder offen (Menge 1).
- Erst eintragen, dann als übernommen merken, dann bei Alexa entfernen. Scheitert das Entfernen, wird beim nächsten Mal nur noch entfernt.
- Nach drei gescheiterten Löschversuchen endet der Lauf, der Rest folgt eine Minute später.

## Zuordnen
Freie Texte auf der Einkaufsliste haben einen Knopf „Zuordnen“. Die Wahl ersetzt den Text durch das Produkt und wird gemerkt. Rückgängig nimmt beides zurück. Unter „Mehr“ lassen sich gemerkte Zuordnungen löschen.

## Einrichtung („Mehr“, nur Admins)
Adresse und Token → verbinden → Alexa-Liste und Grocy-Liste wählen → einschalten. Dazu letzter Abruf, letzter Fehler, „Jetzt abholen“ und „Verbindung löschen“.

## Sicherheit
- Der Token bleibt auf dem Server; die API sagt nur, ob einer da ist. Eine neue Adresse verlangt einen neuen Token, damit er nie an einen fremden Rechner geht. Weiterleitungen werden nicht verfolgt.
- Token und Laufzustand liegen in `GROCY_HOMEASSISTANT_PATH` (Standard: `homeassistant` im Datenordner), Rechte 0700/0600. Außerhalb des Datenordners landet der Token nicht in der Sicherung.
- Einstellungen und Zuordnungen liegen in `homeassistant.json` im Datenordner und werden mitgesichert. Kein Umbau der Datenbank.

## Aufbau
- `services/HomeAssistantClient.php`: REST-Aufrufe an Home Assistant.
- `services/HomeAssistantService.php`: Einstellungen, Zuordnung, Abholen.
- `controllers/Api/HomeAssistantApiController.php`, Routen unter `/api/homeassistant`.
- `scripts/homeassistant-sync.php`: startet jede Minute per systemd-Timer und beendet sich.
- `public/touch/views/home-assistant.js`, `assign-sheet.js`; Zuordnen in `actions.js`.
- Tests: `tests/homeassistant/` (PHP, kleine Testdatenbank) und `tests/touch/`.
