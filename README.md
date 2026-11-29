# Cashflow

Immobilienrechner als App fürs iPhone. Kaufpreis, Miete, Nebenkosten, Finanzierung und Steuer ergeben Cashflow und Rendite. Alles bleibt im Browser, es gibt kein Konto.

Die Seite liegt unter [https://janik2107.github.io/cashflow/](https://janik2107.github.io/cashflow/). Pfade sind relativ, damit sie im Unterordner `/cashflow/` funktioniert. Zum Home-Bildschirm: in Safari Teilen, dann „Zum Home-Bildschirm“. Danach läuft sie auch offline.

Version `cf-v5` steht klein oben rechts. Bei jeder Änderung `const VERSION` in `app.js` und `sw.js` gemeinsam hochzählen, sonst behält das Gerät den alten Stand im Cache.

## Bedienung

Oben umschalten zwischen **Einfach** (eine Frage pro Schritt, der Rest bleibt auf den Standardwerten) und **Erweitert** (alle Felder). Beide schreiben in dasselbe Objekt. Unten stehen immer Cashflow brutto, Cashflow netto und die Nettomietrendite.

Unter **Objekte** liegen mehrere Rechnungen auf dem Gerät: neu, umbenennen, duplizieren, löschen mit Nachfrage. Jede Eingabe wird sofort gespeichert. Das Speicherformat hat eine Schema-Version. Spätere Versionen dürfen alte Daten nur ergänzen, nicht löschen oder zurücksetzen.

## So wird gerechnet

- **Kaufnebenkosten** = Grunderwerbsteuer (Satz des Bundeslands, auf volle Euro abgerundet, überschreibbar) + Notar + Grundbuch + Makler. Standard: Nordrhein-Westfalen 6,5 %, Notar 1,5 %, Grundbuch 0,5 %, Makler 0 %. Ein üblicher Makler inkl. MwSt. liegt bei 3,57 %; der Standard ist 0, weil der Kontrollfall keinen Makler hat.
- **Darlehen** = Kaufpreis + Garage + Nebenkosten − Eigenkapital. Standard: Eigenkapital = Nebenkosten, das Darlehen entspricht dem Kaufpreis. Küche und Renovierung zählen nicht ins Darlehen, sie gelten als bar bezahlt.
- **Kreditrate** = Darlehen × (Sollzins + anfängliche Tilgung) ÷ 12. Der Zins eines Monats ist Restschuld × Sollzins ÷ 12.
- **AfA-Basis** = Gebäudeanteil von (Kaufpreis + Garage + Nebenkosten). Grundstücksanteil je Art: ETW 8 %, MFH 18 %, EFH 28 %, DHH 20 %, RHH 15 %. Satz nach Baujahr: vor 1925 → 2,5 %, 1925–2022 → 2 %, ab 2023 → 3 %. Diesen Satz kannst du überschreiben, zum Beispiel 4 % nach Gutachten. Eine spätere Änderung des Baujahrs lässt den eigenen Satz stehen, bis du „Satz aus dem Baujahr“ wieder einschaltest. Optional 5 % degressiv im ersten Jahr, nur bei Baujahr 2023–2029; das ersetzt den linearen Satz nur für dieses Jahr, der lineare Satz bleibt gespeichert. Küche extra, linear über 10 Jahre.
- **Steuerlicher Gewinn** = Miete − Zinsen − AfA − abzugsfähige Kosten. **Steuerlicher Gewinn nach Steuern** = dieser Gewinn minus Steuer (bei Verlust plus Erstattung). Mehr AfA senkt ihn und damit die Steuer. Die Tilgung steckt hier nicht drin.
- **Cashflow nach Steuern (netto)** = Miete − nicht umlagefähige Kosten − Kreditrate − Steuer − Rücklagen. Weil die Steuer sinkt, steigt dieser Cashflow, wenn du mehr abschreibst.
- **Tilgungsfreie Monate:** In der Zeit nur Zins (Restschuld × Zinssatz ÷ 12), keine Tilgung. Danach die normale Rate. Bei 0 Monaten bleibt die Rechnung wie bisher.
- **Renovierung:** Standard ist Erhaltungsaufwand im ersten Jahr (sofort abziehbar, und als Ausgabe in der Jahresbetrachtung). Über 15 % des Gebäudeanteils weist die App darauf hin, dass das Finanzamt den Betrag in den ersten drei Jahren oft als anschaffungsnahe Herstellungskosten zur AfA schlägt. Dafür gibt es den Schalter „Zur AfA“.
- **Bruttomietrendite** = Jahresmiete ÷ Gesamtkosten.
- **Nettomietrendite** = (Jahresmiete − nicht umlagefähige Kosten − Instandhaltung − Mietausfall) ÷ Gesamtkosten. Zins und Tilgung sind nicht enthalten.
- **Cashflow brutto** = Miete − nicht umlagefähige Kosten − Kreditrate.
- **Cashflow netto** = Cashflow brutto − Steuer des ersten Jahres − Rücklagen. Der Monat ist ein Zwölftel des ersten Jahres.
- **Steuerlicher Gewinn** = Miete − Zinsen − AfA − abzugsfähige Kosten. Rücklagen und Tilgung sind keine Werbungskosten. Steuer = Gewinn × Grenzsteuersatz. Ein Verlust wird zur Steuerersparnis.
- **Kaufpreisfaktor** = Kaufpreis ÷ Jahreskaltmiete der Wohnung.
- **Eigenkapitalrendite** = (Cashflow netto + Tilgung) im ersten Jahr ÷ eingesetztes Geld.
- **Szenarien:** Miete +5/+10/+15/+20 % und Kaufpreis −5/−10/−15/−20 %. Beim Preisnachlass bleibt „Eigenkapital = Nebenkosten“ erhalten, das Darlehen folgt dem neuen Kaufpreis.

Instandhaltung standardmäßig in € pro m² und Jahr: ETW 6, MFH 9, EFH 8, DHH 8, RHH 8. Mietausfall 8,33 % der Miete, also ungefähr eine Monatsmiete im Jahr. Grenzsteuersatz 42 %, Sollzins 4 %, Tilgung 2 %, Zinsbindung 10 Jahre, Wohnfläche 120 m², Baujahr 1990.

## Kontrollfall

Standardwerte, geprüft mit `node tests/calc.test.js`:

| Größe | Wert |
| --- | --- |
| Kaufpreis | 200.000 € |
| Kaltmiete | 1.300 € / Monat |
| Kreditrate | 1.000 € / Monat |
| Cashflow brutto | 300 € / Monat, 3.600 € / Jahr |
| Instandhaltung | 60 € / Monat |
| Mietausfall | 108,29 € / Monat (8,33 % von 1.300 €) |
| Nettomietrendite | 6,26 % |
| Gesamtkosten | 217.000 € |
| Cashflow netto | 2,86 € / Monat, 34,35 € / Jahr |
| Restschuld nach 10 Jahren | 150.916,73 € |

Die Nettomietrendite ist (15.600 − 720 − 1.299,48) ÷ 217.000 = 6,258… %, angezeigt 6,26 %. Die 217.000 € sind Kaufpreis plus 6,5 % Steuer, 1,5 % Notar und 0,5 % Grundbuch.

Ein Teil der gerundeten Vergleichszahlen aus der Vorlage trifft sich, ein Teil nicht, weil dort Monat und Jahr unterschiedlich gerundet werden:

- Mietausfall wird dort auf **108 €** gerundet. Exakt sind es **108,29 €**. Im Jahr **1.299,48 €**, gerundet 1.299 €.
- Cashflow brutto **300 €** trifft sich exakt.
- Cashflow netto im Jahr ist **34,35 €**, gerundet **34 €**, wie die Jahreszahl der Vorlage. Im Monat zeigt die Vorlage **5 €**. Das ist kein Zwölftel von 34 €. Dort wird die Steuer im Monat aus dem Zins von Monat 1 (666,67 €, angezeigt 667 €) und gerundeten Posten gebildet, im Jahr aber aus den echten Jahreszinsen (7.925,85 €, gerundet 7.926 €). Beides zugleich geht nicht auf. Hier gilt überall das erste Jahr, deshalb ist 2,86 € × 12 = 34,35 €.
- Restschuld **150.916,73 €**, auf den Euro gerundet **150.917 €**.
- Zinsen im Jahr **7.925,85 €** (gerundet 7.926 €), Tilgung **4.074,15 €** (gerundet 4.074 €), AfA **3.992,80 €** (gerundet 3.993 €), Steuer **1.546,17 €** (gerundet 1.546 €).
- Eigenkapitalrendite hier **24,17 %** = (34,35 + 4.074,15) ÷ 17.000. Eine Rechnung aus den gerundeten Monatswerten (5 + 333) × 12 ÷ 17.000 ergibt etwa 23,9 %, trifft aber weder den Jahres-Cashflow noch die Jahrestilgung.

Weitere Prüfungen im Test: AfA-Grenzen 1924 / 1925 / 2022 / 2023, degressive AfA nur ab 2023, alle 16 Grunderwerbsteuersätze (Stand Herbst 2026, Bremen 5,5 % seit Juli 2025, Thüringen 5,0 % seit 2024), Küche ohne Grunderwerbsteuer, Preis- und Mietszenarien, additive Migration ohne Löschen alter Felder.

## Lokal

Im Ordner der Dateien:

```bash
node tests/calc.test.js
python3 -m http.server 8080
```

Für den Unterpfad wie auf GitHub Pages den Ordner als `cashflow` unter einen anderen Webroot legen und `http://localhost:8080/cashflow/` öffnen. Service Worker und Manifest nutzen relative Pfade, der Cache heißt `cf-v5`.
