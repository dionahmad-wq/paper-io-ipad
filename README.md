# Wimpelo

Erobere das Meer unter deiner Flagge: ein Gebietsspiel als Web-App, für iPad, Handy und Computer, im Hoch- und Querformat. Kein Framework, kein Build-Schritt: reines HTML, CSS und JavaScript (ES-Module).

> Der technische Projektname `paper-io-ipad` (Adresse, Speicherschlüssel) stammt aus der Anfangszeit. Er bleibt, damit Links und Spielstände weiter funktionieren.

## Starten

ES-Module brauchen einen kleinen Webserver; ein Doppelklick auf `index.html` genügt nicht.

```bash
python3 -m http.server 8080
```

Danach am Rechner <http://localhost:8080> öffnen.

## Auf dem iPad spielen (Safari im WLAN)

1. Rechner und iPad mit demselben WLAN verbinden und den Server wie oben starten.
2. IP-Adresse des Rechners ermitteln:
   - macOS: `ipconfig getifaddr en0`
   - Windows: `ipconfig` (Eintrag „IPv4-Adresse“)
   - Linux: `hostname -I`
3. Auf dem iPad in Safari `http://<IP-Adresse>:8080` öffnen, z. B. `http://192.168.178.20:8080`.
4. Lädt die Seite nicht, blockiert meist die Firewall des Rechners den Port 8080.

### Zum Home-Bildschirm hinzufügen

1. In Safari auf **Teilen** tippen (Quadrat mit Pfeil nach oben).
2. **Zum Home-Bildschirm** wählen und bestätigen.
3. Das Spiel über das neue Symbol starten: Es läuft dann im Vollbild ohne Safari-Leisten.

Über `http://` im WLAN muss der Rechner beim Spielen laufen. Offline funktioniert die App nur, wenn sie über **HTTPS** ausgeliefert wird (z. B. GitHub Pages), weil Safari Service Worker nur dort zulässt.

## Spielregeln

- Außerhalb deines Gebiets ziehst du eine Spur. Kehrst du zurück, gehört dir alles, was sie umschließt.
- Berührt ein Gegner deine offene Spur, bist du raus. Über deine eigene Spur darfst du fahren.
- Wer die Spur eines Gegners kreuzt, eliminiert ihn.
- **Wer jemanden eliminiert, bekommt dessen ganzes Gebiet und die Linie, die er gelaufen ist.** Sie verbindet beide Gebiete; eine eigene offene Spur wird dabei mit geschlossen. Das gilt auch für Bots. Scheiden beide gleichzeitig aus, wird die Fläche frei.
- Allein kannst du dich nach dem Ausscheiden einmal pro Runde wiederbeleben. Nach kurzer Werbung bekommst du dein Gebiet zurück; Kills und Zeit laufen weiter.
- Neue Spieler und Bots starten nur auf freier Fläche, nie im Gebiet eines Menschen. Ist nichts frei, warten sie. Nur wenn ein Bot die Arena beherrscht, dürfen sie in dessen Gebiet starten.
- Auf eigenem Gebiet bist du sicher.
- **Der Rand ist nicht tödlich.** Du gleitest an ihm entlang, und er zählt beim Erobern als Mauer: Taschen zwischen deiner Spur und dem Rand gehören dir.
- Verlierst du dein gesamtes Gebiet, scheidest du aus.

## Online mit Freunden

1. In der Lobby auf **Online mit Freunden → Raum erstellen** tippen. Dort lässt sich einstellen, ob Bots mitspielen und wie viele (1 bis 9).
2. Code oder Link verschicken, dann **Arena starten**. Nachzügler können jederzeit einsteigen.

