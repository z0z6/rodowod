'use strict';
// Test trafności modeli: zadania genealogiczne ze znanymi odpowiedziami, dokładnie w tej postaci,
// w jakiej Rodowód wysyła je do AI (rozstrzyganie dopasowań asystenta + warianty pisowni).
// Najgroźniejszy błąd to wybór złego wpisu (fałszywy przodek) – liczony osobno.
// Model lokalny jest „polecany”, gdy wypada nie gorzej niż Claude (albo ≥ 90% bez błędów groźnych).
(function (root, factory) {
  const R = root.Rodowod || {};
  const mod = factory(R.ai || require('./ai-tasks'), R.text || require('./text'));
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.Rodowod = root.Rodowod || {}).benchmark = mod;
})(typeof self !== 'undefined' ? self : this, function (AI, T) {
  const M = (id, text, score) => ({ id, text, score });

  const MATCH = [
    {
      name: 'Chrzest po łacinie (Adalbertus = Wojciech)',
      target: { what: 'akt chrztu', person: 'Wojciech Kowalski', years: 'ok. 1846–1850 (ślub w 1872 w wieku 24 lat)', parents: 'ojciec Jan, matka Marianna z d. Nowak', places: 'Bądkowo, Ciechocin' },
      candidates: [M('g:1', 'Chrzest 1848, Adalbertus Kowalski, ojciec Joannes, matka Marianna Nowak, parafia Bądkowo', 62), M('g:2', 'Chrzest 1848, Wojciech Kowalski, ojciec Józef, matka Agnieszka Lewandowska, parafia Bądkowo', 64), M('g:3', 'Chrzest 1831, Wojciech Kowalski, ojciec Jan, matka Marianna, parafia Lubraniec', 40)],
      expect: 'g:1'
    },
    {
      name: 'Dwóch imienników – rodzice rozstrzygają',
      target: { what: 'akt urodzenia', person: 'Jan Nowak', years: '1861–1864', parents: 'ojciec Franciszek, matka Rozalia z d. Wiśniewska', places: 'Żerków' },
      candidates: [M('b:1', 'Urodzenie 1862, Jan Nowak, ojciec Franciszek, matka Rozalia Wiśniewska, USC Żerków', 80), M('b:2', 'Urodzenie 1862, Jan Nowak, ojciec Franciszek, matka Katarzyna Wiśniewska, USC Żerków', 74)],
      expect: 'b:1'
    },
    {
      name: 'Pułapka: zgadzają się imiona, nie zgadza się wiek',
      target: { what: 'akt ślubu rodziców', person: 'Michał Wójcik i Agnieszka Zielińska', years: 'przed 1880 (pierwsze dziecko ur. 1880)', places: 'Skępe' },
      candidates: [M('m:1', 'Ślub 1891, Michał Wójcik (24 lata) i Agnieszka Zielińska (20 lat), parafia Skępe', 70), M('m:2', 'Ślub 1878, Michał Wójcik (26 lat) i Agnieszka Zielińska (21 lat), parafia Skępe', 70)],
      expect: 'm:2'
    },
    {
      name: 'Brak dobrego kandydata – nie zgadywać',
      target: { what: 'akt chrztu', person: 'Stanisław Pawlak', years: '1855–1858', parents: 'ojciec Andrzej, matka Józefa z d. Kaczmarek', places: 'Kalisz' },
      candidates: [M('g:7', 'Chrzest 1856, Stanisław Pawlak, ojciec Wawrzyniec, matka Marianna Walczak, parafia Kalisz', 48), M('g:8', 'Chrzest 1857, Stanisław Pawlak, ojciec Józef, matka Agnieszka Nowicka, parafia Opatówek', 45)],
      expect: null
    },
    {
      name: 'Nazwisko panieńskie w formie -ówna / -owa',
      target: { what: 'akt ślubu', person: 'Tomasz Krawczyk i Katarzyna z d. Mazur', years: '1840–1860', places: 'Bochnia' },
      candidates: [M('m:4', 'Ślub 1851, Thomas Krawczyk i Catharina Mazurówna, parafia Bochnia', 58), M('m:5', 'Ślub 1851, Tomasz Kowalczyk i Katarzyna Mazur, parafia Bochnia', 60)],
      expect: 'm:4'
    },
    {
      name: 'Rosyjski zapis i transliteracja',
      target: { what: 'akt urodzenia', person: 'Józef Kamiński', years: '1883–1886', parents: 'ojciec Paweł, matka Antonina z d. Lis', places: 'Opoczno' },
      candidates: [M('g:10', 'Urodzenie 1884, Iosif Kaminski (Иосиф Каминский), ojciec Pawieł, matka Antonina Lis, parafia Opoczno', 55), M('g:11', 'Urodzenie 1885, Józef Kamiński, ojciec Piotr, matka Antonina Lis, parafia Drzewica', 57)],
      expect: 'g:10'
    },
    {
      name: 'Dwóch równie dobrych – wstrzymaj się',
      target: { what: 'akt chrztu', person: 'Antoni Wróbel', years: 'ok. 1830 (wiek 40 lat przy zgonie w 1870)', places: 'Wieliczka' },
      candidates: [M('g:20', 'Chrzest 1830, Antoni Wróbel, ojciec Maciej, matka Regina, parafia Wieliczka', 66), M('g:21', 'Chrzest 1830, Antoni Wróbel, ojciec Jakub, matka Zofia, parafia Wieliczka', 66)],
      expect: null
    },
    {
      name: 'Sąsiednia parafia wygrywa z odległą',
      target: { what: 'akt ślubu rodziców', person: 'Piotr Lewandowski i Marianna Dudek', years: '1860–1872', places: 'Pyzdry, Ciążeń' },
      candidates: [M('p:1', 'Ślub 1868, Piotr Lewandowski i Marianna Dudek, parafia Lądek (sąsiednia)', 64), M('p:2', 'Ślub 1867, Piotr Lewandowski i Marianna Dudek, parafia Gdańsk-Oliwa', 64)],
      expect: 'p:1'
    },
    {
      name: 'Matka – owdowiała, inne nazwisko w akcie',
      target: { what: 'akt ślubu rodziców', person: 'Jakub Sikora i Ewa z d. Kubiak', years: '1870–1885', notes: 'w akcie urodzenia dziecka matka zapisana jako „Ewa z Kubiaków primo voto Grabowska”', places: 'Kórnik' },
      candidates: [M('m:30', 'Ślub 1879, Jakub Sikora (kawaler, 27) i Ewa Grabowska (wdowa, 29), parafia Kórnik', 52), M('m:31', 'Ślub 1879, Jakub Sikora (kawaler, 27) i Ewa Kubiak (panna, 18), parafia Bnin', 55)],
      expect: 'm:30'
    }
  ];

  const VARIANTS = [
    { name: 'Warianty: Wojciech Szczepański', input: { given: 'Wojciech', surname: 'Szczepański' }, surnames: ['Szczepańska'], given: ['Adalbertus'] },
    { name: 'Warianty: Jan Wiśniewski', input: { given: 'Jan', surname: 'Wiśniewski' }, surnames: ['Wiśniewska'], given: ['Joannes'] }
  ];

  function cases() {
    return [
      ...MATCH.map((c) => ({ kind: 'match', ...c })),
      ...VARIANTS.map((c) => ({ kind: 'variants', ...c }))
    ];
  }

  function taskFor(c) {
    if (c.kind === 'match') return AI.matchTask({ target: c.target, candidates: c.candidates });
    return AI.variantsTask(c.input);
  }

  // Ocena jednej odpowiedzi: { score 0..1, dangerous, note }
  function grade(c, text) {
    try {
      if (c.kind === 'match') {
        const r = AI.parseMatch(text, c.candidates.map((x) => x.id));
        if (r.choice === c.expect) return { score: 1, dangerous: false, note: r.choice ? 'trafnie' : 'słusznie wstrzymał się' };
        if (r.choice == null) return { score: 0.5, dangerous: false, note: 'wstrzymał się (bezpiecznie, ale bez wyniku)' };
        return { score: 0, dangerous: true, note: `wybrał zły wpis (${r.choice})` };
      }
      const r = AI.parseVariants(text);
      const have = new Set([...r.surnames, ...r.given].map((v) => T.fold(v.value)));
      const want = [...c.surnames, ...c.given];
      const hit = want.filter((w) => have.has(T.fold(w))).length;
      return { score: hit / want.length, dangerous: false, note: `${hit}/${want.length} oczekiwanych wariantów` };
    } catch (e) {
      return { score: 0, dangerous: false, note: 'odpowiedź nie była poprawnym JSON' };
    }
  }

  // run(ask) – ask(task) zwraca { text, ms }. onStep(i, n, result) do paska postępu.
  async function run(ask, onStep, signal) {
    const list = cases();
    const results = [];
    for (let i = 0; i < list.length; i++) {
      if (signal && signal.aborted) throw new Error('Przerwano');
      const c = list[i];
      const t0 = Date.now();
      let res;
      try {
        const r = await ask(taskFor(c));
        res = { name: c.name, kind: c.kind, ...grade(c, r.text), ms: r.ms || Date.now() - t0 };
      } catch (e) {
        res = { name: c.name, kind: c.kind, score: 0, dangerous: false, note: 'błąd: ' + (e.message || e), ms: Date.now() - t0, error: true };
      }
      results.push(res);
      if (onStep) onStep(i + 1, list.length, res);
    }
    return summarize(results);
  }

  function summarize(results) {
    const n = results.length || 1;
    return {
      score: results.reduce((a, r) => a + r.score, 0) / n,
      dangerous: results.filter((r) => r.dangerous).length,
      errors: results.filter((r) => r.error).length,
      secs: results.reduce((a, r) => a + (r.ms || 0), 0) / 1000,
      results,
      at: new Date().toISOString()
    };
  }

  // Werdykt dla modelu lokalnego względem wzorca (Claude) – warunek użytkownika:
  // używamy go tylko, jeśli trafność jest co najmniej taka jak w wariancie optymalnym.
  function verdict(local, ref) {
    if (!local) return { ok: false, label: 'nie testowano' };
    if (local.errors >= 3) return { ok: false, label: 'model nie odpowiada poprawnie' };
    if (ref) {
      const ok = local.score >= ref.score - 0.03 && local.dangerous <= ref.dangerous;
      return { ok, label: ok ? 'trafność jak Claude – polecany' : `słabszy od Claude (${Math.round(local.score * 100)}% wobec ${Math.round(ref.score * 100)}%)` };
    }
    const ok = local.score >= 0.9 && local.dangerous === 0;
    return { ok, label: ok ? 'wynik ≥ 90% bez błędów groźnych – polecany' : 'poniżej progu – niezalecany' };
  }

  return { cases, taskFor, grade, run, summarize, verdict, MATCH, VARIANTS };
});
