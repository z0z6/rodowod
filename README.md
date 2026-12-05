# Rodowód

Aplikacja do poszukiwania przodków w polskich bazach genealogicznych – Windows, Linux i Android.
Jednym wyszukiwaniem przeszukuje kilka indeksów naraz, łączy wyniki, pomaga budować drzewo rodzinne
i (opcjonalnie) korzysta z Twojego konta Claude.

## Co potrafi

- **Wyszukiwanie we wszystkich bazach naraz** – urodzenia/chrzty, śluby i zgony:
  - **Geneteka** (PTG) – cała Polska i dawne Kresy, wybrane regiony albo jedna księga,
  - **Poznań Project** – śluby 1800–1899 z Wielkopolski i Kujaw (z wiekiem i rodzicami),
  - **BaSIA** (WTG „Gniazdo”) – wpisy połączone ze skanami w Szukaj w Archiwach.
- **Warianty pisowni** – formy -ski/-ska, -owa/-ówna, dawna i niemiecka pisownia, imiona po łacinie,
  niemiecku i rosyjsku (offline), a na życzenie dodatkowe warianty od Claude.
- **Kolejne kroki jednym kliknięciem** – „Szukaj ślubu rodziców” z aktu urodzenia, „Szukaj dzieci tej pary”,
  „Szukaj chrztu pana młodego” (rok z wieku przy ślubie).
- **Drzewo rodzinne** – dodawanie osób prosto z wyników (razem z rodzicami i małżonkiem z aktu),
  wykres przodków, źródła przy każdej osobie, eksport **GEDCOM** (MyHeritage, Ancestry, FamilySearch, Gramps).
- **Zasięg Geneteki** – czy dana parafia i rok w ogóle są zindeksowane (brak wyniku ma sens tylko wtedy).
- **Odczyt aktu z Claude** – skan po łacinie, rosyjsku, niemiecku lub polsku → transkrypcja, tłumaczenie, osoby i daty.
- **Plan poszukiwań z Claude** – szacowanie dat, sprzeczności, hipotezy i gotowe zapytania do baz.
- Linki do serwisów bez interfejsu zapytań: Metryki (PTG), Szukaj w Archiwach, Lubgens, Sejm-Wielki, GenBaza.
- Eksport wyników do CSV (Excel), zapisane wpisy, kopia zapasowa danych.

> Indeks to drogowskaz, nie dowód. Zawsze otwórz skan aktu i cytuj sygnaturę archiwum.

## Szacunek dla serwisów

Bazy prowadzą wolontariusze. Aplikacja wysyła te same zapytania co strony wyszukiwarek, zachowuje odstęp
3–10 s między zapytaniami do jednego serwisu i przedstawia się w nagłówku `User-Agent`. Nie pobiera hurtowo
danych i nie omija zabezpieczeń (Szukaj w Archiwach i Metryki otwiera w przeglądarce).
Rodowód nie jest powiązany z PTG, Poznań Project, WTG „Gniazdo” ani archiwami państwowymi.

## Claude

- **Komputer:** Ustawienia → Claude → „Zainstaluj i połącz”. Aplikacja instaluje oficjalny program Claude Code
  i otwiera stronę logowania Claude – hasła nie widzi i nie przechowuje. Wymaga planu Pro lub Max.
  W ustawieniach zaawansowanych można zamiast tego użyć klucza API z [platform.claude.com](https://platform.claude.com/settings/keys).
- **Android:** klucz API (Ustawienia → Claude).
- Wyszukiwanie w bazach i drzewo działają bez Claude.

## Pobieranie

GitHub Actions buduje wszystkie wersje przy każdym pushu na `main` (zakładka **Actions** → ostatnie uruchomienie → *Artifacts*):

| Plik | System |
|---|---|
| `Rodowod-…-linux-x86_64.AppImage` | Linux (nadaj prawo wykonywania i uruchom) |
| `Rodowod-…-portable.exe` | Windows – bez instalacji, dane w folderze obok pliku |
| `Rodowod-…-android.apk` | Android 7+ |

Tag `v*` (np. `git tag v1.0.0 && git push --tags`) tworzy wydanie (Releases) ze wszystkimi plikami.

### Stały podpis APK (zalecane)

Bez sekretów APK jest podpisany kluczem testowym – każda kompilacja ma inny klucz, więc aktualizacja wymaga
odinstalowania (dane drzewa najpierw zapisz: Ustawienia → Ogólne → Zapisz kopię). Aby aktualizacje instalowały się na starszą wersję,
dodaj w *Settings → Secrets and variables → Actions*:
`ANDROID_KEYSTORE_BASE64` (`base64 -w0 release.jks`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`.
Klucz utworzysz poleceniem: `keytool -genkeypair -v -keystore release.jks -alias rodowod -keyalg RSA -keysize 2048 -validity 10000`.

## Dla programistów

```bash
npm install
npm start        # Electron
npm test         # testy logiki (parsery na prawdziwych odpowiedziach serwisów)
```

- `src/renderer/lib/` – wspólny rdzeń (przeglądarka, Electron, Node): `sources.js` (zapytania i parsery baz),
  `search.js` (koordynator z kolejką na serwis), `variants.js`, `tree.js` (drzewo + GEDCOM), `ai-tasks.js`.
- `src/main/` – Electron: okno, zapytania HTTP tylko do dozwolonych serwisów, konto Claude, zapis plików.
- `src/renderer/platform-android.js` – ten sam `window.api` na Androidzie (Capacitor: natywne HTTP, pliki, klucz API).
- Próbki odpowiedzi w `test/fixtures` pochodzą z projektu [polish-archives-mcp](https://github.com/ianderso/polish-archives-mcp) (MIT),
  którego notatki o interfejsach serwisów posłużyły do napisania parserów.
- Tryb testowy bez sieci: `RODOWOD_MOCK=test/fixtures npm start`.

Licencja: MIT.