- Bis zu 8 Personen, Bots füllen auf 10 Plätze auf. Schwierigkeit und Bot-Zahl bestimmt der Host.
- Gespielt wird endlos. Wer ausscheidet, steigt mit „Nochmal spielen“ im selben Raum wieder ein.
- Das Gerät des Hosts rechnet das Spiel. Schließt er es, endet der Raum; wechselt er die App, hält es für alle an.
- Die Verbindung läuft per WebRTC direkt zwischen den Geräten. Zum Verbinden dient der kostenlose öffentliche Dienst von [PeerJS](https://peerjs.com) (ohne Verfügbarkeitsgarantie). Mitspieler können gegenseitig ihre IP-Adresse sehen.
- Manche Schul-, Firmen- und Mobilfunknetze blockieren solche Verbindungen. Dann hilft dasselbe WLAN oder ein Hotspot.

## Münzen und Shop

- Eine Runde bringt 1 Münze je Prozent Fläche, 5 je Kill, 10 für die Krone, 50 für einen Sieg im Zeit-Modus und 200 für 100 %. „Ruhig“ zählt nur die Fläche.
- Dazu kommen 100 Münzen zum Start und täglich 50 als Geschenk.
- Im Shop gibt es Muster, Hüte, Spuren und Kill-Effekte. Sie ändern nur das Aussehen und sind auch online für alle sichtbar.
- Echtes Geld spielt keine Rolle. Münzen und Käufe liegen nur auf dem Gerät.

## Konto

- **Konto anlegen** in der Lobby erstellt einen Passkey: anmelden per Face ID, Touch ID oder Gerätecode, ohne E-Mail und Passwort.
- Der Spielstand liegt im Passkey selbst (WebAuthn `largeBlob`), auf Apple-Geräten also im iCloud-Schlüsselbund. Einen Server gibt es nicht.
- Sichern und Laden brauchen jeweils eine Bestätigung und geschehen deshalb nur auf Knopfdruck.
- Voraussetzung sind iPadOS 17 oder neuer und HTTPS. Der Passkey gilt nur für die Adresse, unter der er angelegt wurde.

## Modi

| Modus | Ablauf |
| --- | --- |
| Klassisch | Ein Leben, kein Zeitlimit. Mit 100 % ist die Arena gewonnen (ab 98 % fällt der letzte Rest von selbst zu). |
| Zeit | 3 Minuten, die größte Fläche gewinnt. Ausscheiden beendet die Runde. |
| Ruhig | Langsamer, Gegner jagen dich nicht, Fehler bringen dich nur zurück zur Basis. Zählt nicht für Rekorde, nur für die Spielzeit. |

Eine Krone wird gezählt, wenn du in einer Runde mindestens 5 Sekunden geführt hast.

## Steuerung

| Eingabe | Wirkung |
| --- | --- |
| Joystick (Standard) | Finger irgendwo auflegen und ziehen |
| Wischen | Kurz in eine Richtung wischen, sie bleibt bestehen |
| Zeigen | Der Spieler fährt auf den Finger zu |
| Pfeiltasten / WASD | Lenken am Desktop |
| P / Esc | Pause |

Steuerungsart und Lenkempfindlichkeit lassen sich in der Lobby (Regler-Symbol) und in der Pause umstellen.

## Aufbau

| Datei | Aufgabe |
| --- | --- |
| `src/engine.js` | Simulation: Raster, Spuren, Flood-Fill, Rand, Kollisionen (ohne DOM) |
| `src/ai.js` | KI-Gegner und Schwierigkeitsgrade |
| `src/renderer.js` | Canvas, Kamera, Muster, Effekte, Mini-Karte |
| `src/flags.js` | Flaggen-Registry mit eingebetteten SVGs (generiert) |
| `src/ui.js` | Onboarding, Lobby, Dialoge, HUD |
| `src/input.js` | Touch- und Tastatursteuerung |
| `src/account.js` | Konto per Passkey |
| `src/admin.js` | Admin-Bereich: öffentliche Schlüssel und Prüfung der Passkey-Unterschrift |
| `tools/icon.svg` | Vorlage für das App-Symbol |
| `src/ads.js` | Eigenwerbung für den Shop vor dem Wiederbeleben. Fremde Werbung gibt es nirgends |
| `src/platform.js` | Alles, was von der Plattform abhängt (Speicher, Einladungen); wird für CrazyGames ausgetauscht |
| `tools/crazygames/` | Englische Texte und Plattformanbindung für CrazyGames |
| `src/shop.js` | Katalog, Münzen, Tagesgeschenk |
| `src/net.js` | Online-Räume: Host rechnet, Gäste empfangen |
| `src/audio.js`, `src/storage.js` | Web-Audio-Klänge, `localStorage` |
| `src/main.js` | Zustände und Hauptschleife |
| `sw.js` | Offline-Cache (nur HTTPS/localhost) |

### Tests

```bash
npm test
```

`tests/smoke.mjs` prüft zusätzlich die Oberfläche im Browser, `tests/online.mjs` einen Raum mit drei Geräten. Beide brauchen Playwright.

### Flaggen ergänzen

Einträge in `tools/build-flags.mjs` ergänzen, dann:

```bash
npm i --no-save flag-icons circle-flags svgo
```

```bash
node tools/build-flags.mjs
```

Lizenzen der Flaggengrafiken: siehe [THIRD_PARTY.md](THIRD_PARTY.md).

## Zu GitHub hochladen

```bash
git remote add origin https://github.com/<name>/paper-io-ipad.git
```

```bash
git push -u origin main
```

## Host-Rechte und Admin-Bereich

- **Raum verwalten** (nur Host, im Wartezimmer und im Pause-Menü): Gäste rauswerfen, Raum sperren, Runde für alle neu starten. Rauswerfen sperrt eine zufällige Gerätekennung, die Gäste beim Beitritt an den Host schicken.
- **Admin-Bereich**: in den Einstellungen fünfmal auf die Versionsnummer tippen. Beim ersten Mal „Admin-Schlüssel anlegen“ und den angezeigten Code in `KEYS` in `src/admin.js` eintragen. Der Code enthält nur den öffentlichen Schlüssel.
- Ohne Server wirkt der Admin-Bereich nur auf dem eigenen Gerät. In der CrazyGames-Fassung fehlt er.

## CrazyGames-Fassung

```bash
node tools/build-crazygames.mjs                 # baut dist/wimpelo-crazygames.zip (englisch, mit SDK, ohne Werbung)
node tests/crazygames.mjs                       # prüft sie mit nachgebautem SDK in allen vorgegebenen Größen
node tools/crazygames-artwork.cjs covers        # Titelbilder, danach: landscape und portrait für die Videos (braucht ffmpeg)
```

Neue deutsche Texte brauchen einen Eintrag in `tools/crazygames/en.mjs`, sonst bricht der Bau mit einem Hinweis ab.
Die Fassung fragt bewusst keine Werbung an: Spiele können dort nicht auswählen, welche Anzeigen laufen.
