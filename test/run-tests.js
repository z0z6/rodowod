'use strict';
// Testy logiki bez Electrona: node test/run-tests.js
// Próbki odpowiedzi serwisów (test/fixtures) pochodzą z projektu polish-archives-mcp (MIT).
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const T = require('../src/renderer/lib/text');
const V = require('../src/renderer/lib/variants');
const S = require('../src/renderer/lib/sources');
const SEARCH = require('../src/renderer/lib/search');
const TREE = require('../src/renderer/lib/tree');
const AI = require('../src/renderer/lib/ai-tasks');
const ASSIST = require('../src/renderer/lib/assistant');
const BENCH = require('../src/renderer/lib/benchmark');
const KRESY = require('../src/renderer/lib/kresy');

const fx = (n) => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');
let passed = 0, failed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// ── tekst ──
test('text: encje, znaczniki, fold', () => {
  assert.strictEqual(T.text('<b>Kraków</b>&nbsp;&amp;<br>okolice &#013;x'), 'Kraków &; okolice x');
  assert.strictEqual(T.text('<i>Jan</i> <b>Nowak</b> ( 28 lat )'), 'Jan Nowak (28 lat)');
  assert.strictEqual(T.fold('Łódź Żółć'), 'lodz zolc');
  assert.strictEqual(T.cap('jan KOWALSKI-nowak'), 'Jan Kowalski-Nowak');
});

// ── warianty ──
test('warianty nazwisk: formy żeńskie/męskie i dawna pisownia', () => {
  const v = V.surnameVariants('Kowalski').map((x) => x.value);
  assert(v.includes('Kowalska'));
  assert(v.includes('Kowalsky'));
  assert(V.surnameVariants('Nowakowa').some((x) => x.value === 'Nowak'));
  assert(V.surnameVariants('Szczepańska').some((x) => x.value === 'Szczepański'));
  assert(V.surnameVariants('Nowak').some((x) => x.value === 'Nowakówna'));
});
test('warianty imion: łacina, niemiecki, rosyjski', () => {
  const v = V.givenVariants('Wojciech').map((x) => x.value);
  assert(v.includes('Adalbertus') && v.includes('Adalbert'));
  const j = V.givenVariants('Joannes').map((x) => x.value);
  assert(j.includes('Jan') && j.includes('Иван'));
  assert.deepStrictEqual(V.givenVariants(''), []);
});
test('rozwinięcie zapytania o wybrane warianty', () => {
  const list = V.expandQuery({ surname: 'Kowalski', given: 'Jan' }, { surnames: ['Kowalska'], given: ['Joannes'] });
  assert.strictEqual(list.length, 4);
});

