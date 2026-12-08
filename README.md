# Rodowód

Aplikacja do poszukiwania przodków w polskich bazach genealogicznych – Windows, Linux i Android.
Jednym wyszukiwaniem przeszukuje kilka indeksów naraz (metryki i listy strat I wojny), łączy wyniki, pomaga budować drzewo rodzinne
i (opcjonalnie) korzysta z Twojego konta Claude.

## Co potrafi

- **Wyszukiwanie we wszystkich bazach naraz** – urodzenia/chrzty, śluby i zgony:
  - **Geneteka** (PTG) – cała Polska i dawne Kresy, wybrane regiony albo jedna księga,
  - **Poznań Project** – śluby 1800–1899 z Wielkopolski i Kujaw (z wiekiem i rodzicami),
  - **BaSIA** (WTG „Gniazdo”) – wpisy połączone ze skanami w Szukaj w Archiwach,
  - **DES** (Verein für Computergenealogie) – niemieckie i austro-węgierskie **listy strat I wojny światowej 1914–1919**
    (Polacy z zaboru pruskiego, Galicja, Legiony) ze skanem strony listy, a także listy zaginionych, księgi adresowe i nagrobki.
    Szczegóły wpisu (jednostka, miejscowość rodzinna, rok urodzenia, los) wczytują się po kliknięciu.
- **Kresy Wschodnie**: Geneteka (regiony Ukraina, Białoruś, Litwa) jest przeszukiwana automatycznie. Przy osobie lub wpisie
  z Kresów aplikacja rozpoznaje region (Galicja Wschodnia, Wołyń, Polesie, Nowogródczyzna, Wileńszczyzna, Kowieńszczyzna,
  Podole, wschodnia Białoruś) i podpowiada, gdzie leżą akta: skany ksiąg zabużańskich w AGAD (do ok. 1912 r.),
  młodsze księgi w Sekcji Ksiąg Zabużańskich USC m.st. Warszawy (z gotowym **szkicem wniosku o odpis**), archiwa we Lwowie,
  Łucku, Żytomierzu, Grodnie, Mińsku i Wilnie (epaveldas.lt), FamilySearch, Wołyń-metryki. Asystent po zakończeniu
  wypisuje „gałęzie z Kresów”, których nie da się poprowadzić przez indeksy.
- **Archiwa i bazy wojskowe** otwierane w przeglądarce: straty.pl (IPN), Indeks Represjonowanych (z nazwiskiem),
  Pamięci bohaterów Wielkiej Wojny (armia carska), Volksbund, CWGC, Powstańcze biogramy, Lista Krzystka, Kresy-Siberia,
  Centralne Archiwum Wojskowe (bez wyszukiwarki imiennej – kwerenda pisemna).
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

### Asystent przodków
Wpisujesz dziadków (imiona, nazwiska, daty, miejscowości, ewentualnie imiona ich rodziców). Asystent szuka ich aktów
i z Twoją pomocą ustala pradziadków, a potem sam idzie w górę drzewa – pokolenie po pokoleniu:
akt urodzenia → rodzice → ich ślub (wiek nowożeńców, ich rodzice) → akty urodzenia rodziców → …
- Każdego kandydata punktuje kod: imiona z wariantami (łacina, niemiecki, rosyjski), nazwiska -ska/-owa/-ówna/„z Kowalskich”,
  lata, imiona rodziców, małżonek, parafia. Nazwisko „Kowal” nie jest wariantem „Kowalski”.
- Pewne dopasowania (≥ 80 pkt i 15 pkt przewagi) od prapradziadków wzwyż mogą być przyjmowane automatycznie – zawsze z opcją „Cofnij”.
  Dziadków i pradziadków zawsze potwierdzasz Ty.
- Niejednoznaczne przypadki rozstrzyga AI (może też nie wybrać nikogo) – wskazanie AI czeka na Twoje potwierdzenie.
- Oczekujące propozycje nie zmieniają drzewa. Gdy nic więcej nie da się znaleźć, asystent kieruje do **Wizualizacji rodu**:
  drzewo przodków z małżeństwami (⚭ rok, parafia) i wachlarz, z eksportem do SVG i PNG.

