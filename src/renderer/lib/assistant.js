'use strict';
// Asystent przodków: pokolenie po pokoleniu szuka aktów i proponuje kolejnych przodków.
//
//  krok „birth”    – akt urodzenia/chrztu osoby → imiona rodziców (ojciec, matka z nazwiskiem panieńskim)
//  krok „marriage” – ślub rodziców (przed urodzeniem dziecka) → wiek nowożeńców i ICH rodzice
//
// Każdego kandydata punktuje kod (imiona z wariantami, lata, rodzice, małżonek, parafia).
// AI rozstrzyga tylko przypadki niejednoznaczne – i może nie wybrać nikogo. Pewne dopasowania
// mogą być przyjmowane automatycznie (od pokolenia pradziadków wzwyż, z możliwością cofnięcia),
// pozostałe czekają na decyzję użytkownika. Oczekujące propozycje NIE zmieniają drzewa.
(function (root, factory) {
  const R = root.Rodowod || {};
  const mod = factory(R.text || require('./text'), R.variants || require('./variants'), R.search || require('./search'), R.tree || require('./tree'), R.ai || require('./ai-tasks'));
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.Rodowod = root.Rodowod || {}).assistant = mod;
})(typeof self !== 'undefined' ? self : this, function (T, V, SEARCH, TREE, AI) {
  const LAST_INDEXED_BIRTH = 1926; // akty urodzenia młodsze niż 100 lat są w USC, nie w archiwach i indeksach

  // ───────────── podobieństwo imion i nazwisk ─────────────
  function lev(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length;
    if (!m || !n) return m || n;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  const SUFFIX = /(owna|owa|skich|ckich|dzkich|ich|ych|ow|ska|ski|cka|cki|dzka|dzki|sky|na|ny|a|i|y)$/;
  const stem = (s) => T.fold(s).replace(/[^a-z]/g, '').replace(SUFFIX, '');
  // klasa końcówki: przymiotnikowa (-ski/-ska, „z Kowalskich”), żeńska od rzeczownika (-owa/-ówna, „z Nowaków”), brak
  const sufClass = (s) => { const m = SUFFIX.exec(T.fold(s).replace(/[^a-z]/g, '')); const x = m ? m[1] : ''; return /sk|ck|dzk|^sky$/.test(x) ? 'adj' : /^(owna|owa|ow)$/.test(x) ? 'noun' : x === 'ich' || x === 'ych' ? 'adj' : ''; };
  // Kowalski ↔ Kowalska ↔ z Kowalskich – tak; Nowak ↔ Nowakowa ↔ Nowakówna – tak; Kowal ↔ Kowalski – nie
  const sameFamily = (a, b) => { const ca = sufClass(a), cb = sufClass(b); return ca === cb || (ca === 'noun' && !cb) || (cb === 'noun' && !ca); };
  function surnameSim(a, b) {
    const x = T.fold(a).replace(/[^a-z ]/g, '').trim(), y = T.fold(b).replace(/[^a-z ]/g, '').trim();
    if (!x || !y) return null;
    if (x === y) return 1;
    // „Ewa z Kubiaków primo voto Grabowska” – dowolne słowo zapisu
    const yw = y.split(' '), xw = x.split(' ');
    if (yw.includes(x) || xw.includes(y)) return 0.95;
    const sx = stem(x), sy = stem(y);
    if (sx && sx === sy && sameFamily(x, y)) return 0.85;
    if (yw.some((w) => stem(w) === sx && sx.length > 2 && sameFamily(x, w))) return 0.8;
    const fam = sameFamily(x, y);
    const a1 = fam ? sx || x : x, b1 = fam ? sy || y : y;
    const d = lev(a1, b1);
    if (d <= 1 && Math.min(a1.length, b1.length) >= 4) return 0.7; // Woyciechowski / Wojciechowski
    if (d <= 2 && Math.min(a1.length, b1.length) >= 7 && a1[0] === b1[0]) return 0.5;
    return 0;
  }
  function givenSim(a, b) {
    const x = T.fold(String(a || '').trim().split(/\s+/)[0]), y = T.fold(String(b || '').trim().split(/\s+/)[0]);
    if (!x || !y) return null;
    if (x === y) return 1;
    const vars = V.givenVariants(x).map((v) => T.fold(v.value));
    if (vars.includes(y)) return 0.9;
    // inne imię z listy imion w akcie („Jan Paweł”)
    if (T.fold(b).split(/\s+/).includes(x) || T.fold(a).split(/\s+/).includes(y)) return 0.85;
    if (x.slice(0, -1) === y || y.slice(0, -1) === x) return 0; // Józef / Józefa – inna płeć
    if (lev(x, y) <= 1 && x.length > 4) return 0.6;
    return 0;
  }

  // ───────────── punktacja kandydata ─────────────
  // exp: { role, given, surname, yearFrom, yearTo, father:{given}, mother:{given, surname}, spouse:{given, surname, role}, places:[...] }
  function personIn(rec, role) { return (rec.persons || []).find((p) => p.role === role) || null; }
  function scoreCandidate(rec, exp) {
    const reasons = [];
    let got = 0, possible = 0;
    const add = (w, sim, label) => {
      if (sim == null) return;
      possible += w;
      if (sim > 0) { got += w * sim; reasons.push(`${label} ✓${sim < 0.9 ? ' (wariant)' : ''}`); } else { got -= w; reasons.push(`${label} ✗`); }
    };
    const p = personIn(rec, exp.role) || (exp.role === 'child' ? personIn(rec, 'person') : null);
    if (!p) return { score: 0, reasons: ['brak osoby w tej roli'] };
    const ss = surnameSim(exp.surname, p.surname || rec.surname);
    if (!ss) return { score: 0, reasons: ['nazwisko się nie zgadza'] };
    add(25, ss, 'nazwisko');
    if (exp.given) {
      const gs = givenSim(exp.given, p.given);
      if (gs === 0) return { score: 0, reasons: ['imię się nie zgadza'] };
      add(20, gs, 'imię');
    }
    if (rec.year && (exp.yearFrom || exp.yearTo)) {
      const from = exp.yearFrom || -9999, to = exp.yearTo || 9999;
      const d = rec.year < from ? from - rec.year : rec.year > to ? rec.year - to : 0;
      if (d > 10) return { score: 0, reasons: [`rok ${rec.year} poza możliwym zakresem`] };
      possible += 15;
      if (d === 0) { got += 15; reasons.push(`rok ${rec.year} ✓`); } else if (d <= 2) { got += 8; reasons.push(`rok ${rec.year} (±${d})`); } else if (d <= 5) { reasons.push(`rok ${rec.year} – odstaje o ${d}`); } else { got -= 15; reasons.push(`rok ${rec.year} – odstaje o ${d} ✗`); }
    }
    // rodzice osoby z aktu
    if (exp.father && exp.father.given) {
      let fg = null;
      if (exp.role === 'child' || exp.role === 'deceased' || exp.role === 'person') fg = rec.father ? givenSim(exp.father.given, TREE.splitName(rec.father, '').given || rec.father) : null;
      else { const par = TREE.parentsFromRecord(rec, exp.role); fg = par.father ? givenSim(exp.father.given, par.father.given) : null; }
      add(15, fg, 'imię ojca');
    }
    if (exp.mother && (exp.mother.given || exp.mother.surname)) {
      let mg = null, ms = null;
      if (exp.role === 'child' || exp.role === 'deceased' || exp.role === 'person') {
        if (rec.mother) { const mm = TREE.splitName(rec.mother, '') || {}; mg = exp.mother.given ? givenSim(exp.mother.given, mm.given) : null; ms = exp.mother.surname && mm.surname ? surnameSim(exp.mother.surname, rec.mother) : null; }
      } else {
        const par = TREE.parentsFromRecord(rec, exp.role);
        if (par.mother) { mg = exp.mother.given ? givenSim(exp.mother.given, par.mother.given) : null; ms = exp.mother.surname && par.mother.surname ? surnameSim(exp.mother.surname, `${par.mother.given} ${par.mother.surname}`) : null; }
      }
      add(8, mg, 'imię matki');
      add(12, ms, 'nazwisko matki');
    }
    if (exp.spouse) {
      const sp = personIn(rec, exp.spouse.role);
      if (sp) {
        add(12, exp.spouse.given ? givenSim(exp.spouse.given, sp.given) : null, 'imię małżonka');
        add(12, exp.spouse.surname ? surnameSim(exp.spouse.surname, sp.name || sp.surname) : null, 'nazwisko małżonka');
      }
    }
    if (exp.places && exp.places.length) {
      const here = [rec.parish, rec.place].filter(Boolean).map((x) => T.fold(x));
      const near = exp.places.map((x) => T.fold(x)).filter(Boolean);
      const same = here.some((h) => near.some((n) => h.includes(n) || n.includes(h)));
      possible += 10;
      if (same) { got += 10; reasons.push('ta sama parafia ✓'); } else reasons.push('inna parafia');
    }
    const score = possible ? Math.max(0, Math.min(100, Math.round((100 * got) / possible))) : 0;
    return { score, reasons };
  }

  const describe = (r) => [TREE && r.type === 'M' ? 'Ślub' : r.type === 'B' ? 'Urodzenie/chrzest' : r.type === 'D' ? 'Zgon' : 'Wpis', r.year, r.title,
    r.type !== 'M' && r.father ? 'ojciec ' + r.father : '', r.type !== 'M' && r.mother ? 'matka ' + r.mother : '',
    ...(r.type === 'M' ? (r.persons || []).map((p) => `${p.name}${p.age ? ' (' + p.age + ' l.)' : ''}${p.parents ? ', rodzice: ' + p.parents : ''}`) : []),
    r.parish ? 'parafia ' + r.parish : ''].filter(Boolean).join(', ');

  // ───────────── stan i decyzje ─────────────
  function emptyState() {
    return { rootIds: [], status: 'idle', done: {}, proposals: [], rejected: {}, log: [], regions: [], settings: { maxGenerations: 8, autoAccept: true, autoFromGen: 2, useAi: true, strong: 80, margin: 15 } };
  }

  class Assistant {
    constructor({ http, ai, persons, state, searchSettings, onUpdate, aiAllowed }) {
      this.persons = persons; // obiekt drzewa (modyfikowany w miejscu przy przyjęciu propozycji)
      this.s = state || emptyState();
      this.ai = ai; // async (task) => { text } albo null
      this.aiAllowed = aiAllowed || (() => true);
      this.onUpdate = onUpdate || (() => {});
      this.searchSettings = searchSettings || {};
      this.searcher = new SEARCH.Search({ http, settings: { maxPages: 2, ...this.searchSettings } });
      this.cancelled = false;
    }

    log(text, kind) { this.s.log.unshift({ at: new Date().toISOString(), text, kind: kind || 'info' }); this.s.log = this.s.log.slice(0, 300); this.onUpdate(); }

    // pokolenie osoby względem korzeni (dziadkowie = 0)
    generations() {
      const gen = {};
      const walk = (id, g) => {
        const p = this.persons[id];
        if (!p || (gen[id] != null && gen[id] <= g)) return;
        gen[id] = g;
        if (p.fatherId) walk(p.fatherId, g + 1);
        if (p.motherId) walk(p.motherId, g + 1);
      };
      for (const r of this.s.rootIds) walk(r, 0);
      return gen;
    }

    childOf(id) { return Object.values(this.persons).find((p) => p.fatherId === id || p.motherId === id) || null; }
    year(ev) { const y = parseInt(TREE.yearOf(ev && ev.date), 10); return y || null; }

    placesOf(...ids) {
      const out = new Set();
      for (const id of ids) {
        const p = this.persons[id];
        if (!p) continue;
        for (const x of [p.birth && p.birth.place, p.death && p.death.place, ...(p.spouses || []).map((s) => s.place), ...(p.places || [])]) if (x) out.add(x);
        for (const s of p.sources || []) if (s.parish) out.add(s.parish);
        const c = this.childOf(id);
        if (c) { for (const s of c.sources || []) if (s.parish) out.add(s.parish); if (c.birth && c.birth.place) out.add(c.birth.place); }
      }
      return [...out].slice(0, 8);
    }

    pending(stepKey) { return this.s.proposals.some((x) => x.stepKey === stepKey && x.status === 'pending'); }

    // Lista kroków do wykonania na podstawie bieżącego drzewa.
    plan() {
      const gen = this.generations();
      const steps = [];
      const max = this.s.settings.maxGenerations;
      for (const [id, g] of Object.entries(gen)) {
        const p = this.persons[id];
        if (!p || g >= max) continue;
        const bKey = 'birth:' + id;
        if (!this.s.done[bKey] && !this.pending(bKey) && !(p.fatherId && p.motherId && (p.sources || []).some((s) => s.type === 'B'))) steps.push({ key: bKey, kind: 'birth', id, gen: g });
        if (p.fatherId && p.motherId && this.persons[p.fatherId] && this.persons[p.motherId]) {
          const mKey = `marriage:${p.fatherId}|${p.motherId}`;
          const married = (this.persons[p.fatherId].spouses || []).some((s) => s.id === p.motherId && (s.date || s.place));
          if (!this.s.done[mKey] && !this.pending(mKey) && !married) steps.push({ key: mKey, kind: 'marriage', fatherId: p.fatherId, motherId: p.motherId, childId: id, gen: g + 1 });
        }
      }
      // najpierw bliższe pokolenia
      return steps.sort((a, b) => a.gen - b.gen);
    }

    async run() {
      this.cancelled = false;
      this.s.status = 'running';
      this.log('Asystent rozpoczął pracę.');
      try {
        for (let guard = 0; guard < 400; guard++) {
          if (this.cancelled) break;
          const next = this.plan()[0];
          if (!next) break;
          this.s.current = next.key;
          this.onUpdate();
          try {
            if (next.kind === 'birth') await this.stepBirth(next);
            else await this.stepMarriage(next);
          } catch (e) {
            if (this.cancelled) break;
            this.s.done[next.key] = { result: 'error', message: e.message, at: new Date().toISOString() };
            this.log(`Błąd przy kroku: ${e.message}`, 'error');
          }
        }
      } finally {
        this.s.current = null;
        const waiting = this.s.proposals.filter((p) => p.status === 'pending').length;
        this.s.status = this.cancelled ? 'paused' : waiting ? 'waiting' : 'finished';
        this.log(this.cancelled ? 'Wstrzymano.' : waiting ? `Czekam na Twoją decyzję w ${waiting} ${waiting === 1 ? 'sprawie' : 'sprawach'}.` : 'Nie da się już nic znaleźć automatycznie – drzewo gotowe do obejrzenia.', this.cancelled ? 'info' : waiting ? 'wait' : 'done');
      }
      return this.s;
    }

    cancel() { this.cancelled = true; this.searcher.cancel(); }

    regionsFor() { return this.s.regions.length ? this.s.regions : (this.searchSettings.regions || []); }

    async search(q) {
      const snap = await this.searcher.run({ ...q, regions: this.regionsFor(), sources: q.sources || { geneteka: true, poznan: true, basia: true }, exact: false });
      const failed = snap.tasks.filter((t) => t.status === 'error');
      if (failed.length === snap.tasks.length && failed.length) throw new Error(failed[0].message);
      return snap.results.filter((r) => !this.s.rejected[r.key]);
    }

    // ── krok: akt urodzenia ──
    async stepBirth(step) {
      const P = this.persons[step.id];
      const name = TREE.fullName(P);
      let from, to;
      const by = this.year(P.birth);
      if (by) { from = by - 2; to = by + 2; } else if (P.estBirth) { from = P.estBirth - 3; to = P.estBirth + 3; } else {
        const c = this.childOf(step.id);
        const cy = c && (this.year(c.birth) || c.estBirth);
        if (cy) { from = cy - (P.sex === 'F' ? 45 : 55); to = cy - 16; } else {
          const dy = this.year(P.death);
          if (dy) { from = dy - 100; to = dy; }
        }
      }
      if (!from && !to) { this.s.done[step.key] = { result: 'skip', message: 'brak dat' }; this.log(`${name}: brak jakiejkolwiek daty – dopisz rok urodzenia, ślubu albo zgonu, a asystent spróbuje ponownie.`, 'warn'); return; }
      if (from > LAST_INDEXED_BIRTH) { this.s.done[step.key] = { result: 'skip', message: 'USC' }; this.log(`${name}: urodzenie po ${LAST_INDEXED_BIRTH} r. – akt jest jeszcze w USC, poza indeksami. Imiona rodziców poda odpis zupełny aktu urodzenia.`, 'warn'); return; }
      this.log(`Szukam aktu urodzenia: ${name} (${from}–${to}).`);
      const exp = { role: 'child', given: P.given, surname: P.surname, yearFrom: from, yearTo: to, places: this.placesOf(step.id), father: P.expFather || null, mother: P.expMother || null };
      const recs = (await this.search({ surname: P.surname, given: (P.given || '').split(' ')[0], yearFrom: from, yearTo: to, types: ['B'], sources: { geneteka: true, poznan: false, basia: true } })).filter((r) => r.type === 'B');
      await this.decide(step, recs, exp, { what: 'akt urodzenia/chrztu', person: name, years: `${from}–${to}`, parents: [P.expFather && 'ojciec ' + P.expFather.given, P.expMother && `matka ${P.expMother.given || ''} z d. ${P.expMother.surname || '?'}`].filter(Boolean).join(', '), places: exp.places.join(', ') });
    }

    // ── krok: ślub rodziców ──
    async stepMarriage(step) {
      const F = this.persons[step.fatherId], Mo = this.persons[step.motherId], C = this.persons[step.childId];
      const cy = this.year(C.birth) || C.estBirth;
      const from = cy ? cy - 25 : null, to = cy ? cy + 1 : null;
      const name = `${TREE.fullName(F)} i ${TREE.fullName(Mo)}`;
      this.log(`Szukam ślubu: ${name}${cy ? ` (${from}–${to})` : ''}.`);
      const exp = { role: 'groom', given: F.given, surname: F.surname, yearFrom: from, yearTo: to, places: this.placesOf(step.childId, step.fatherId), spouse: { role: 'bride', given: Mo.given, surname: Mo.surname } };
      const recs = (await this.search({ surname: F.surname, given: (F.given || '').split(' ')[0], surname2: Mo.surname, given2: (Mo.given || '').split(' ')[0], yearFrom: from, yearTo: to, types: ['M'] })).filter((r) => r.type === 'M');
      await this.decide(step, recs, exp, { what: 'akt ślubu rodziców', person: name, years: cy ? `${from}–${to} (dziecko ur. ${cy})` : '', places: exp.places.join(', ') });
    }

    async decide(step, recs, exp, target) {
      const scored = recs.map((r) => ({ rec: r, ...scoreCandidate(r, exp) })).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
      const S = this.s.settings;
      const top = scored[0], second = scored[1];
      const stepLabel = step.kind === 'birth' ? 'akt urodzenia' : 'ślub';
      if (!top || top.score < 45) {
        this.s.done[step.key] = { result: 'notfound', at: new Date().toISOString(), seen: recs.length };
        this.log(`${target.person}: nie znaleziono pasującego wpisu (${stepLabel}) – ${recs.length ? `${recs.length} wpisów nie pasuje` : 'brak wpisów w indeksach'}. Sprawdź zasięg parafii albo szukaj ręcznie.`, 'warn');
        return;
      }
      const margin = top.score - (second ? second.score : 0);
      const proposal = { id: T.uid('pr'), stepKey: step.key, step: step.kind, gen: step.gen, target: target.person, at: new Date().toISOString(), status: 'pending', candidates: scored.slice(0, 5).map((x) => ({ key: x.rec.key, score: x.score, reasons: x.reasons, rec: x.rec })), stepData: step };
      if (top.score >= S.strong && margin >= S.margin) {
        proposal.choice = top.rec.key; proposal.decidedBy = 'auto'; proposal.score = top.score;
        if (S.autoAccept && step.gen >= S.autoFromGen) { this.s.proposals.unshift(proposal); this.accept(proposal.id, top.rec.key, 'auto'); this.log(`${target.person}: pewne dopasowanie (${top.score} pkt) – przyjęte automatycznie: ${top.rec.title}, ${top.rec.year}.`, 'ok'); return; }
        this.s.proposals.unshift(proposal);
        this.log(`${target.person}: pewne dopasowanie (${top.score} pkt) czeka na Twoje potwierdzenie.`, 'wait');
        return;
      }
      // niejednoznaczne – AI (jeśli wolno), inaczej decyzja użytkownika
      if (S.useAi && this.ai && this.aiAllowed()) {
        const cands = proposal.candidates.filter((c) => c.score >= 35).map((c) => ({ id: c.key, text: describe(c.rec), score: c.score }));
        try {
          const task = AI.matchTask({ target, candidates: cands });
          const r = AI.parseMatch((await this.ai(task)).text, cands.map((c) => c.id));
          proposal.ai = r;
          if (r.choice && r.confidence >= 0.6) {
            proposal.choice = r.choice; proposal.decidedBy = 'ai';
            proposal.score = (proposal.candidates.find((c) => c.key === r.choice) || {}).score;
            this.s.proposals.unshift(proposal);
            this.log(`${target.person}: AI wskazuje wpis (pewność ${Math.round(r.confidence * 100)}%) – potwierdź albo odrzuć.`, 'wait');
            return;
          }
        } catch (e) { proposal.aiError = e.message; }
      }
      proposal.decidedBy = 'ask';
      this.s.proposals.unshift(proposal);
      this.log(`${target.person}: ${scored.length} ${scored.length === 1 ? 'kandydat' : 'kandydatów'} – wybierz właściwy wpis.`, 'wait');
    }

    // ── decyzje użytkownika ──
    accept(proposalId, recKey, by) {
      const pr = this.s.proposals.find((x) => x.id === proposalId);
      if (!pr || pr.status !== 'pending') return;
      const cand = pr.candidates.find((c) => c.key === (recKey || pr.choice));
      if (!cand) return;
      pr.status = 'accepted'; pr.acceptedBy = by || 'user'; pr.choice = cand.key; pr.decidedAt = new Date().toISOString();
      pr.undo = this.apply(pr.stepData, cand.rec);
      this.s.done[pr.stepKey] = { result: 'found', key: cand.key, at: pr.decidedAt };
      if (cand.rec.region && !this.s.regions.includes(cand.rec.region)) this.s.regions.push(cand.rec.region);
      this.settle();
      this.onUpdate();
    }

    // po decyzji użytkownika: „czeka” → „wstrzymany” (są nowe kroki do wykonania) albo „zakończony”
    settle() {
      if (this.s.status === 'running') return;
      const waiting = this.s.proposals.some((p) => p.status === 'pending');
      this.s.status = waiting ? 'waiting' : this.plan().length ? 'paused' : 'finished';
    }

    reject(proposalId) {
      const pr = this.s.proposals.find((x) => x.id === proposalId);
      if (!pr) return;
      if (pr.status === 'accepted') this.undo(pr);
      for (const c of pr.candidates) if (!pr.choice || c.key === pr.choice) this.s.rejected[c.key] = true;
      pr.status = 'rejected';
      // ponowna próba bez odrzuconych wpisów
      delete this.s.done[pr.stepKey];
      if (pr.decidedBy === 'ask' || !pr.choice) this.s.done[pr.stepKey] = { result: 'rejected', at: new Date().toISOString() };
      this.settle();
      this.onUpdate();
    }

    // Wprowadzenie aktu do drzewa; zwraca dane do cofnięcia.
    apply(step, rec) {
      const P = this.persons;
      const undo = { created: [], prev: {} };
      const keep = (id) => { if (!undo.prev[id]) undo.prev[id] = JSON.parse(JSON.stringify(P[id])); };
      const ref = TREE.sourceRef(rec);
      const addSource = (p) => { if (!(p.sources || []).some((s) => s.key === ref.key)) (p.sources = p.sources || []).push(ref); };
      const create = (fields) => { const np = TREE.person({ ...fields, assistant: true, sources: [ref] }); P[np.id] = np; undo.created.push(np.id); return np; };
      if (step.kind === 'birth') {
        const p = P[step.id];
        keep(step.id);
        p.birth = { date: rec.date || String(rec.year || ''), place: rec.place || rec.parish || p.birth.place || '' };
        addSource(p);
        const par = TREE.parentsFromRecord(rec, 'child');
        if (par.father && !p.fatherId) p.fatherId = create({ given: par.father.given, surname: par.father.surname || p.surname, sex: 'M' }).id;
        if (par.mother && !p.motherId) p.motherId = create({ given: par.mother.given, surname: par.mother.surname, sex: 'F' }).id;
        if (p.fatherId && p.motherId && P[p.fatherId] && P[p.motherId] && !(P[p.fatherId].spouses || []).some((s) => s.id === p.motherId)) TREE.marry(P, p.fatherId, p.motherId);
      } else {
        const F = P[step.fatherId], Mo = P[step.motherId];
        keep(step.fatherId); keep(step.motherId);
        TREE.marry(P, F.id, Mo.id, { date: rec.date || String(rec.year || ''), place: rec.parish || rec.place || '' });
        addSource(F); addSource(Mo);
        for (const [person, role] of [[F, 'groom'], [Mo, 'bride']]) {
          const who = personIn(rec, role) || {};
          const age = parseInt(who.age, 10);
          if (age && rec.year && !this.year(person.birth)) person.estBirth = rec.year - age;
          const par = TREE.parentsFromRecord(rec, role);
          if (par.father) person.expFather = { given: par.father.given };
          if (par.mother) person.expMother = { given: par.mother.given, surname: par.mother.surname };
          if (par.father && !person.fatherId) person.fatherId = create({ given: par.father.given, surname: par.father.surname || (role === 'groom' ? person.surname : person.surname), sex: 'M', notes: par.father.deceased ? 'Wg aktu ślubu dziecka nie żył w chwili ślubu.' : '' }).id;
          if (par.mother && !person.motherId) person.motherId = create({ given: par.mother.given, surname: par.mother.surname, sex: 'F', notes: par.mother.deceased ? 'Wg aktu ślubu dziecka nie żyła w chwili ślubu.' : '' }).id;
          if (person.fatherId && person.motherId && P[person.fatherId] && P[person.motherId] && !(P[person.fatherId].spouses || []).some((s) => s.id === person.motherId)) TREE.marry(P, person.fatherId, person.motherId);
        }
      }
      return undo;
    }

    undo(pr) {
      const P = this.persons;
      if (!pr.undo) return;
      for (const id of pr.undo.created) TREE.remove(P, id);
      for (const [id, prev] of Object.entries(pr.undo.prev)) if (P[id]) P[id] = prev;
      // propozycje zależne od usuniętych osób tracą sens
      const gone = new Set(pr.undo.created);
      for (const other of this.s.proposals) {
        const sd = other.stepData || {};
        if (other.status === 'pending' && [sd.id, sd.fatherId, sd.motherId, sd.childId].some((x) => gone.has(x))) other.status = 'rejected';
      }
      for (const k of Object.keys(this.s.done)) if ([...gone].some((id) => k.includes(id))) delete this.s.done[k];
    }
  }

  return { Assistant, emptyState, scoreCandidate, surnameSim, givenSim, lev, describe, LAST_INDEXED_BIRTH };
});
