'use strict';
// Zadania dla Claude: warianty pisowni, odczyt skanu aktu, plan dalszych poszukiwań.
// Każde zadanie = system prompt + prompt z formatem JSON + normalizacja odpowiedzi w kodzie.
(function (root, factory) {
  const mod = factory((root.Rodowod && root.Rodowod.text) || require('./text'));
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.Rodowod = root.Rodowod || {}).ai = mod;
})(typeof self !== 'undefined' ? self : this, function (T) {
  const BASE = `Jesteś doświadczonym genealogiem specjalizującym się w polskich księgach metrykalnych (parafialnych i USC) z XVII–XX w.
Znasz łacinę kościelną, niemiecki (także pismo kurrent), rosyjski z okresu zaboru (akty z lat 1868–1917 w Królestwie Polskim) i staropolską pisownię.
Pracujesz rzetelnie: odróżniasz fakty od przypuszczeń, nie wymyślasz danych, a niepewne odczyty oznaczasz.
Odpowiadasz po polsku.`;

  function extractJson(text) {
    if (!text) throw new Error('Pusta odpowiedź modelu.');
    const blocks = [...String(text).matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]);
    for (const t of [...blocks.reverse(), String(text)]) {
      try { return JSON.parse(t.trim()); } catch (_) { /* dalej */ }
      const starts = [t.indexOf('{'), t.indexOf('[')].filter((x) => x >= 0);
      if (!starts.length) continue;
      const s = Math.min(...starts);
      const e = t.lastIndexOf(t[s] === '{' ? '}' : ']');
      if (e > s) { try { return JSON.parse(t.slice(s, e + 1)); } catch (_) { /* dalej */ } }
    }
    throw new Error('Nie udało się odczytać odpowiedzi modelu jako JSON.');
  }

  const str = (v, max = 400) => T.tidy(v == null ? '' : String(v)).slice(0, max);
  const arr = (v) => (Array.isArray(v) ? v : []);

  // ── 1. Warianty pisowni ──
  function variantsTask({ given, surname, region }) {
    return {
      system: BASE,
      prompt: `Podaj warianty zapisu, pod którymi ta osoba może występować w indeksach i metrykach.
Imię: ${given || '(brak)'}
Nazwisko: ${surname}
${region ? 'Region pochodzenia: ' + region : ''}

Uwzględnij: formy męskie i żeńskie nazwiska (-ski/-ska, -owa, -ówna, „z Kowalskich”), dawną pisownię (y/j, w/v, sz/sch, cz/tsch, ó/u, rz/ż),
zniekształcenia typowe dla zapisu niemieckiego i rosyjskiego (transliteracja z cyrylicy), formy łacińskie imion (Joannes, Adalbertus) i ich odpowiedniki.
Nie podawaj nazwisk niepowiązanych. Maksymalnie 12 nazwisk i 10 imion.
Zwróć WYŁĄCZNIE JSON w bloku \`\`\`json:
{ "surnames": [{ "value": "…", "note": "dlaczego / w jakich zapisach" }], "given": [{ "value": "…", "note": "łacina / niemiecki / rosyjski / zdrobnienie" }], "tips": "1–2 zdania wskazówek" }`
    };
  }
  function parseVariants(text) {
    const j = extractJson(text);
    const norm = (list) => arr(list).map((x) => (typeof x === 'string' ? { value: str(x, 60), note: '' } : { value: str(x.value, 60), note: str(x.note, 120) })).filter((x) => x.value);
    return { surnames: norm(j.surnames).slice(0, 15), given: norm(j.given).slice(0, 12), tips: str(j.tips, 400) };
  }

  // ── 2. Odczyt skanu aktu ──
  function transcribeTask({ hint }) {
    return {
      system: BASE + '\nOdczytujesz zdjęcia i skany aktów metrykalnych.',
      prompt: `Odczytaj akt (lub akty) na załączonym obrazie.${hint ? '\nWskazówka od użytkownika: ' + hint : ''}
1. Rozpoznaj język i rodzaj aktu (urodzenie/chrzest, małżeństwo, zgon/pochówek).
2. Przepisz tekst możliwie wiernie (transkrypcja w oryginalnym języku; cyrylicę zostaw cyrylicą).
3. Przetłumacz na współczesny polski.
4. Wypisz osoby z rolami (dziecko, ojciec, matka z nazwiskiem rodowym, chrzestni, świadkowie, nowożeńcy, zmarły), wiek, zawód, miejsce zamieszkania.
5. Podaj daty zdarzeń (np. data urodzenia ORAZ data chrztu – osobno) w formacie DD.MM.RRRR.
Nieczytelne fragmenty oznacz [?]. Nie zgaduj nazwisk.
Zwróć WYŁĄCZNIE JSON w bloku \`\`\`json:
{ "language": "łacina|polski|niemiecki|rosyjski|…", "type": "B|M|D|O", "parish": "", "place": "", "actNumber": "", "year": 1850,
  "events": [{ "kind": "urodzenie|chrzest|ślub|zgon|pochówek|zapowiedzi", "date": "DD.MM.RRRR", "place": "" }],
  "persons": [{ "role": "dziecko|ojciec|matka|chrzestny|chrzestna|świadek|pan młody|panna młoda|zmarły|inna", "given": "", "surname": "", "maidenName": "", "age": "", "occupation": "", "residence": "", "note": "" }],
  "transcription": "…", "translation": "…", "remarks": "uwagi, niepewności", "confidence": 0.0 }`
    };
  }
  function parseTranscription(text) {
    const j = extractJson(text);
    return {
      language: str(j.language, 40), type: ['B', 'M', 'D', 'O'].includes(j.type) ? j.type : 'O', parish: str(j.parish, 120), place: str(j.place, 120),
      actNumber: str(j.actNumber, 20), year: parseInt(j.year, 10) || null,
      events: arr(j.events).map((e) => ({ kind: str(e.kind, 30), date: str(e.date, 30), place: str(e.place, 120) })).slice(0, 10),
      persons: arr(j.persons).map((p) => ({ role: str(p.role, 30), given: str(p.given, 60), surname: str(p.surname, 60), maidenName: str(p.maidenName, 60), age: str(p.age, 20), occupation: str(p.occupation, 80), residence: str(p.residence, 120), note: str(p.note, 200) })).slice(0, 30),
      transcription: String(j.transcription || '').slice(0, 12000), translation: String(j.translation || '').slice(0, 12000),
      remarks: str(j.remarks, 1500), confidence: Math.max(0, Math.min(1, Number(j.confidence) || 0))
    };
  }

  // ── 3. Plan dalszych poszukiwań dla osoby ──
  function researchTask({ person, relatives, sources, webSearch }) {
    const lines = (sources || []).map((s, i) => `${i + 1}. [${s.source}] ${s.title} – ${s.type}, ${s.year || '?'}, ${s.parish || ''}${s.entry ? ', akt ' + s.entry : ''}${(s.notes || []).length ? ' (' + s.notes.slice(0, 4).join('; ') + ')' : ''}`);
    return {
      system: BASE + '\nPomagasz zaplanować dalsze poszukiwania w polskich bazach (Geneteka, BaSIA, Poznań Project, Metryki, Szukaj w Archiwach, Lubgens, Sejm-Wielki, FamilySearch, listy strat I wojny w DES, straty.pl, Indeks Represjonowanych, Centralne Archiwum Wojskowe; dla Kresów Wschodnich: skany ksiąg zabużańskich w AGAD do ok. 1912 r., młodsze księgi w Sekcji Ksiąg Zabużańskich USC m.st. Warszawy – odpis na wniosek, archiwum we Lwowie (CDIAL), archiwa obwodowe w Łucku i Żytomierzu, archiwa Białorusi w Grodnie i Mińsku, epaveldas.lt dla Litwy, wolyn-metryki.pl).',
      prompt: `Osoba: ${person.given} ${person.surname}${person.birth && person.birth.date ? ', ur. ' + person.birth.date + ' ' + (person.birth.place || '') : ''}${person.death && person.death.date ? ', zm. ' + person.death.date + ' ' + (person.death.place || '') : ''}
${relatives ? 'Znani krewni: ' + relatives : ''}
${person.notes ? 'Notatki: ' + person.notes : ''}
Znalezione wpisy:
${lines.join('\n') || '(brak)'}

Na podstawie tych danych:
- oszacuj brakujące daty (np. rok urodzenia z wieku przy ślubie), wskaż sprzeczności,
- zaproponuj konkretne kolejne wyszukiwania (kogo, w jakiej bazie, jakie lata, jaka parafia lub region, jakie warianty nazwiska),
- podaj hipotezy o rodzicach/rodzeństwie wynikające z wpisów (z oceną pewności),
- jeśli to pomaga, wskaż, gdzie fizycznie są księgi (archiwum).${webSearch ? '\nMożesz użyć wyszukiwania w internecie, by sprawdzić przynależność parafii, zasób archiwów i dostępne skany.' : ''}
Zwróć WYŁĄCZNIE JSON w bloku \`\`\`json:
{ "summary": "2–4 zdania", "estimates": [{ "what": "", "value": "", "basis": "" }], "conflicts": [""],
  "searches": [{ "who": "imię nazwisko", "source": "Geneteka|BaSIA|Poznań Project|…", "years": "1820-1835", "where": "parafia/region", "why": "", "query": { "given": "", "surname": "", "surname2": "", "yearFrom": 1820, "yearTo": 1835, "types": ["B"] } }],
  "hypotheses": [{ "text": "", "confidence": "wysoka|średnia|niska" }], "archives": [""] }`
    };
  }
  function parseResearch(text) {
    const j = extractJson(text);
    return {
      summary: str(j.summary, 1200),
      estimates: arr(j.estimates).map((e) => ({ what: str(e.what, 80), value: str(e.value, 80), basis: str(e.basis, 300) })).slice(0, 10),
      conflicts: arr(j.conflicts).map((c) => str(c, 300)).filter(Boolean).slice(0, 8),
      searches: arr(j.searches).map((s) => {
        const q = s.query || {};
        const types = arr(q.types).filter((t) => ['B', 'M', 'D'].includes(t));
        return {
          who: str(s.who, 80), source: str(s.source, 60), years: str(s.years, 30), where: str(s.where, 120), why: str(s.why, 300),
          query: { given: str(q.given, 60), surname: str(q.surname, 60), surname2: str(q.surname2, 60), yearFrom: parseInt(q.yearFrom, 10) || null, yearTo: parseInt(q.yearTo, 10) || null, types: types.length ? types : ['B', 'M', 'D'] }
        };
      }).slice(0, 10),
      hypotheses: arr(j.hypotheses).map((h) => ({ text: str(h.text, 400), confidence: str(h.confidence, 20) })).slice(0, 8),
      archives: arr(j.archives).map((a) => str(a, 200)).filter(Boolean).slice(0, 6)
    };
  }


  // ── 4. Rozstrzygnięcie dopasowania (asystent przodków) ──
  // target: czego szukamy (osoba, oczekiwane lata, rodzice, małżonek, parafie rodziny);
  // candidates: wpisy z indeksów z punktacją kodu. Model wybiera jeden albo żaden.
  function matchTask({ target, candidates }) {
    const c = candidates.map((x, i) => `[${i + 1}] id=${x.id} | ${x.text} | punkty: ${x.score}`).join('\n');
    return {
      system: BASE + '\nRozstrzygasz, który wpis z indeksu dotyczy szukanej osoby. Lepiej nie wybrać nic niż wybrać źle: błędny przodek psuje całą gałąź drzewa.',
      prompt: `Szukam: ${target.what}
Osoba: ${target.person}
${target.years ? 'Oczekiwane lata: ' + target.years : ''}
${target.parents ? 'Znani rodzice: ' + target.parents : ''}
${target.spouse ? 'Małżonek/małżonka: ' + target.spouse : ''}
${target.places ? 'Parafie i miejscowości rodziny: ' + target.places : ''}
${target.notes ? 'Uwagi: ' + target.notes : ''}

Kandydaci z indeksów:
${c}

Zasady: imiona mogą być zapisane po łacinie, niemiecku lub rosyjsku (Adalbertus = Wojciech, Joannes = Jan); nazwisko kobiety w akcie może mieć formę -ska/-ski, -owa lub -ówna;
wiek w aktach bywa zaniżony lub zawyżony o 1–3 lata; zgodność imion rodziców jest najmocniejszym dowodem; rodzina zwykle mieszka w tej samej lub sąsiedniej parafii.
Jeśli dwóch kandydatów pasuje równie dobrze albo żaden nie pasuje – zwróć choice: null.
Zwróć WYŁĄCZNIE JSON w bloku \`\`\`json: { "choice": "id wybranego wpisu albo null", "confidence": 0.0, "reason": "1–2 zdania" }`
    };
  }
  function parseMatch(text, ids) {
    const j = extractJson(text);
    let choice = j.choice == null || j.choice === 'null' || j.choice === '' ? null : String(j.choice).trim();
    if (choice && /^\[?\d+\]?$/.test(choice) && ids && !ids.includes(choice)) { const k = parseInt(choice.replace(/\D/g, ''), 10) - 1; choice = ids[k] || null; }
    if (choice && ids && !ids.includes(choice)) choice = null;
    return { choice, confidence: Math.max(0, Math.min(1, Number(j.confidence) || 0)), reason: str(j.reason, 400) };
  }

  return { matchTask, parseMatch, extractJson, variantsTask, parseVariants, transcribeTask, parseTranscription, researchTask, parseResearch };
});