### AI: konta, model lokalny i Test trafności
- **Konta przez strony producentów** (jak w Skrybie): Claude (Claude Code, plan Pro/Max), ChatGPT (Codex CLI, działa na darmowym koncie),
  Google Gemini (Antigravity CLI, darmowe konto). Instalacja programu i logowanie jednym przyciskiem – hasło wpisujesz tylko na stronie producenta.
- **Model lokalny (Ollama)**: polecane Bielik Minitron 7B v3 (mieści się na karcie 6 GB), Bielik 11B v3.1 (mocniejszy, wolniejszy na 6 GB)
  i Qwen 3.5 9B (rozumie obraz – lokalny odczyt skanów).
- **Test trafności**: 11 zadań genealogicznych ze znanymi odpowiedziami, dokładnie takich, jakie asystent wysyła do AI (imiona po łacinie
  i rosyjsku, „primo voto”, imiennicy, pułapki z wiekiem, przypadki do wstrzymania się). Model lokalny dostaje znaczek „jak Claude” tylko,
  gdy wypada nie gorzej niż wzorzec i nie robi więcej groźnych błędów. Bez zaliczonego testu asystent nie powierzy mu rozstrzygania dopasowań.
- Przydział zadań: asystent, odczyt skanów, warianty i plan poszukiwań mogą korzystać z różnych dostawców.

### Motywy
Klasyczny (macOS, jasny/ciemny) oraz cztery motywy wzorowane na wizualizacjach z paczki UX: **Aira** (ciepła biel, czarne pigułki,
pomarańczowa kropka), **Menu** (chłodna szarość, pływające panele), **Nothing** (kropkowe nagłówki Doto, czerwony akcent),
**Reagle** (szkło na szarości, ciemne akcenty).

> Indeks to drogowskaz, nie dowód. Zawsze otwórz skan aktu i cytuj sygnaturę archiwum.

## Szacunek dla serwisów

Bazy prowadzą wolontariusze. Aplikacja wysyła te same zapytania co strony wyszukiwarek, zachowuje odstęp
3–10 s między zapytaniami do jednego serwisu i przedstawia się w nagłówku `User-Agent`. Nie pobiera hurtowo
danych i nie omija zabezpieczeń (Szukaj w Archiwach i Metryki otwiera w przeglądarce).
Rodowód nie jest powiązany z PTG, Poznań Project, WTG „Gniazdo” ani archiwami państwowymi.

## Claude

- **Komputer:** Ustawienia → AI → „Konto AI” → „Połącz” przy Claude, ChatGPT albo Gemini, albo „Lokalny model”.
  W ustawieniach zaawansowanych można też użyć klucza API z [platform.claude.com](https://platform.claude.com/settings/keys).
- **Android:** klucz API Claude (Ustawienia → AI).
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
- `src/main/` – Electron: okno, zapytania HTTP tylko do dozwolonych serwisów, konta AI i Ollama (`accounts.js`, `ai/` – wspólne ze Skrybą), zapis plików.
- `src/renderer/lib/assistant.js` – silnik asystenta (punktacja, decyzje, cofanie), `lib/benchmark.js` – Test trafności.
- `src/renderer/platform-android.js` – ten sam `window.api` na Androidzie (Capacitor: natywne HTTP, pliki, klucz API).
- Próbki DES (`test/fixtures/des_*_reconstructed.html`) są odtworzone z opisu układu stron (wikitree-sourcer, MIT) – nie pobrane.
- Pozostałe próbki odpowiedzi w `test/fixtures` pochodzą z projektu [polish-archives-mcp](https://github.com/ianderso/polish-archives-mcp) (MIT),
  którego notatki o interfejsach serwisów posłużyły do napisania parserów.
- Tryb testowy bez sieci: `RODOWOD_MOCK=test/fixtures npm start`.

Licencja: MIT.