// ── Geneteka ──
test('Geneteka: urodzenia (Kraków Mariacki)', () => {
  const r = S.geneteka.parse(fx('gt_b_krakow_mariacki_kowalski_p1.json'), 'B', { region: '06mp' });
  assert.strictEqual(r.total, 60);
  assert.strictEqual(r.rows.length, 5);
  const first = r.rows[0];
  assert.strictEqual(first.title, 'Jan Paweł Kowalski');
  assert.strictEqual(first.year, 1856);
  assert.strictEqual(first.custodian, 'Archiwum Narodowe w Krakowie');
  assert.strictEqual(first.links[0].url, 'https://www.szukajwarchiwach.gov.pl/jednostka/-/jednostka/14604751');
  assert.strictEqual(first.key, 'geneteka:9340839');
  const second = r.rows[1];
  assert.strictEqual(second.date, '15.04.1850');
  assert.strictEqual(second.father, 'Ferdynand Kunrady');
  assert.strictEqual(second.mother, 'Honorata Kowalewska');
});
test('Geneteka: śluby z rodzicami i innymi nazwiskami', () => {
  const r = S.geneteka.parse(fx('gt_m_krakow_mariacki_kowalski.json'), 'M', {});
  assert.strictEqual(r.total, 27);
  const row = r.rows[1];
  assert.strictEqual(row.title, 'Franciszek Kowalski i Franciszka Kos');
  assert.strictEqual(row.persons[0].parents, 'Andrzej, Marianna Bila');
  assert(row.notes.includes('Inne nazwiska: Kosińska'));
  assert.strictEqual(row.date, '04.11.1860');
});
test('Geneteka: zgony, brak wyników, zła odpowiedź', () => {
  const d = S.geneteka.parse(fx('gt_d_krakow_mariacki_kowalski_exact.json'), 'D', {});
  assert(d.rows.length > 0 && d.rows.every((x) => x.type === 'D'));
  const none = S.geneteka.parse(fx('gt_b_krakow_mariacki_none.json'), 'B');
  assert.strictEqual(none.total, 0);
  assert.strictEqual(none.searched[0].rid, 8959);
  assert.throws(() => S.geneteka.parse('<html>przerwa</html>', 'B'), /stroną WWW/);
});
test('Geneteka: zapytanie jak ze strony', () => {
  const req = S.geneteka.request({ surname: 'Kowalski', given: 'Jan', yearFrom: 1850, exact: true }, { type: 'M', region: '06mp', page: 2 });
  const u = new URL(req.url);
  assert.strictEqual(u.searchParams.get('bdm'), 'S');
  assert.strictEqual(u.searchParams.get('rid'), 'S');
  assert.strictEqual(u.searchParams.get('start'), '50');
  assert.strictEqual(u.searchParams.get('exac'), '1');
  assert.strictEqual(req.headers['X-Requested-With'], 'XMLHttpRequest');
});
test('Geneteka: lista ksiąg i lata', () => {
  const c = S.geneteka.parseCoverage(fx('gt_registers_trimmed.html'));
  assert(c.length >= 10);
  assert(c.every((x) => ['B', 'M', 'D'].includes(x.k) && x.rid > 0));
  assert.deepStrictEqual(S.geneteka.yearSpans('1741-55,90,98,1810-1930'), [[1741, 1755], [1790, 1790], [1798, 1798], [1810, 1930]]);
  assert(S.geneteka.covers('1890-99,02-05', 1903));
  assert(!S.geneteka.covers('1890-99,02-05', 1901));
});

// ── Poznań Project ──
test('Poznań Project: wyniki ślubów', () => {
  const r = S.poznan.parse(fx('pp_kowalski_jan_1850_1855.html'));
  assert.strictEqual(r.exact, 37);
  assert(r.rows.length >= 5);
  const row = r.rows[0];
  assert.strictEqual(row.parish, 'Bądkowo');
  assert.strictEqual(row.year, 1850);
  assert.strictEqual(row.entry, '5');
  assert.strictEqual(row.persons[0].name, 'Jan Kowalski');
  assert.strictEqual(row.persons[0].age, '28');
  assert.strictEqual(row.persons[1].name, 'Marianna Sobczak');
  assert.strictEqual(row.custodian, 'Archiwum Państwowe (Włocławek)');
});
test('Poznań Project: za dużo / brak wyników, grupy imion', () => {
  assert(S.poznan.parse(fx('pp_kowalski_too_many.html')).tooMany);
  assert.strictEqual(S.poznan.parse(fx('pp_none.html')).rows.length, 0);
  const form = fx('pp_form_name_groups.html');
  const grooms = S.poznan.nameGroups(form, 'groom_firstname');
  assert(grooms.length > 40);
  assert.strictEqual(S.poznan.pickGroup(grooms, 'Wojciech').value, '1');
  assert.strictEqual(S.poznan.pickGroup(grooms, 'Adalbertus').value, '1');
  assert.strictEqual(S.poznan.pickGroup(S.poznan.nameGroups(form, 'bride_firstname'), 'Marianna').label, 'Maria(nna) / Marie');
});

