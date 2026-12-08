'use strict';
// Koordynator wyszukiwania: dzieli zapytanie na zadania (źródło × rodzaj aktu × region × wariant),
// pilnuje odstępów między zapytaniami do jednego serwisu (szacunek dla serwerów wolontariuszy),
// łączy i deduplikuje wyniki. Transport `http(req)` dostarcza platforma (Electron / Android).
(function (root, factory) {
  const R = root.Rodowod || {};
  const mod = factory(R.text || require('./text'), R.sources || require('./sources'), R.variants || require('./variants'));
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.Rodowod = root.Rodowod || {}).search = mod;
})(typeof self !== 'undefined' ? self : this, function (T, S, V) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  class HostQueue {
    constructor(scale) { this.last = {}; this.chain = {}; this.scale = scale || 1; }
    run(host, interval, fn, signal) {
      const prev = this.chain[host] || Promise.resolve();
      const p = prev.catch(() => {}).then(async () => {
        if (signal && signal.aborted) throw new Error('Przerwano');
        const wait = (this.last[host] || 0) + interval * this.scale - Date.now();
        if (wait > 0) await sleep(wait);
        if (signal && signal.aborted) throw new Error('Przerwano');
        this.last[host] = Date.now();
        return fn();
      });
      this.chain[host] = p;
      return p;
    }
  }

  const SRC = Object.fromEntries(S.AUTO_SOURCES.map((s) => [s.id, s]));

  function yearsOverlap(q, a, b) {
    const from = q.yearFrom || 0, to = q.yearTo || 9999;
    return from <= b && to >= a;
  }

  // Plan zadań (bez wykonywania) – pokazywany w interfejsie przed i w trakcie szukania.
  function plan(q) {
    const tasks = [];
    const types = (q.types && q.types.length) ? q.types : ['B', 'M', 'D'];
    const queries = V.expandQuery(q, q.chosenVariants);
    const regions = (q.regions && q.regions.length) ? q.regions : S.REGIONS.map((r) => r.code);
    const on = q.sources || { geneteka: true, poznan: true, basia: true };
    for (const qq of queries) {
      const label = T.tidy(`${qq.given} ${qq.surname}`);
      if (on.geneteka) {
        if (q.rid) tasks.push({ source: 'geneteka', q: qq, type: q.ridType || types[0], rid: q.rid, region: q.ridRegion || '', label: `${label} · ${S.TYPE_LABEL[q.ridType || types[0]]} · ${q.ridName || 'parafia'}` });
        else for (const type of types) for (const region of regions) tasks.push({ source: 'geneteka', q: qq, type, region, label: `${label} · ${S.TYPE_LABEL[type]} · ${S.REGION_NAME[region]}` });
      }
      if (on.poznan && types.includes('M') && yearsOverlap(q, S.poznan.FIRST, S.poznan.LAST) && qq.surname) tasks.push({ source: 'poznan', q: qq, type: 'M', label: `${label} · śluby 1800–1899` });
      if (on.basia && qq.surname) tasks.push({ source: 'basia', q: { ...qq, types }, label: `${label} · ${types.length === 3 ? 'wszystkie akty' : types.map((t) => S.TYPE_LABEL[t]).join(', ')}` });
      if (on.des && qq.surname) tasks.push({ source: 'des', q: qq, type: 'W', label: `${label} · listy strat i inne projekty` });
    }
    tasks.forEach((t, i) => { t.id = i; t.status = 'pending'; t.found = 0; t.total = null; t.message = ''; });
    return tasks;
  }

  class Search {
    constructor({ http, settings, onUpdate }) {
      this.http = http;
      this.settings = settings || {};
      this.onUpdate = onUpdate || (() => {});
      this.queue = new HostQueue(this.settings.paceScale || 1);
      this.poznanForm = null;
      this.controller = null;
    }

    async run(q) {
      this.controller = { aborted: false };
      const signal = this.controller;
      this.query = q;
      this.tasks = plan(q);
      this.results = new Map();
      this.startedAt = Date.now();
      this.done = false;
      this.emit();
      const byHost = {};
      for (const t of this.tasks) (byHost[SRC[t.source].host] = byHost[SRC[t.source].host] || []).push(t);
      await Promise.all(Object.entries(byHost).map(async ([host, list]) => {
        for (const t of list) {
          if (signal.aborted) { t.status = 'cancelled'; continue; }
          t.status = 'running'; this.emit();
          try { await this.runTask(t, host, signal); if (t.status === 'running') t.status = 'done'; } catch (e) {
            t.status = signal.aborted ? 'cancelled' : 'error';
            t.message = signal.aborted ? 'Przerwano' : (e.message || String(e));
          }
          this.emit();
        }
      }));
      this.done = true;
      this.emit();
      return this.snapshot();
    }

    cancel() { if (this.controller) this.controller.aborted = true; }

    fetch(host, interval, req, signal) {
      return this.queue.run(host, interval, async () => {
        const r = await this.http(req);
        if (!r || r.status >= 400) throw new Error(`Serwis odpowiedział błędem ${r ? r.status : '?'}${r && r.status === 429 ? ' (za dużo zapytań – spróbuj za chwilę)' : ''}.`);
        return r.text;
      }, signal);
    }

    add(rows, task) {
      let added = 0;
      for (const r of rows) {
        if (!this.results.has(r.key)) { r.matchedBy = task.label; this.results.set(r.key, r); added++; }
      }
      return added;
    }

    async runTask(t, host, signal) {
      const src = SRC[t.source];
      if (t.source === 'geneteka') {
        const maxPages = Math.max(1, this.settings.maxPages || 2);
        for (let page = 1; page <= maxPages; page++) {
          const req = S.geneteka.request(t.q, { type: t.type, region: t.region, rid: t.rid, page });
          const raw = await this.fetch(host, src.interval, req, signal);
          const res = S.geneteka.parse(raw, t.type, { region: t.region, publicUrl: req.publicUrl });
          t.total = res.total;
          t.found += res.rows.length;
          this.add(res.rows, t);
          t.publicUrl = req.publicUrl;
          if (res.total > S.geneteka.PAGE * maxPages && page === maxPages) t.message = `pokazano ${t.found} z ${res.total} – zawęź lata lub dodaj imię.`;
          this.emit();
          if (t.found >= res.total || !res.rows.length) break;
        }
        return;
      }
      if (t.source === 'poznan') {
        if (!this.poznanForm) this.poznanForm = await this.fetch(host, src.interval, { method: 'GET', url: S.poznan.BASE }, signal);
        const grooms = S.poznan.nameGroups(this.poznanForm, 'groom_firstname');
        const brides = S.poznan.nameGroups(this.poznanForm, 'bride_firstname');
        const q = t.q;
        const fields = { yearFrom: Math.max(S.poznan.FIRST, q.yearFrom || S.poznan.FIRST), yearTo: Math.min(S.poznan.LAST, q.yearTo || S.poznan.LAST), threshold: this.settings.poznanThreshold || 80 };
        const asGroom = q.given ? S.poznan.pickGroup(grooms, q.given) : null;
        const asBride = q.given ? S.poznan.pickGroup(brides, q.given) : null;
        const ok = (g) => g && !g.ambiguous;
        if (q.surname2) {
          const groomFirst = !ok(asBride) || ok(asGroom);
          Object.assign(fields, { mode: 'both', groomSurname: groomFirst ? q.surname : q.surname2, brideSurname: groomFirst ? q.surname2 : q.surname });
          if (groomFirst && ok(asGroom)) fields.groomGroup = asGroom.value;
          if (!groomFirst && ok(asBride)) fields.brideGroup = asBride.value;
        } else if (ok(asGroom) && !ok(asBride)) Object.assign(fields, { mode: 'any', groomSurname: q.surname, groomGroup: asGroom.value });
        else if (ok(asBride) && !ok(asGroom)) Object.assign(fields, { mode: 'any', brideSurname: q.surname, brideGroup: asBride.value });
        else {
          Object.assign(fields, { mode: 'any', anySurname: q.surname });
          if (q.given) t.message = 'imię nie pasuje do grup imion serwisu – szukam po samym nazwisku.';
        }
        const raw = await this.fetch(host, src.interval, S.poznan.request(fields), signal);
        const res = S.poznan.parse(raw);
        t.total = res.total;
        if (res.tooMany) { t.status = 'warn'; t.message = 'za dużo wyników – serwis nie pokazuje listy. Zawęź lata albo dodaj imię lub nazwisko małżonka.'; return; }
        t.found = res.rows.length;
        this.add(res.rows, t);
        return;
      }
      if (t.source === 'basia') {
        const raw = await this.fetch(host, src.interval, S.basia.request(t.q, { similarity: this.settings.basiaSimilarity || 90 }), signal);
        const res = S.basia.parse(raw);
        const types = t.q.types || ['B', 'M', 'D'];
        const rows = res.rows.filter((r) => types.length === 3 || types.includes(r.type) || r.type === 'O');
        t.total = res.total;
        t.found = rows.length;
        if (res.truncated) t.message = `pokazano ${res.rows.length} z ${res.total} wpisów – zawęź lata lub dodaj imię.`;
        this.add(rows, t);
        return;
      }
      if (t.source === 'des') {
        const raw = await this.fetch(host, src.interval, S.des.request(t.q), signal);
        const res = S.des.parse(raw);
        t.total = res.total;
        t.found = res.rows.length;
        if (res.truncated) t.message = `pokazano ${res.rows.length} z ${res.total} – dodaj imię, aby zawęzić.`;
        this.add(res.rows, t);
      }
    }

    // Szczegóły wpisu (DES) – na żądanie, z tym samym odstępem między zapytaniami.
    async details(rec) {
      if (rec.source !== 'des' || rec.details) return rec;
      const src = SRC.des;
      const raw = await this.fetch(src.host, src.interval, S.des.detailRequest(rec));
      return S.des.parseDetail(raw, rec);
    }

    snapshot() {
      const tasks = this.tasks || [];
      const finished = tasks.filter((t) => !['pending', 'running'].includes(t.status)).length;
      return {
        query: this.query,
        tasks,
        results: [...(this.results || new Map()).values()],
        progress: tasks.length ? finished / tasks.length : 1,
        done: !!this.done,
        startedAt: this.startedAt
      };
    }

    emit() { try { this.onUpdate(this.snapshot()); } catch (_) { /* interfejs */ } }
  }

  // Ranking: najpierw zgodność imienia i nazwiska, potem lata.
  function score(r, q) {
    let s = 0;
    const f = T.fold;
    const names = (r.persons || []).map((p) => f(p.name || ''));
    if (q.surname && names.some((n) => n.includes(f(q.surname)))) s += 4;
    if (q.given && names.some((n) => n.split(' ').includes(f(q.given.split(' ')[0])))) s += 3;
    if (q.surname2 && names.some((n) => n.includes(f(q.surname2)))) s += 2;
    if (r.match != null) s += r.match / 50;
    return s;
  }

  function sortResults(list, q, mode) {
    const arr = list.slice();
    if (mode === 'year') arr.sort((a, b) => (a.year || 0) - (b.year || 0));
    else if (mode === 'place') arr.sort((a, b) => (a.parish || '').localeCompare(b.parish || '', 'pl'));
    else arr.sort((a, b) => score(b, q) - score(a, q) || (a.year || 0) - (b.year || 0));
    return arr;
  }

  function toCsv(rows) {
    const head = ['Źródło', 'Rodzaj', 'Rok', 'Data', 'Nr aktu', 'Osoba/y', 'Ojciec', 'Matka', 'Parafia', 'Miejscowość', 'Archiwum', 'Uwagi', 'Linki'];
    const esc = (v) => { const s = String(v == null ? '' : v); return /[";\n,]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const name = { geneteka: 'Geneteka', poznan: 'Poznań Project', basia: 'BaSIA', des: 'DES' };
    const lines = [head.join(';')];
    for (const r of rows) lines.push([name[r.source] || r.source, S.TYPE_LABEL[r.type] || '', r.year || '', r.date || '', r.entry || '', r.title, r.father || '', r.mother || '', r.parish || '', r.place || '', r.custodian || '', (r.notes || []).join(' | '), (r.links || []).map((l) => l.url).join(' ')].map(esc).join(';'));
    return '﻿' + lines.join('\r\n');
  }

  return { Search, HostQueue, plan, sortResults, score, toCsv };
});
