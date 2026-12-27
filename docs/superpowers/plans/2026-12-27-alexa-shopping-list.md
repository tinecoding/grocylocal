# Alexa-Einkaufsliste – Plan

**Spec:** `docs/superpowers/specs/2026-12-27-alexa-shopping-list-design.md`

- [x] 1. `HomeAssistantClient`: `GetLists()`, `GetOpenItems($entityId)`, `RemoveItem($entityId, $item)`; verständliche Fehler für Adresse, Token, Liste. Tests mit nachgestellten Antworten.
- [x] 2. `HomeAssistantService`: `GetStatus`, `Connect`, `GetLists`, `SaveSettings`, `Disconnect`, `SetName`, `Sync`. Tests mit kleiner Datenbank: Zuordnung, Mehrzahl, mehrdeutig, doppelt, erledigt, gescheitertes Entfernen, neue Adresse ohne Token, Dateirechte.
- [x] 3. API, Routen und Skript; nur Admins, Zuordnen mit Einkaufslisten-Recht.
- [x] 4. „Mehr“: Einrichtung und Zustand.
- [x] 5. Einkaufen: „Zuordnen“ mit Rückgängig.
- [x] 6. Prüfung im Browser mit nachgestelltem Home Assistant, hell/dunkel, Handy/Tablet.
- [ ] 7. Durchsicht, Commit. Einspielen erst nach Zustimmung: `HOMEASSISTANT_PATH` in `config.php`, Ordner, Timer, Routen-Cache leeren.