// ── BaSIA ──
test('BaSIA: wpisy z sygnaturą i skanem', () => {
  const r = S.basia.parse(fx('basia_jan_kowalski_usc_births_1880_1885.html'));
  assert.strictEqual(r.total, 104);
  assert(r.truncated);
  const first = r.rows.find((x) => x.sourceId === '904873');
  assert.strictEqual(first.parish, 'Żerków');
  assert.strictEqual(first.type, 'B');
  assert.strictEqual(first.year, 1880);
  assert.strictEqual(first.father, 'Johann Kowalski');
  assert.strictEqual(first.title, 'Marianna Kowalski');
  assert.strictEqual(first.match, 95);
  assert.strictEqual(first.links[0].url, 'https://www.szukajwarchiwach.gov.pl/jednostka/-/jednostka/11962370#scan122');
  assert(/^https:\/\/www\.basia\.famula\.pl\/record\//.test(first.publicUrl));
  const notes = r.rows.find((x) => x.sourceId === '4153222');
  if (notes) assert(notes.notes.some((n) => /31\.01\.1880 Ostrzeszów/.test(n)));
});
test('BaSIA: obcięte wyniki i brak wyników', () => {
  const r = S.basia.parse(fx('basia_kowalski_truncated.html'));
  assert.strictEqual(r.total, 43684);
  assert(r.truncated);
  assert.strictEqual(S.basia.parse(fx('basia_none.html')).rows.length, 0);
  assert.throws(() => S.basia.parse('<html>coś innego</html>'), /serwis mógł się zmienić/);
});
test('BaSIA: formularz z dwiema osobami', () => {
  const req = S.basia.request({ surname: 'Kowalski', given: 'Jan', surname2: 'Nowak', types: ['M'], yearFrom: 1850, yearTo: 1860 }, { similarity: 80, today: new Date('2026-12-05') });
  assert.strictEqual(req.form.p_count, '2');
  assert.strictEqual(req.form.type_record, 'b');
  assert.strictEqual(req.form.lname1, 'Nowak');
  assert.strictEqual(req.form.sim0, '80');
  assert.strictEqual(req.form.dateto, '2026-12-05');
});

// ── koordynator ──
test('plan: regiony × akty + Poznań tylko dla ślubów w XIX w.', () => {
  const t = SEARCH.plan({ surname: 'Kowalski', types: ['B', 'M'], regions: ['06mp', '15wp'], sources: { geneteka: true, poznan: true, basia: true } });
  assert.strictEqual(t.filter((x) => x.source === 'geneteka').length, 4);
  assert.strictEqual(t.filter((x) => x.source === 'poznan').length, 1);
  assert.strictEqual(t.filter((x) => x.source === 'basia').length, 1);
  const t2 = SEARCH.plan({ surname: 'Kowalski', types: ['B'], regions: ['06mp'], yearFrom: 1910, sources: { geneteka: true, poznan: true, basia: false } });
  assert.strictEqual(t2.filter((x) => x.source === 'poznan').length, 0);
});
test('wyszukiwanie end-to-end z atrapą sieci', async () => {
  const seen = [];
  const http = async (req) => {
    seen.push(req);
    const u = new URL(req.url);
    if (u.hostname.startsWith('geneteka')) return { status: 200, text: fx({ B: 'gt_b_krakow_mariacki_kowalski_p1.json', S: 'gt_m_krakow_mariacki_kowalski.json', D: 'gt_d_krakow_mariacki_kowalski_exact.json' }[u.searchParams.get('bdm')]) };
    if (u.hostname.startsWith('poznan')) return { status: 200, text: req.method === 'POST' ? fx('pp_kowalski_jan_1850_1855.html') : fx('pp_form_name_groups.html') };
    if (u.hostname.includes('basia')) return { status: 200, text: fx('basia_jan_kowalski_usc_births_1880_1885.html') };
    return { status: 404, text: '' };
  };
  const s = new SEARCH.Search({ http, settings: { maxPages: 1 } });
  s.queue.scale = 0.001; // bez czekania w teście
  const snap = await s.run({ surname: 'Kowalski', given: 'Jan', types: ['B', 'M', 'D'], regions: ['06mp'], sources: { geneteka: true, poznan: true, basia: true } });
  assert(snap.done);
  assert(snap.tasks.every((t) => t.status === 'done'), JSON.stringify(snap.tasks.map((t) => [t.label, t.status, t.message])));
  const bySrc = (id) => snap.results.filter((r) => r.source === id).length;
  assert(bySrc('geneteka') > 5 && bySrc('poznan') >= 5 && bySrc('basia') >= 4);
  const pp = seen.find((r) => r.method === 'POST' && r.url.includes('getresults'));
  assert.strictEqual(pp.form.groom_firstname, '25'); // Jan → Joannes / Jan / Johann
  assert.strictEqual(pp.form.groom_lastname, 'Kowalski');
  const sorted = SEARCH.sortResults(snap.results, snap.query, 'score');
  assert(/Jan/.test(sorted[0].title));
  const csv = SEARCH.toCsv(sorted.slice(0, 3));
  assert(csv.startsWith('﻿Źródło;'));
});
test('kolejka: odstęp między zapytaniami do jednego serwisu', async () => {
  const q = new SEARCH.HostQueue(1);
  const t0 = Date.now();
  const times = [];
  await Promise.all([1, 2, 3].map(() => q.run('a', 60, async () => times.push(Date.now() - t0))));
  assert(times[2] >= 110, 'zapytania powinny być rozłożone w czasie: ' + times);
});
test('błąd serwisu nie zatrzymuje innych baz', async () => {
  const http = async (req) => (req.url.includes('basia') ? { status: 200, text: fx('basia_none.html') } : { status: 503, text: '' });
  const s = new SEARCH.Search({ http, settings: { maxPages: 1 } });
  s.queue.scale = 0.001;
  const snap = await s.run({ surname: 'X', types: ['B'], regions: ['06mp'], sources: { geneteka: true, poznan: false, basia: true } });
  assert.strictEqual(snap.tasks.find((t) => t.source === 'geneteka').status, 'error');
  assert.strictEqual(snap.tasks.find((t) => t.source === 'basia').status, 'done');
});

// ── drzewo ──
test('drzewo: osoba z wpisu, rodzice, przodkowie, GEDCOM', () => {
  const r = S.geneteka.parse(fx('gt_b_krakow_mariacki_kowalski_p1.json'), 'B', {}).rows[1];
  const P = {};
  const child = TREE.person(TREE.fromRecord(r, 'child'));
  P[child.id] = child;
  assert.strictEqual(child.birth.date, '15.04.1850');
  assert.strictEqual(child.sex, 'F');
  const par = TREE.parentsFromRecord(r, 'child');
  assert.deepStrictEqual([par.father.given, par.father.surname, par.mother.surname], ['Ferdynand', 'Kunrady', 'Kowalewska']);
  const f = TREE.person({ ...par.father, sex: 'M' }); P[f.id] = f; TREE.link(P, child.id, f.id);
  const m = TREE.person({ ...par.mother, sex: 'F' }); P[m.id] = m; TREE.link(P, child.id, m.id);
  TREE.marry(P, f.id, m.id, { date: '1849', place: 'Kraków' });
  const gens = TREE.ancestors(P, child.id, 3);
  assert.strictEqual(gens[1][0].id, f.id);
  assert.strictEqual(gens[1][1].id, m.id);
  assert.strictEqual(gens[2].length, 4);
  const ged = TREE.toGedcom(P, { version: '1.0.0' });
  assert(ged.includes('1 NAME Ludwika Honorata /Kunrady/'));
  assert(ged.includes('2 DATE 15 APR 1850'));
  assert((ged.match(/0 @F\d+@ FAM/g) || []).length === 1);
  assert(ged.includes('1 MARR'));
  assert(ged.trim().endsWith('0 TRLR'));
  assert.strictEqual(TREE.similar(P, 'Ferdynand', 'Kunrady').length, 1);
  TREE.remove(P, f.id);
  assert.strictEqual(P[child.id].fatherId, null);
});
test('drzewo: rodzice z wpisu ślubu (Poznań)', () => {
  const r = S.poznan.parse(fx('pp_kowalski_jan_1850_1855.html')).rows[0];
  const par = TREE.parentsFromRecord(r, 'groom');
  assert.strictEqual(par.father.given, 'Łukasz');
  assert(par.father.deceased);
  assert.strictEqual(par.mother.surname, 'Wyżykowska');
  const g = TREE.fromRecord(r, 'groom');
  assert.strictEqual(g.birth.date, 'ok. 1822');
  assert.strictEqual(TREE.gedDate('ok. 1822'), 'ABT 1822');
});

// ── Claude ──
test('Claude: odczyt odpowiedzi JSON i normalizacja', () => {
  const v = AI.parseVariants('Oto warianty:\n```json\n{"surnames":[{"value":"Kowalsky","note":"niem."},"Kowalska"],"given":[{"value":"Joannes","note":"łac."}],"tips":"Sprawdź też Kowalewski."}\n```');
  assert.strictEqual(v.surnames.length, 2);
  assert.strictEqual(v.surnames[1].value, 'Kowalska');
  const t = AI.parseTranscription('{"language":"łacina","type":"B","year":"1850","persons":[{"role":"dziecko","given":"Joannes","surname":"Kowalski"}],"confidence":1.7}');
  assert.strictEqual(t.year, 1850);
  assert.strictEqual(t.confidence, 1);
  const r = AI.parseResearch('```json\n{"summary":"x","searches":[{"who":"Jan","query":{"surname":"Kowalski","types":["B","X"],"yearFrom":"1820"}}]}\n```');
  assert.deepStrictEqual(r.searches[0].query.types, ['B']);
  assert.strictEqual(r.searches[0].query.yearFrom, 1820);
  assert.throws(() => AI.extractJson('brak'), /JSON/);
  assert(AI.variantsTask({ surname: 'Kowalski' }).prompt.includes('Kowalski'));
});


// ── asystent przodków ──
test('asystent: podobieństwo imion i nazwisk', () => {
  assert.strictEqual(ASSIST.surnameSim('Mazur', 'Mazurówna'), 0.85);
  assert.strictEqual(ASSIST.surnameSim('Kubiak', 'Ewa z Kubiaków primo voto Grabowska') > 0, true);
  assert.strictEqual(ASSIST.surnameSim('Kowalski', 'Nowak'), 0);
  assert.strictEqual(ASSIST.surnameSim('Kowalczyk', 'Kowalski'), 0);
  assert.strictEqual(ASSIST.surnameSim('Kowal', 'Kowalski'), 0);
  assert.strictEqual(ASSIST.surnameSim('Kowalski', 'Kowalska'), 0.85);
  assert.strictEqual(ASSIST.surnameSim('Nowak', 'Nowakówna'), 0.85);
  assert(ASSIST.surnameSim('Kowalska', 'z Kowalskich') > 0);
  assert(ASSIST.surnameSim('Woyciechowski', 'Wojciechowski') >= 0.7);
  assert.strictEqual(ASSIST.givenSim('Wojciech', 'Adalbertus'), 0.9);
  assert.strictEqual(ASSIST.givenSim('Józef', 'Józefa'), 0);
  assert.strictEqual(ASSIST.givenSim('Jan', 'Jan Paweł'), 1);
  assert.strictEqual(ASSIST.givenSim('Paweł', 'Jan Paweł'), 0.85);
});
test('asystent: punktacja odrzuca niemożliwe lata i złe imię', () => {
  const r = S.poznan.parse(fx('pp_kowalski_jan_1850_1855.html')).rows[0];
  const ok = ASSIST.scoreCandidate(r, { role: 'groom', given: 'Jan', surname: 'Kowalski', yearFrom: 1830, yearTo: 1852, places: ['Bądkowo'], spouse: { role: 'bride', given: 'Marianna', surname: 'Sobczak' } });
  assert(ok.score >= 90, JSON.stringify(ok));
  assert.strictEqual(ASSIST.scoreCandidate(r, { role: 'groom', given: 'Jan', surname: 'Kowalski', yearFrom: 1880, yearTo: 1890 }).score, 0);
  assert.strictEqual(ASSIST.scoreCandidate(r, { role: 'groom', given: 'Piotr', surname: 'Kowalski' }).score, 0);
  const wrongBride = ASSIST.scoreCandidate(r, { role: 'groom', given: 'Jan', surname: 'Kowalski', yearFrom: 1830, yearTo: 1852, spouse: { role: 'bride', given: 'Marianna', surname: 'Sadowska' } });
  assert(wrongBride.score < ok.score - 20);
});
function mockHttp(req) {
  const u = new URL(req.url);
  if (u.hostname.startsWith('geneteka')) return { status: 200, text: fx({ B: 'gt_b_krakow_mariacki_kowalski_p1.json', S: 'gt_m_krakow_mariacki_kowalski.json', D: 'gt_d_krakow_mariacki_kowalski_exact.json' }[u.searchParams.get('bdm')]) };
  if (u.hostname.startsWith('poznan')) return { status: 200, text: req.method === 'POST' ? fx('pp_kowalski_jan_1850_1855.html') : fx('pp_form_name_groups.html') };
  return { status: 200, text: fx('basia_none.html') };
}
test('asystent: ślub rodziców → pewne dopasowanie przyjęte automatycznie, dziadkowie z aktu', async () => {
  const P = {};
  const child = TREE.person({ given: 'Józef', surname: 'Kowalski', sex: 'M', birth: { date: '1852', place: 'Bądkowo' } }); P[child.id] = child;
  const f = TREE.person({ given: 'Jan', surname: 'Kowalski', sex: 'M' }); P[f.id] = f;
  const m = TREE.person({ given: 'Marianna', surname: 'Sobczak', sex: 'F' }); P[m.id] = m;
  child.fatherId = f.id; child.motherId = m.id;
  const st = ASSIST.emptyState();
  st.rootIds = [child.id];
  st.done['birth:' + child.id] = { result: 'skip' }; // akt dziecka już mamy
  st.settings.autoFromGen = 1;
  st.regions = ['06mp'];
  const a = new ASSIST.Assistant({ http: async (r) => mockHttp(r), ai: null, persons: P, state: st });
  a.searcher.queue.scale = 0.0005;
  await a.run();
  const pr = st.proposals.find((x) => x.step === 'marriage');
  assert(pr, 'brak propozycji ślubu: ' + JSON.stringify(st.log.slice(0, 5)));
  assert.strictEqual(pr.status, 'accepted');
  assert.strictEqual(pr.acceptedBy, 'auto');
  assert.strictEqual(P[f.id].estBirth, 1822);
  assert.strictEqual(P[m.id].estBirth, 1834);
  assert.strictEqual(P[P[f.id].fatherId].given, 'Łukasz');
  assert.strictEqual(P[P[f.id].motherId].surname, 'Wyżykowska');
  assert.strictEqual(P[P[m.id].fatherId].given, 'Wojciech');
  assert((P[f.id].spouses || []).some((s) => s.id === m.id && /1850/.test(s.date)));
  // cofnięcie automatycznej decyzji usuwa dodanych przodków
  a.reject(pr.id);
  assert.strictEqual(P[f.id].fatherId, undefined === P[f.id].fatherId ? undefined : null);
  assert(!Object.values(P).some((p) => p.given === 'Łukasz'));
  assert(st.rejected[pr.choice]);
});
test('asystent: pokolenie pradziadków zawsze czeka na decyzję użytkownika', async () => {
  const P = {};
  const g = TREE.person({ given: 'Józef', surname: 'Kowalski', sex: 'M', birth: { date: '1852', place: 'Bądkowo' } }); P[g.id] = g;
  const f = TREE.person({ given: 'Jan', surname: 'Kowalski', sex: 'M' }); P[f.id] = f;
  const m = TREE.person({ given: 'Marianna', surname: 'Sobczak', sex: 'F' }); P[m.id] = m;
  g.fatherId = f.id; g.motherId = m.id;
  const st = ASSIST.emptyState();
  st.rootIds = [g.id];
  st.settings.autoFromGen = 2;
  st.done['birth:' + g.id] = { result: 'skip' };
  const a = new ASSIST.Assistant({ http: async (r) => mockHttp(r), ai: null, persons: P, state: st, searchSettings: { regions: ['06mp'] } });
  a.searcher.queue.scale = 0.0005;
  await a.run();
  const pr = st.proposals.find((x) => x.step === 'marriage');
  assert.strictEqual(pr.status, 'pending');
  assert.strictEqual(st.status, 'waiting');
  assert(!P[f.id].fatherId, 'oczekująca propozycja nie może zmieniać drzewa');
  a.accept(pr.id);
  assert.strictEqual(P[P[f.id].fatherId].given, 'Łukasz');
});
test('asystent: urodzenie po 1926 – informacja o USC zamiast szukania', async () => {
  const P = {};
  const g = TREE.person({ given: 'Anna', surname: 'Nowak', sex: 'F', birth: { date: '1931' } }); P[g.id] = g;
  const st = ASSIST.emptyState(); st.rootIds = [g.id];
  let calls = 0;
  const a = new ASSIST.Assistant({ http: async () => { calls++; return { status: 200, text: '' }; }, persons: P, state: st });
  await a.run();
  assert.strictEqual(calls, 0);
  assert(st.log.some((l) => /USC/.test(l.text)));
  assert.strictEqual(st.status, 'finished');
});
test('asystent: niejednoznaczne → AI wybiera, wynik czeka na potwierdzenie', async () => {
  const P = {};
  const c = TREE.person({ given: 'Józef', surname: 'Kowalski', sex: 'M', birth: { date: '1852' } }); P[c.id] = c;
  const f = TREE.person({ given: 'Jan', surname: 'Kowalski', sex: 'M' }); P[f.id] = f;
  const m = TREE.person({ given: 'Marianna', surname: 'S', sex: 'F' }); P[m.id] = m; // za mało danych → niejednoznaczne
  c.fatherId = f.id; c.motherId = m.id;
  const st = ASSIST.emptyState(); st.rootIds = [c.id]; st.done['birth:' + c.id] = { result: 'skip' };
  let asked = null;
  const ai = async (task) => { asked = task; const id = /id=(poznan:[^ |]+)/.exec(task.prompt)[1]; return { text: JSON.stringify({ choice: id, confidence: 0.8, reason: 'test' }) }; };
  const a = new ASSIST.Assistant({ http: async (r) => mockHttp(r), ai, persons: P, state: st, searchSettings: { regions: ['06mp'] } });
  a.searcher.queue.scale = 0.0005;
  await a.run();
  const pr = st.proposals.find((x) => x.step === 'marriage');
  assert(pr && asked, 'AI powinno zostać zapytane');
  assert.strictEqual(pr.decidedBy, 'ai');
  assert.strictEqual(pr.status, 'pending');
});

// ── Test trafności ──
test('test trafności: idealny model ma 100%, zgadujący ma błędy groźne', async () => {
  const perfect = async (task) => {
    const c = BENCH.cases().find((x) => BENCH.taskFor(x).prompt === task.prompt);
    if (c.kind === 'match') return { text: JSON.stringify({ choice: c.expect, confidence: 0.9 }), ms: 5 };
    return { text: JSON.stringify({ surnames: c.surnames.map((v) => ({ value: v })), given: c.given.map((v) => ({ value: v })) }), ms: 5 };
  };
  const good = await BENCH.run(perfect);
  assert.strictEqual(good.score, 1);
  assert.strictEqual(good.dangerous, 0);
  const guesser = async (task) => {
    const m = /id=([^ |]+)/.exec(task.prompt);
    return { text: JSON.stringify(m ? { choice: m[1], confidence: 0.9 } : { surnames: [], given: [] }), ms: 5 };
  };
  const bad = await BENCH.run(guesser);
  assert(bad.dangerous >= 3 && bad.score < 0.7);
  assert(!BENCH.verdict(bad, good).ok);
  assert(BENCH.verdict(good, good).ok);
  assert(BENCH.verdict({ score: 0.93, dangerous: 0, errors: 0 }, null).ok);
});

// ── DES (listy strat I wojny i inne projekty) – próbki ODTWORZONE z opisu układu strony ──
test('DES: lista wyników, typ wojskowy vs inny, brak wyników', () => {
  const r = S.des.parse(fx('des_list_reconstructed.html'));
  assert.strictEqual(r.total, 3);
  assert.strictEqual(r.rows.length, 3);
  assert.strictEqual(r.rows[0].key, 'des:f6c82ac2-652c-11ef-b615-0242ac104001');
  assert.strictEqual(r.rows[0].title, 'Mikolaj Rutkowski');
  assert.strictEqual(r.rows[0].type, 'W');
  assert.strictEqual(r.rows[1].type, 'W');
  assert.strictEqual(r.rows[2].type, 'O');
  assert.strictEqual(r.rows[0].publicUrl, 'https://des.genealogy.net/search/uuid/f6c82ac2-652c-11ef-b615-0242ac104001');
  assert.strictEqual(S.des.parse(fx('des_none_reconstructed.html')).rows.length, 0);
  assert.throws(() => S.des.parse('<html><p>Wartungsarbeiten</p></html>'), /DES/);
  const req = S.des.request({ surname: 'Rutkowski', given: 'Mikołaj' });
  assert(req.url.startsWith('https://des.genealogy.net/search/allProjects?search=Search&lastname=Rutkowski&firstname=Miko%C5%82aj'));
});
test('DES: szczegóły rekordu po polsku, skan strony listy, do drzewa', () => {
  const rec = S.des.parse(fx('des_list_reconstructed.html')).rows[0];
  S.des.parseDetail(fx('des_detail_reconstructed.html'), rec);
  const f = Object.fromEntries(rec.details.map((x) => [x.label, x.value]));
  assert.strictEqual(f['Miejscowość rodzinna'], 'Smychów');
  assert.strictEqual(f['Rok urodzenia'], '1896');
  assert.strictEqual(f['Los'], 'w niewoli (kriegsgef.)');
  assert.strictEqual(f['Strona'], '686_08');
  assert.strictEqual(rec.birthYear, 1896);
  assert.strictEqual(rec.place, 'Smychów, Dabrowa, Galizien');
  assert.strictEqual(rec.links[0].url, 'https://files.genealogy.net/verlustlisten/oesterreich/686/VL_19180618_686_008.jpg');
  const p = TREE.fromRecord(rec, 'person');
  assert.strictEqual(p.birth.date, '1896');
  assert.strictEqual(p.sex, 'M');
  assert(TREE.toGedcom({ a: TREE.person({ ...p, id: 'a' }) }).includes('1 SOUR DES (CompGen)'));
});
test('DES: w planie wyszukiwania i w koordynatorze', async () => {
  const t = SEARCH.plan({ surname: 'Rutkowski', types: ['B'], regions: ['06mp'], sources: { geneteka: false, poznan: false, basia: false, des: true } });
  assert.strictEqual(t.length, 1);
  const s = new SEARCH.Search({ http: async (req) => ({ status: 200, text: req.url.includes('/uuid/') ? fx('des_detail_reconstructed.html') : fx('des_list_reconstructed.html') }), settings: {} });
  s.queue.scale = 0.001;
  const snap = await s.run({ surname: 'Rutkowski', types: ['B'], sources: { des: true } });
  assert.strictEqual(snap.results.length, 3);
  const rec = await s.details(snap.results[0]);
  assert(rec.details.length > 10);
});

test('Kresy: rozpoznawanie miejscowości i regionów', () => {
  const r = (t) => (KRESY.detect(t) || {}).id;
  assert.strictEqual(r('Lwów'), 'galicja');
  assert.strictEqual(r('par. rz.-kat. Złoczów, pow. złoczowski'), 'galicja');
  assert.strictEqual(r('Łuck'), 'wolyn');
  assert.strictEqual(r('Kosów Poleski'), 'polesie');
  assert.strictEqual(r('Wilno'), 'wilno');
  assert.strictEqual(r('Grodno'), 'nowogrodek');
  assert.strictEqual(r('Żytomierz'), 'podole');
  assert.strictEqual(KRESY.detect('21uk').country, 'Ukraina');
  for (const pl of ['Warszawa', 'Brody', 'Ostrowiec Świętokrzyski', 'Brześć Kujawski', 'Kraków', 'Turka', 'Dolina', '']) assert.strictEqual(KRESY.detect(pl), null, pl);
  assert(KRESY.forPerson({ birth: { place: 'Tarnopol' }, death: { place: '' } }));
  assert(KRESY.forRecord({ region: '22br', place: 'Nowa Mysz' }));
});
test('Kresy: podpowiedź archiwów zależy od regionu i roku', () => {
  const t = (place, year) => KRESY.advise(KRESY.detect(place), { year }).steps.map((s) => s.title).join(' | ');
  assert(/AGAD/.test(t('Tarnopol', 1880)) && !/Urząd Stanu Cywilnego/.test(t('Tarnopol', 1880)));
  assert(!/AGAD/.test(t('Tarnopol', 1925)) && /Urząd Stanu Cywilnego/.test(t('Tarnopol', 1925)));
  assert(/Żytomierz/.test(t('Równe', 1890)));
  assert(/Litewskie/.test(t('Wilno', 1890)) && !/Urząd Stanu/.test(t('Wilno', 1925)));
  assert(/Grodnie/.test(t('Lida', 1900)));
  const all = KRESY.advise(KRESY.detect('Kowel'), {}).steps;
  assert(all.every((s) => s.links.every((l) => /^https:\/\//.test(l.url))));
});
test('Kresy: szkic wniosku do USC', () => {
  const w = KRESY.requestText({ type: 'M', given: 'Jan', surname: 'Kowalski', spouse: 'Anna Nowak', yearFrom: 1921, yearTo: 1923, place: 'Łuck', applicant: { name: 'Ewa Kowalska', relation: 'wnuczką' } });
  assert(w.includes('AKTU MAŁŻEŃSTWA') && w.includes('Jan Kowalski i Anna Nowak') && w.includes('między 1921 a 1923 r.') && w.includes('Jestem wnuczką'));
  assert(/miejscowość: Łuck\.\n/.test(w));
  assert(w.includes('Sekcja Ksiąg Zabużańskich'));
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log('  ✓ ' + name); } catch (e) { failed++; console.log('  ✗ ' + name + '\n    ' + (e.stack || e).toString().split('\n').slice(0, 3).join('\n    ')); }
  }
  console.log(`\n${passed} zaliczonych, ${failed} niezaliczonych`);
  process.exit(failed ? 1 : 0);
})();
