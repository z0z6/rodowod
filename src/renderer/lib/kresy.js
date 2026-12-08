/* Rodowód – Kresy Wschodnie: rozpoznawanie miejscowości i podpowiedź, gdzie leżą akta.
   Działa w przeglądarce (root.Rodowod.kresy), w Electronie i w testach Node (module.exports). */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else { root.Rodowod = root.Rodowod || {}; root.Rodowod.kresy = m; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, ' ').trim();

  // Region → miejscowości (dawne polskie nazwy, czasem też dzisiejsze). Wystarcza
  // przybliżenie do regionu – od niego zależy, gdzie przechowywane są księgi.
  const REGIONS = {
    galicja: {
      name: 'Galicja Wschodnia', area: 'woj. lwowskie, tarnopolskie i stanisławowskie (dziś Ukraina)', country: 'Ukraina',
      places: ['Lwów', 'Lviv', 'Lwow', 'Lemberg', 'Tarnopol', 'Ternopil', 'Stanisławów', 'Ivano-Frankivsk', 'Iwano-Frankiwsk', 'Kołomyja', 'Stryj', 'Drohobycz', 'Borysław', 'Truskawiec', 'Sambor', 'Skole', 'Turka nad Stryjem', 'Brody Galicyjskie', 'Złoczów', 'Żółkiew', 'Rawa Ruska', 'Sokal', 'Kamionka Strumiłowa', 'Radziechów', 'Gródek Jagielloński', 'Jaworów', 'Mościska', 'Dobromil', 'Przemyślany', 'Brzeżany', 'Podhajce', 'Buczacz', 'Czortków', 'Kopyczyńce', 'Husiatyn', 'Borszczów', 'Zaleszczyki', 'Trembowla', 'Skałat', 'Zbaraż', 'Zborów', 'Kozowa', 'Tłumacz', 'Horodenka', 'Śniatyń', 'Kosów Huculski', 'Nadwórna', 'Delatyn', 'Bohorodczany', 'Kałusz', 'Bolechów', 'Rohatyn', 'Halicz', 'Żydaczów', 'Chodorów', 'Mikołajów nad Dniestrem', 'Busk', 'Olesko', 'Bełz', 'Uhnów', 'Mosty Wielkie', 'Probużna', 'Monasterzyska', 'Jazłowiec', 'Mielnica', 'Uścieczko', 'Obertyn', 'Peczeniżyn', 'Żabie', 'Worochta', 'Jaremcze']
    },
    wolyn: {
      name: 'Wołyń', area: 'woj. wołyńskie II RP (dziś Ukraina)', country: 'Ukraina',
      places: ['Łuck', 'Lutsk', 'Równe', 'Rivne', 'Rowne', 'Kowel', 'Dubno', 'Krzemieniec', 'Włodzimierz Wołyński', 'Wlodzimierz Wolynski', 'Horochów', 'Luboml', 'Kostopol', 'Sarny', 'Zdołbunów', 'Ostróg', 'Kiwerce', 'Rożyszcze', 'Torczyn', 'Ołyka', 'Stepań', 'Tuczyn', 'Korzec', 'Huta Stepańska', 'Wiśniowiec', 'Poczajów', 'Szumsk', 'Mizocz', 'Beresteczko', 'Uściług', 'Ratno', 'Kamień Koszyrski', 'Mielnica Wołyńska', 'Berezne', 'Tuczyn', 'Hoszcza', 'Radziwiłłów', 'Łokacze', 'Zasmyki', 'Ostrożec', 'Klewań', 'Międzyrzec Korecki', 'Rafałówka', 'Wołyń', 'Wolyn', 'Volhynia']
    },
    polesie: {
      name: 'Polesie', area: 'woj. poleskie II RP (dziś Białoruś i Ukraina)', country: 'Białoruś',
      places: ['Pińsk', 'Pinsk', 'Brześć nad Bugiem', 'Brześć Litewski', 'Brest', 'Kobryń', 'Prużany', 'Drohiczyn Poleski', 'Łuniniec', 'Stolin', 'Kosów Poleski', 'Janów Poleski', 'Dawidgródek', 'Wysokie Litewskie', 'Telechany', 'Chomsk', 'Motol', 'Mołodów', 'Polesie']
    },
    nowogrodek: {
      name: 'Nowogródczyzna i Grodzieńszczyzna', area: 'woj. nowogródzkie i wschodnia część białostockiego (dziś Białoruś)', country: 'Białoruś',
      places: ['Nowogródek', 'Navahrudak', 'Baranowicze', 'Lida', 'Nieśwież', 'Słonim', 'Stołpce', 'Wołożyn', 'Iwie', 'Mir', 'Korelicze', 'Zdzięcioł', 'Nowojelnia', 'Horodziej', 'Wasiliszki', 'Szczuczyn Nowogródzki', 'Ostryna', 'Lubcz', 'Delatycze', 'Grodno', 'Hrodna', 'Wołkowysk', 'Skidel', 'Świsłocz', 'Indura', 'Łunna', 'Kopciówka']
    },
    wilno: {
      name: 'Wileńszczyzna', area: 'woj. wileńskie II RP (dziś Litwa i Białoruś)', country: 'Litwa',
      places: ['Wilno', 'Vilnius', 'Vilna', 'Oszmiana', 'Święciany', 'Wilejka', 'Mołodeczno', 'Postawy', 'Dzisna', 'Brasław', 'Głębokie', 'Smorgonie', 'Dokszyce', 'Duniłowicze', 'Troki', 'Niemenczyn', 'Ejszyszki', 'Podbrodzie', 'Mejszagoła', 'Rudziszki', 'Soleczniki', 'Werenów', 'Michaliszki', 'Bujwidze', 'Szumsk Wileński', 'Turgiele', 'Ławaryszki', 'Miadzioł', 'Kurzeniec', 'Wiszniew', 'Holszany', 'Krewo', 'Żodziszki', 'Wileńszczyzna']
    },
    litwa: {
      name: 'Litwa Kowieńska', area: 'dawna gubernia kowieńska – poza II RP (dziś Litwa)', country: 'Litwa',
      places: ['Kowno', 'Kaunas', 'Poniewież', 'Szawle', 'Wiłkomierz', 'Kiejdany', 'Rosienie', 'Telsze', 'Birże', 'Kretynga', 'Jurbork', 'Olita', 'Wyłkowyszki', 'Uciana', 'Rakiszki', 'Kowieńszczyzna', 'Żmudź']
    },
    podole: {
      name: 'Podole, Wołyń „rosyjski” i Naddnieprze', area: 'ziemie poza granicą II RP (dziś Ukraina)', country: 'Ukraina',
      places: ['Żytomierz', 'Zhytomyr', 'Berdyczów', 'Kamieniec Podolski', 'Płoskirów', 'Proskurów', 'Winnica', 'Vinnytsia', 'Bracław', 'Humań', 'Kijów', 'Kyiv', 'Kiev', 'Starokonstantynów', 'Izjasław', 'Nowogród Wołyński', 'Owrucz', 'Mohylów Podolski', 'Bar', 'Latyczów', 'Lityn', 'Połonne', 'Szepetówka', 'Czudnów', 'Korostyszew', 'Białocerkiew', 'Biała Cerkiew', 'Podole', 'Podolia', 'Bałta', 'Hajsyn', 'Tulczyn', 'Jampol', 'Niemirów', 'Odessa', 'Odesa']
    },
    bialorus: {
      name: 'Białoruś wschodnia', area: 'gubernie mińska, mohylewska i witebska – poza II RP', country: 'Białoruś',
      places: ['Mińsk', 'Minsk', 'Bobrujsk', 'Borysów', 'Mohylew', 'Witebsk', 'Połock', 'Orsza', 'Słuck', 'Mozyrz', 'Rzeczyca', 'Homel', 'Ihumeń', 'Dzisna Rosyjska', 'Lepel', 'Newel', 'Dryssa']
    }
  };

  // Nazwy, które występują też w dzisiejszej Polsce – nie wolno ich brać za Kresy.
  const NOT_KRESY = ['brzesc kujawski', 'kosow lacki', 'drohiczyn nad bugiem', 'szczuczyn mazowiecki', 'mosty podlaskie'];
  const COUNTRY_WORDS = { ukraina: 'Ukraina', ukraine: 'Ukraina', bialorus: 'Białoruś', belarus: 'Białoruś', litwa: 'Litwa', lithuania: 'Litwa', kresy: '', galicja: 'galicja', galicia: 'galicja', galizien: 'galicja' };
  const GENETEKA = { '21uk': 'Ukraina', '22br': 'Białoruś', '23lt': 'Litwa' };

  const INDEX = [];
  for (const [id, r] of Object.entries(REGIONS)) for (const p of r.places) INDEX.push({ key: fold(p), id });
  INDEX.sort((a, b) => b.key.length - a.key.length); // najpierw dłuższe nazwy („Kosów Poleski” przed „Kosów”)

  const hasWord = (txt, key) => (' ' + txt + ' ').includes(' ' + key + ' ');

  /** Rozpoznaj region kresowy z tekstu miejscowości / parafii / regionu Geneteki.
      Zwraca { id, name, area, country, match } albo null. */
  function detect(...texts) {
    for (const raw of texts.flat()) {
      if (!raw) continue;
      if (GENETEKA[raw]) return { id: null, name: GENETEKA[raw], area: 'region Geneteki: ' + GENETEKA[raw], country: GENETEKA[raw], match: GENETEKA[raw] };
      let t = fold(raw);
      if (!t) continue;
      for (const n of NOT_KRESY) if (t.includes(n)) t = t.replace(n, ' ');
      for (const e of INDEX) if (hasWord(t, e.key)) { const r = REGIONS[e.id]; return { id: e.id, name: r.name, area: r.area, country: r.country, match: e.key }; }
      for (const [w, c] of Object.entries(COUNTRY_WORDS)) if (hasWord(t, w)) {
        if (c === 'galicja') continue; // „Galicja” to też Galicja Zachodnia (dziś Polska)
        return { id: null, name: c || 'Kresy Wschodnie', area: c ? 'dzisiejsza ' + c : 'Kresy Wschodnie', country: c, match: w };
      }
    }
    return null;
  }

  const L = {
    agadScans: { label: 'AGAD – skany ksiąg zabużańskich', url: 'https://agad.gov.pl/?page_id=2216' },
    agadBooks: { label: 'AGAD – spis ksiąg metrykalnych', url: 'https://agad.gov.pl/?page_id=908' },
    agadPlaces: { label: 'AGAD – indeks miejscowości', url: 'https://www.agad.gov.pl/inwentarze/indemetr.html' },
    agadLuck: { label: 'AGAD – parafie diecezji łuckiej', url: 'https://agad.gov.pl/genealogia/luceoria.html' },
    swa: { label: 'Szukaj w Archiwach', url: 'https://www.szukajwarchiwach.gov.pl/wyszukiwanie-akt-metrykalnych' },
    usc: { label: 'USC Warszawa – księgi zabużańskie', url: 'https://warszawa19115.pl/-/ksiegi-aktow-stanu-cywilnego-znajdujace-sie-w-usc-m-st-warszawy-ksiegi-zabuzanskie' },
    uscOdpis: { label: 'Jak zamówić odpis (USC)', url: 'https://warszawa19115.pl/-/wydanie-odpisu-zupelnego-lub-skroconego-aktu-stanu-cywilnego' },
    wolyn: { label: 'Wołyń – metryki (indeks)', url: 'https://wolyn-metryki.pl/' },
    tsdial: { label: 'Archiwum historyczne we Lwowie (CDIAL)', url: 'https://tsdial.archives.gov.ua/' },
    fsLviv: { label: 'FamilySearch – księgi lwowskie', url: 'https://www.familysearch.org/en/search/collection/4426190' },
    fsGrodno: { label: 'FamilySearch – księgi grodzieńskie', url: 'https://www.familysearch.org/search/collection/4166194' },
    fsZhyt: { label: 'FamilySearch – księgi żytomierskie', url: 'https://www.familysearch.org/search/collection/5000561' },
    epaveldas: { label: 'epaveldas.lt – skany ksiąg litewskich', url: 'https://www.epaveldas.lt/' },
    niab: { label: 'Archiwa Białorusi – spisy ksiąg', url: 'https://archives.gov.by/en/welcome-to-the-archives-of-belarus-website/genealogy-family-history/parish-registers-metric-books' },
    wikisource: { label: 'Skany archiwów Ukrainy (Wikiźródła)', url: 'https://uk.wikisource.org/wiki/%D0%90%D1%80%D1%85%D1%96%D0%B2%D0%B8' },
    uaPortal: { label: 'Portal archiwów Ukrainy', url: 'https://searcharchives.net.ua/' }
  };

  const USC_STEP = () => ({
    title: 'Młodsze księgi: Urząd Stanu Cywilnego w Warszawie',
    text: 'Księgi zamknięte po ok. 1912 r., przywiezione do Polski po wojnie, przechowuje Sekcja Ksiąg Zabużańskich USC m.st. Warszawy. Nie ma wyszukiwarki – odpis zamawia się wnioskiem (w dowolnym USC, pocztą albo przez mObywatel). Starsze roczniki USC stopniowo przekazuje do AGAD. Zbiór jest niekompletny: część ksiąg została na Wschodzie.',
    links: [L.usc, L.uscOdpis], request: true
  });

  /** Podpowiedź, gdzie szukać aktów. ctx: { year, type: 'B'|'M'|'D', religion } */
  function advise(region, ctx = {}) {
    if (!region) return null;
    const yr = +ctx.year || null;
    const ys = [yr, ...(ctx.years || [])].map(Number).filter(Boolean);
    const old = !ys.length || ys.some((y) => y <= 1912), young = !ys.length || ys.some((y) => y > 1905);
    const steps = [];
    const id = region.id || ({ Ukraina: 'ua', Białoruś: 'by', Litwa: 'lt' }[region.country] || 'any');
    const agad = (extra) => ({
      title: 'Starsze księgi: AGAD w Warszawie (skany w internecie)',
      text: 'AGAD udostępnia bezpłatnie skany ksiąg „zabużańskich” do ok. 1912 r. Najpierw ustal parafię w indeksie miejscowości AGAD, potem przejrzyj skany rocznika. ' + (extra || ''),
      links: [L.agadPlaces, L.agadScans, L.agadBooks]
    });
    if (id === 'galicja') {
      if (old) steps.push(agad('Księgi rzymskokatolickie archidiecezji lwowskiej, greckokatolickie, ewangelickie i żydowskie są w osobnych zespołach.'));
      steps.push({ title: 'Drugi egzemplarz: archiwum we Lwowie', text: 'Duplikaty ksiąg (odsyłane do konsystorzy) przechowuje Centralne Państwowe Archiwum Historyczne we Lwowie; część jest zeskanowana i zindeksowana w FamilySearch (darmowe konto).', links: [L.tsdial, L.fsLviv] });
      if (young) steps.push(USC_STEP());
    } else if (id === 'wolyn') {
      steps.push({ title: 'Indeksy wołyńskie', text: 'Zacznij od Geneteki (region Ukraina) i indeksu Wołyń-metryki; AGAD ma osobną wyszukiwarkę parafii diecezji łuckiej. Do wykazu osób z akt diecezji łuckiej (ks. W. W. Żurek, 10 tomów) zajrzysz w bibliotece.', links: [L.wolyn, L.agadLuck] });
      if (old) steps.push(agad('Prawosławne księgi z Wołynia i Polesia są w osobnym zespole AGAD.'));
      if (!yr || yr < 1921) steps.push({ title: 'Przed 1921 r.: archiwum w Żytomierzu', text: 'Wołyń był gubernią Rosji; duplikaty ksiąg trafiały do konsystorza w Żytomierzu. Skany są w FamilySearch, część ksiąg leży w archiwum obwodowym w Łucku.', links: [L.fsZhyt, L.uaPortal] });
      if (young) steps.push(USC_STEP());
    } else if (id === 'polesie') {
      if (old) steps.push(agad('Księgi prawosławne z Polesia są w osobnym zespole AGAD; księgi katolickie dawnej diecezji pińskiej ma Archiwum Diecezjalne w Drohiczynie.'));
      steps.push({ title: 'Archiwa na Białorusi', text: 'Starsze księgi z Polesia przechowuje Narodowe Archiwum Historyczne Białorusi (Mińsk, Grodno). W internecie są spisy ksiąg, skany – tylko część w FamilySearch.', links: [L.niab, L.fsGrodno] });
      if (young) steps.push(USC_STEP());
    } else if (id === 'nowogrodek') {
      steps.push({ title: 'Archiwum w Grodnie i FamilySearch', text: 'Księgi katolickie i prawosławne guberni grodzieńskiej przechowuje Narodowe Archiwum Historyczne Białorusi w Grodnie (spisy ksiąg w internecie). Skany ksiąg 1649–1915 udostępnia FamilySearch.', links: [L.fsGrodno, L.niab] });
      steps.push({ title: 'Archiwum Archidiecezjalne w Białymstoku', text: 'Ma pełne księgi kilku dekanatów dawnej diecezji wileńskiej z terenów, które zostały po polskiej stronie granicy lub wywieziono je w 1945 r. Zapytaj e-mailem o parafię.', links: [] });
      if (young) steps.push(USC_STEP());
    } else if (id === 'wilno' || id === 'litwa' || id === 'lt') {
      steps.push({ title: 'Litewskie Państwowe Archiwum Historyczne (Wilno)', text: 'Tysiące ksiąg parafii rzymskokatolickich są zeskanowane i bezpłatne w portalu epaveldas.lt. Szuka się po parafii (litewska nazwa w dopełniaczu), nie po nazwisku.', links: [L.epaveldas] });
      if (id !== 'litwa') steps.push({ title: 'Część białoruska Wileńszczyzny', text: 'Parafie z powiatów dziśnieńskiego, wilejskiego, postawskiego czy brasławskiego – szukaj też w archiwach Białorusi (Mińsk) i w Archiwum Archidiecezjalnym w Białymstoku.', links: [L.niab] });
    } else if (id === 'podole' || id === 'ua') {
      steps.push({ title: 'Archiwa obwodowe Ukrainy', text: 'Księgi z ziem poza II RP leżą w archiwach obwodowych (Żytomierz, Chmielnicki, Winnica) i w archiwum historycznym w Kijowie. Wiele jest zeskanowanych: w FamilySearch, na portalu archiwów i w bibliotece skanów A. Krakowskiego (Wikiźródła).', links: [L.fsZhyt, L.wikisource, L.uaPortal] });
      if (id === 'ua') steps.push(agad('Jeśli miejscowość leżała w Galicji Wschodniej lub na Wołyniu II RP, część ksiąg jest w Warszawie.'));
      if (id === 'ua' && young) steps.push(USC_STEP());
    } else if (id === 'bialorus' || id === 'by') {
      steps.push({ title: 'Narodowe Archiwum Historyczne Białorusi', text: 'Księgi przechowują oddziały w Mińsku i Grodnie; w internecie są tylko spisy ksiąg. Skany części ksiąg grodzieńskich ma FamilySearch.', links: [L.niab, L.fsGrodno] });
      if (id === 'by' && young) steps.push(USC_STEP());
    } else {
      steps.push(agad());
      if (young) steps.push(USC_STEP());
    }
    return { region, steps };
  }

  /** Czy ktoś w drzewie / wpis pochodzi z Kresów – szybki test do interfejsu. */
  function forPerson(p) {
    if (!p) return null;
    return detect(p.birth && p.birth.place, p.death && p.death.place, (p.spouses || []).map((s) => s.place));
  }
  function forRecord(r) {
    if (!r) return null;
    return detect(r.region, r.place, r.parish, r.regionName);
  }

  const KIND = { B: 'urodzenia', M: 'małżeństwa', D: 'zgonu' };
  /** Szkic wniosku o odpis zupełny aktu do Sekcji Ksiąg Zabużańskich USC m.st. Warszawy. */
  function requestText(d = {}) {
    const kind = KIND[d.type] || 'urodzenia';
    const ap = d.applicant || {};
    const who = [d.given, d.surname].filter(Boolean).join(' ') || '…………………';
    const lines = [];
    lines.push(`${ap.city || '…………………'}, dnia ${d.today || new Date().toLocaleDateString('pl-PL')}`);
    lines.push('');
    lines.push(ap.name || '[imię i nazwisko wnioskodawcy]');
    lines.push(ap.address || '[adres do korespondencji]');
    if (ap.contact) lines.push(ap.contact);
    lines.push('');
    lines.push('Urząd Stanu Cywilnego m.st. Warszawy');
    lines.push('III Wydział Rejestracji Stanu Cywilnego i Ksiąg Zabużańskich');
    lines.push('Sekcja Ksiąg Zabużańskich');
    lines.push('ul. Kłopotowskiego 1/3, 03-718 Warszawa');
    lines.push('');
    lines.push(`WNIOSEK O WYDANIE ODPISU ZUPEŁNEGO AKTU ${kind.toUpperCase()}`);
    lines.push('');
    lines.push(`Proszę o wydanie odpisu zupełnego aktu ${kind} z ksiąg zabużańskich:`);
    const items = [];
    if (d.type === 'M') items.push(`małżonkowie: ${who}${d.spouse ? ' i ' + d.spouse : ''}`);
    else items.push(`osoba, której dotyczy akt: ${who}${d.maiden ? ' z d. ' + d.maiden : ''}`);
    items.push(`data zdarzenia: ${d.date || (d.yearFrom ? (d.yearTo && d.yearTo !== d.yearFrom ? `między ${d.yearFrom} a ${d.yearTo} r.` : `${d.yearFrom} r.`) : '[data lub przybliżony rok]')}`);
    items.push(`miejscowość: ${d.place || '[miejscowość]'}${d.parish && d.parish !== d.place ? `, parafia ${d.parish}` : ''}${d.religion ? ` (wyznanie ${d.religion})` : ''}`);
    if (d.parents) items.push(`rodzice: ${d.parents}`);
    if (d.extra) items.push(`inne dane: ${d.extra}`);
    items.forEach((t, i) => lines.push(`– ${t}${i === items.length - 1 ? '.' : ','}`));
    lines.push('');
    lines.push(`Jestem ${ap.relation || '[np. wnukiem / prawnuczką]'} osoby, której dotyczy akt${ap.relation ? '' : ' (zstępnym)'}. Odpis jest mi potrzebny do celów genealogicznych (ustalenie historii rodziny).`);
    if (ap.relationProof) lines.push(`Pokrewieństwo potwierdzają załączone odpisy aktów: ${ap.relationProof}.`);
    lines.push('Jeżeli przybliżona data nie wystarczy do odnalezienia aktu, proszę o informację, czy Urząd przechowuje księgi tej parafii z podanych lat.');
    lines.push('');
    lines.push('Załączniki:');
    lines.push('1. potwierdzenie zapłaty opłaty skarbowej,');
    lines.push('2. odpisy aktów potwierdzające pokrewieństwo (jeśli są).');
    lines.push('');
    lines.push('…………………………………');
    lines.push('(podpis)');
    return lines.join('\n');
  }

  const REQUEST_INFO = [
    'Odpis aktu innej osoby dostaniesz, jeśli jesteś jej zstępnym (dziecko, wnuk, prawnuk…), wstępnym, rodzeństwem lub małżonkiem – albo wykażesz interes prawny. Dołącz odpisy aktów, które pokazują pokrewieństwo.',
    'Opłata skarbowa wynosi 33 zł za odpis zupełny (22 zł za skrócony) – sprawdź aktualną stawkę i konto przed wysłaniem.',
    'Wniosek złożysz w dowolnym USC w Polsce, pocztą albo przez internet (mObywatel / gov.pl).',
    'Odpis zupełny zawiera całą treść aktu – rodziców i adnotacje – dlatego do genealogii lepszy niż skrócony.'
  ];

  return { fold, detect, advise, forPerson, forRecord, requestText, REQUEST_INFO, REGIONS, LINKS: L };
});
