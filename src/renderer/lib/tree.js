'use strict';
// Drzewo rodzinne: osoby, rodzice, małżonkowie, źródła (wpisy z baz) i eksport GEDCOM 5.5.1.
(function (root, factory) {
  const mod = factory((root.Rodowod && root.Rodowod.text) || require('./text'));
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.Rodowod = root.Rodowod || {}).tree = mod;
})(typeof self !== 'undefined' ? self : this, function (T) {
  const FEMALE_END = /(a|ówna|owa)$/i;
  const MALE_EXCEPT = /^(kuba|barnaba|bonawentura|kosma|jarema|sawa|zawisza|bonifacja)$/i;

  function guessSex(given) {
    const g = String(given || '').trim().split(/\s+/)[0] || '';
    if (!g) return 'U';
    if (MALE_EXCEPT.test(g)) return 'M';
    return FEMALE_END.test(g) ? 'F' : 'M';
  }

  function person(fields) {
    const now = new Date().toISOString();
    return {
      id: T.uid('p'), given: '', surname: '', sex: 'U', birth: { date: '', place: '' }, death: { date: '', place: '' },
      fatherId: null, motherId: null, spouses: [], notes: '', sources: [], createdAt: now, updatedAt: now,
      ...fields
    };
  }

  const fullName = (p) => (p ? T.tidy(`${p.given || ''} ${p.surname || ''}`) || 'Bez imienia' : '');
  const yearOf = (d) => { const m = /(\d{4})/.exec(String(d || '')); return m ? m[1] : ''; };

  function lifespan(p) {
    const b = yearOf(p.birth && p.birth.date), d = yearOf(p.death && p.death.date);
    if (!b && !d) return '';
    return `${b ? '* ' + b : ''}${b && d ? ' – ' : ''}${d ? '† ' + d : ''}`;
  }

  // Skrót wpisu przechowywany przy osobie (bez zbędnych pól).
  function sourceRef(rec) {
    return {
      key: rec.key, source: rec.source, type: rec.type, year: rec.year || null, date: rec.date || '', entry: rec.entry || '',
      parish: rec.parish || '', place: rec.place || '', title: rec.title || '', custodian: rec.custodian || '',
      notes: (rec.notes || []).slice(0, 8), links: (rec.links || []).slice(0, 4), details: rec.details ? rec.details.slice(0, 20) : undefined, publicUrl: rec.publicUrl || '', addedAt: new Date().toISOString()
    };
  }

  const ROLE_LABEL = { child: 'dziecko (chrzest)', deceased: 'zmarły/a', groom: 'pan młody', bride: 'panna młoda', father: 'ojciec', mother: 'matka', person: 'osoba' };

  // Dane osoby z wpisu: rola w akcie decyduje, które zdarzenie uzupełniamy.
  function fromRecord(rec, role) {
    const p = (rec.persons || []).find((x) => x.role === role) || (rec.persons || [])[0] || { given: rec.given, surname: rec.surname };
    const when = rec.date || (rec.year ? String(rec.year) : '');
    const place = rec.place || rec.parish || '';
    const out = { given: T.tidy(p.given || ''), surname: T.tidy(p.surname || ''), sources: [sourceRef(rec)] };
    out.sex = role === 'bride' || role === 'mother' ? 'F' : role === 'groom' || role === 'father' ? 'M' : guessSex(out.given);
    if (role === 'child') out.birth = { date: when, place };
    if (role === 'deceased') out.death = { date: when, place };
    if (rec.source === 'des' && rec.birthYear) out.birth = { date: String(rec.birthYear), place: rec.place || '' };
    if (rec.source === 'des' && rec.status && /poległ|zmarł/.test(rec.status)) out.notes = `Wg listy strat: ${rec.status}${rec.unit ? ', ' + rec.unit : ''}.`;
    if (role === 'groom' || role === 'bride') {
      const age = parseInt(p.age, 10);
      if (age && rec.year) out.birth = { date: `ok. ${rec.year - age}`, place: '' };
    }
    return out;
  }

  // Rodzice zapisani we wpisie: „Andrzej, Marianna Bila” albo „ojciec: Łukasz +, matka: Apolonia Wyżykowska”.
  function parentsFromRecord(rec, role) {
    const p = (rec.persons || []).find((x) => x.role === role) || {};
    const surname = p.surname || rec.surname || '';
    if (role === 'child' || role === 'deceased' || role === 'person') {
      const f = rec.father ? splitName(rec.father, surname) : null;
      const m = rec.mother ? splitName(rec.mother, '') : null;
      return { father: f, mother: m };
    }
    const txt = String(p.parents || '');
    if (!txt) return { father: null, mother: null };
    let fa = '', mo = '';
    const fm = /ojciec:\s*([^,;]+)/i.exec(txt), mm = /matka:\s*([^,;]+)/i.exec(txt);
    if (fm || mm) { fa = fm ? fm[1] : ''; mo = mm ? mm[1] : ''; } else { [fa, mo] = txt.split(/\s*,\s*/); }
    const dead = (s) => /\+|†/.test(s || '');
    const f = fa ? { ...splitName(fa.replace(/[+†]/g, ''), surname), deceased: dead(fa) } : null;
    const m = mo ? { ...splitName(mo.replace(/[+†]/g, ''), ''), deceased: dead(mo) } : null;
    return { father: f, mother: m };
  }

  function splitName(s, fallbackSurname) {
    const parts = T.tidy(s).split(' ').filter(Boolean);
    if (!parts.length) return null;
    if (parts.length === 1) return { given: parts[0], surname: fallbackSurname || '' };
    return { given: parts.slice(0, -1).join(' '), surname: parts[parts.length - 1] };
  }

  // Pokolenia przodków: [[root], [ojciec, matka], [4 dziadków], …] (null gdy brak).
  function ancestors(persons, rootId, depth) {
    const gens = [[persons[rootId] || null]];
    for (let g = 1; g < depth; g++) {
      const prev = gens[g - 1];
      gens.push(prev.flatMap((p) => [p && p.fatherId ? persons[p.fatherId] || null : null, p && p.motherId ? persons[p.motherId] || null : null]));
    }
    return gens;
  }

  function children(persons, id) { return Object.values(persons).filter((p) => p.fatherId === id || p.motherId === id); }

  function link(persons, childId, parentId) {
    const c = persons[childId], p = persons[parentId];
    if (!c || !p || childId === parentId) return;
    if (p.sex === 'F') c.motherId = parentId; else c.fatherId = parentId;
    c.updatedAt = new Date().toISOString();
  }

  function marry(persons, aId, bId, info) {
    const a = persons[aId], b = persons[bId];
    if (!a || !b) return;
    for (const [x, y] of [[a, bId], [b, aId]]) {
      x.spouses = (x.spouses || []).filter((s) => s.id !== y);
      x.spouses.push({ id: y, date: (info && info.date) || '', place: (info && info.place) || '' });
    }
  }

  function remove(persons, id) {
    delete persons[id];
    for (const p of Object.values(persons)) {
      if (p.fatherId === id) p.fatherId = null;
      if (p.motherId === id) p.motherId = null;
      p.spouses = (p.spouses || []).filter((s) => s.id !== id);
    }
  }

  // Podobne osoby (żeby nie dublować przy dodawaniu z wyników).
  function similar(persons, given, surname) {
    const g = T.fold(String(given || '').split(' ')[0]), s = T.fold(surname || '');
    if (!s) return [];
    return Object.values(persons).filter((p) => {
      const ps = T.fold(p.surname || '');
      const stem = (x) => x.replace(/(ski|ska|cki|cka|dzki|dzka|owa|owna)$/, '');
      return (ps === s || stem(ps) === stem(s)) && (!g || T.fold(String(p.given || '').split(' ')[0]) === g);
    });
  }

  // ─────────────────────────────── GEDCOM ───────────────────────────────
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  function gedDate(s) {
    const v = String(s || '').trim();
    if (!v) return '';
    let m = /(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})/.exec(v);
    if (m) return `${+m[1]} ${MONTHS[+m[2] - 1] || ''} ${m[3]}`.replace('  ', ' ');
    m = /(\d{4})-(\d{2})-(\d{2})/.exec(v);
    if (m) return `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}`;
    m = /(\d{4})/.exec(v);
    if (m) return (/ok\.|około|abt|~/i.test(v) ? 'ABT ' : '') + m[1];
    return '';
  }

  function toGedcom(persons, meta) {
    const list = Object.values(persons);
    const xref = {};
    list.forEach((p, i) => { xref[p.id] = `@I${i + 1}@`; });
    const L = ['0 HEAD', '1 SOUR RODOWOD', `2 VERS ${(meta && meta.version) || '1.0.0'}`, '2 NAME Rodowód', '1 GEDC', '2 VERS 5.5.1', '2 FORM LINEAGE-LINKED', '1 CHAR UTF-8', '1 LANG Polish', `1 DATE ${gedDate(new Date().toISOString().slice(0, 10))}`];
    const fams = new Map();
    const famKey = (f, m) => `${f || '-'}|${m || '-'}`;
    for (const p of list) {
      if (p.fatherId || p.motherId) {
        const k = famKey(p.fatherId, p.motherId);
        if (!fams.has(k)) fams.set(k, { husb: p.fatherId, wife: p.motherId, children: [], marr: null });
        fams.get(k).children.push(p.id);
      }
      for (const s of p.spouses || []) {
        const sp = persons[s.id];
        if (!sp) continue;
        const [h, w] = p.sex === 'F' ? [s.id, p.id] : [p.id, s.id];
        const k = famKey(h, w);
        if (!fams.has(k)) fams.set(k, { husb: h, wife: w, children: [], marr: null });
        if (s.date || s.place) fams.get(k).marr = { date: s.date, place: s.place };
      }
    }
    const famIds = {};
    [...fams.keys()].forEach((k, i) => { famIds[k] = `@F${i + 1}@`; });
    const clean = (s) => String(s || '').replace(/[\r\n]+/g, ' ').trim();
    for (const p of list) {
      L.push(`0 ${xref[p.id]} INDI`, `1 NAME ${clean(p.given)} /${clean(p.surname)}/`);
      if (p.given) L.push(`2 GIVN ${clean(p.given)}`);
      if (p.surname) L.push(`2 SURN ${clean(p.surname)}`);
      L.push(`1 SEX ${p.sex === 'F' ? 'F' : p.sex === 'M' ? 'M' : 'U'}`);
      for (const [tag, ev] of [['BIRT', p.birth], ['DEAT', p.death]]) {
        if (ev && (ev.date || ev.place)) {
          L.push(`1 ${tag}`);
          const d = gedDate(ev.date);
          if (d) L.push(`2 DATE ${d}`);
          if (ev.place) L.push(`2 PLAC ${clean(ev.place)}`);
        }
      }
      for (const [k, f] of fams) {
        if (f.children.includes(p.id)) L.push(`1 FAMC ${famIds[k]}`);
        if (f.husb === p.id || f.wife === p.id) L.push(`1 FAMS ${famIds[k]}`);
      }
      if (p.notes) clean(p.notes).match(/.{1,200}/g).forEach((chunk, i) => L.push(`${i ? '2 CONC' : '1 NOTE'} ${chunk}`));
      for (const s of p.sources || []) {
        L.push(`1 SOUR ${clean(['Geneteka', 'Poznań Project', 'BaSIA', 'DES (CompGen)'][['geneteka', 'poznan', 'basia', 'des'].indexOf(s.source)] || s.source)}: ${clean(s.title)}`);
        const page = [s.parish, s.year, s.entry ? 'akt ' + s.entry : ''].filter(Boolean).join(', ');
        if (page) L.push(`2 PAGE ${clean(page)}`);
        const url = (s.links && s.links[0] && s.links[0].url) || s.publicUrl;
        if (url) L.push(`2 NOTE ${clean(url)}`);
      }
    }
    for (const [k, f] of fams) {
      L.push(`0 ${famIds[k]} FAM`);
      if (f.husb && xref[f.husb]) L.push(`1 HUSB ${xref[f.husb]}`);
      if (f.wife && xref[f.wife]) L.push(`1 WIFE ${xref[f.wife]}`);
      for (const c of f.children) L.push(`1 CHIL ${xref[c]}`);
      if (f.marr) { L.push('1 MARR'); const d = gedDate(f.marr.date); if (d) L.push(`2 DATE ${d}`); if (f.marr.place) L.push(`2 PLAC ${clean(f.marr.place)}`); }
    }
    L.push('0 TRLR');
    return L.join('\r\n') + '\r\n';
  }

  return { person, fullName, lifespan, yearOf, guessSex, sourceRef, fromRecord, parentsFromRecord, splitName, ancestors, children, link, marry, remove, similar, toGedcom, gedDate, ROLE_LABEL };
});
