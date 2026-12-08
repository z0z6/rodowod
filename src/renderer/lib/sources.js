'use strict';
// Źródła genealogiczne: budowa zapytań i odczyt odpowiedzi.
// Interfejsy nie są publicznie udokumentowane – to te same zapytania, które wysyłają
// strony wyszukiwarek. Format odpowiedzi sprawdzony na prawdziwych próbkach (test/fixtures,
// z projektu polish-archives-mcp, licencja MIT). Wszystkie rekordy mają wspólny kształt:
//   { key, source, type: B|M|D|O, year, entry, parish, place, title, given, surname,
//     persons: [{ role, name, given, surname, age, parents }], father, mother,
//     notes: [], custodian, links: [{ label, url }], match, publicUrl }
(function (root, factory) {
  const mod = factory(root.Rodowod ? root.Rodowod.text : require('./text'));
  if (typeof module === 'object' && module.exports) module.exports = mod;
  else (root.Rodowod = root.Rodowod || {}).sources = mod;
})(typeof self !== 'undefined' ? self : this, function (T) {
  const { text, tidy, unescape, fold, urlencode } = T;

  const TYPE_LABEL = { B: 'Urodzenie / chrzest', M: 'Ślub', D: 'Zgon / pochówek', W: 'Wpis wojskowy', O: 'Inny wpis' };

  // ═══════════════════════════════ GENETEKA ═══════════════════════════════
  const G_BASE = 'https://geneteka.genealodzy.pl/';
  const REGIONS = [
    ['01ds', 'dolnośląskie'], ['02kp', 'kujawsko-pomorskie'], ['03lb', 'lubelskie'], ['04ls', 'lubuskie'],
    ['05ld', 'łódzkie'], ['06mp', 'małopolskie'], ['07mz', 'mazowieckie'], ['71wa', 'Warszawa'],
    ['08op', 'opolskie'], ['09pk', 'podkarpackie'], ['10pl', 'podlaskie'], ['11pm', 'pomorskie'],
    ['12sl', 'śląskie'], ['13sk', 'świętokrzyskie'], ['14wm', 'warmińsko-mazurskie'], ['15wp', 'wielkopolskie'],
    ['16zp', 'zachodniopomorskie'], ['21uk', 'Ukraina'], ['22br', 'Białoruś'], ['23lt', 'Litwa'], ['25po', 'Pozostałe']
  ].map(([code, name]) => ({ code, name }));
  const REGION_NAME = Object.fromEntries(REGIONS.map((r) => [r.code, r.name]));
  const G_BDM = { B: 'B', M: 'S', D: 'D' };
  const G_COLUMNS = {
    B: ['year', 'act', 'given', 'surname', 'father', 'mother_given', 'mother_surname', 'parish', 'place'],
    D: ['year', 'act', 'given', 'surname', 'father', 'mother_given', 'mother_surname', 'parish', 'place'],
    S: ['year', 'act', 'groom_given', 'groom_surname', 'groom_parents', 'bride_given', 'bride_surname', 'bride_parents', 'parish']
  };
  const G_PAGE = 50;

  function genetekaQuery(q, { type, region, rid }) {
    const bdm = G_BDM[type];
    const out = {
      op: 'gt', lang: 'pol', bdm, w: region || '', rid: rid ? String(rid) : bdm,
      search_lastname: q.surname || '', search_name: q.given || '',
      search_lastname2: q.surname2 || '', search_name2: q.given2 || '',
      from_date: q.yearFrom ? String(q.yearFrom) : '', to_date: q.yearTo ? String(q.yearTo) : ''
    };
    if (q.exact) out.exac = '1';
    return out;
  }

  function genetekaPublicUrl(query) { return G_BASE + 'index.php?' + urlencode(query); }

  function genetekaRequest(q, opts) {
    const query = genetekaQuery(q, opts);
    const page = opts.page || 1;
    const paging = { draw: '1', start: String((page - 1) * G_PAGE), length: String(G_PAGE) };
    return {
      source: 'geneteka',
      method: 'GET',
      url: G_BASE + 'api/getAct.php?' + urlencode({ ...paging, ...query }),
      headers: { 'X-Requested-With': 'XMLHttpRequest', Referer: genetekaPublicUrl(query), Accept: 'application/json, text/javascript, */*; q=0.01' },
      publicUrl: genetekaPublicUrl(query)
    };
  }

  function titleParts(title) {
    return unescape(title).split(/[\r\n]+/).map(tidy).filter(Boolean);
  }

  function parseGeneteka(raw, type, ctx) {
    const bdm = G_BDM[type];
    let data;
    try { data = JSON.parse(raw); } catch (_) {
      throw new Error('Geneteka odpowiedziała czymś innym niż wynikami wyszukiwania' + (String(raw).trim().startsWith('<') ? ' (stroną WWW – możliwa przerwa techniczna)' : '') + '.');
    }
    if (!data || !Array.isArray(data.data)) throw new Error('Odpowiedź Geneteki nie zawiera listy wyników.');
    const cols = G_COLUMNS[bdm];
    const rows = [];
    for (const r of data.data) {
      if (!Array.isArray(r) || r.length !== cols.length + 1) throw new Error(`Wiersz Geneteki ma ${Array.isArray(r) ? r.length : 0} kolumn zamiast ${cols.length + 1} – serwis mógł się zmienić.`);
      rows.push(genetekaRow(r, cols, type, ctx || {}));
    }
    const searched = [];
    if (data.parishes && typeof data.parishes === 'object' && !Array.isArray(data.parishes)) {
      for (const [region, list] of Object.entries(data.parishes)) for (const e of list || []) if (Array.isArray(e) && e.length >= 2) searched.push({ rid: e[0], parish: e[1], region });
    }
    const total = parseInt(data.recordsTotal, 10);
    return { total: Number.isFinite(total) ? total : rows.length, rows, searched };
  }

  function genetekaRow(row, cols, type, ctx) {
    const v = {};
    const notes = [];
    cols.forEach((name, i) => {
      const raw = String(row[i] == null ? '' : row[i]);
      v[name] = text(raw);
      for (const m of raw.matchAll(/title="([^"]*)"/g)) for (const p of titleParts(m[1])) notes.push(p);
    });
    const extras = String(row[row.length - 1] || '');
    let custodian = '', custodianAddress = '', gid = '';
    for (const m of extras.matchAll(/title="([^"]*)"/g)) {
      const parts = titleParts(m[1]);
      if (!parts.length) continue;
      if (parts[0].startsWith('Miejsce przechowywania')) {
        const head = parts[0].includes(':') ? parts[0].split(':').slice(1).join(':').trim() : '';
        const rest = (head ? [head] : []).concat(parts.slice(1));
        custodian = rest[0] || '';
        custodianAddress = rest.slice(1).join(', ');
      } else if (!/^(Indeks doda|Zgłoś)/.test(parts[0])) notes.push(...parts);
    }
    const links = [];
    for (const m of extras.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)) {
      const href = T.attr(m[1], 'href');
      if (!href) continue;
      if (href.includes('fix.php')) { const g = /gid=(\d+)/.exec(href); if (g) gid = g[1]; continue; }
      if (href.includes('user.php') || /images\/[za]\.png/.test(m[2])) continue;
      if (/^https?:\/\//.test(href)) links.push({ label: /szukajwarchiwach/.test(href) ? 'Skan (Szukaj w Archiwach)' : /metryki\.genealodzy/.test(href) ? 'Skan (Metryki)' : 'Skan', url: href });
    }
    const year = parseInt(v.year, 10) || null;
    const rec = {
      key: 'geneteka:' + (gid || [type, v.year, v.act, v.parish, v.surname || v.groom_surname, v.given || v.groom_given].join('|')),
      source: 'geneteka', type, year, entry: v.act || '', parish: v.parish || '', place: v.place || '',
      region: ctx.region || '', regionName: REGION_NAME[ctx.region] || '',
      notes: [...new Set(notes)], custodian, custodianAddress, links,
      publicUrl: ctx.publicUrl || '', sourceId: gid
    };
    if (type === 'M') {
      const groom = tidy(`${v.groom_given} ${v.groom_surname}`);
      const bride = tidy(`${v.bride_given} ${v.bride_surname}`);
      rec.given = tidy(v.groom_given); rec.surname = tidy(v.groom_surname);
      rec.title = `${groom || '?'} i ${bride || '?'}`;
      rec.persons = [
        { role: 'groom', name: groom, given: tidy(v.groom_given), surname: tidy(v.groom_surname), parents: v.groom_parents || '' },
        { role: 'bride', name: bride, given: tidy(v.bride_given), surname: tidy(v.bride_surname), parents: v.bride_parents || '' }
      ];
      const place = notes.find((n) => /^Miejscowość:/i.test(n));
      if (place) rec.place = tidy(place.split(':').slice(1).join(':'));
    } else {
      rec.given = tidy(v.given); rec.surname = tidy(v.surname);
      rec.title = tidy(`${v.given} ${v.surname}`) || '?';
      rec.father = v.father ? tidy(`${v.father} ${/^\S+$/.test(v.father) ? v.surname : ''}`) : '';
      rec.mother = tidy(`${v.mother_given} ${v.mother_surname}`);
      rec.persons = [
        { role: type === 'B' ? 'child' : 'deceased', name: rec.title, given: rec.given, surname: rec.surname },
        rec.father ? { role: 'father', name: rec.father, given: v.father.split(/[ ,]/)[0], surname: v.surname } : null,
        rec.mother ? { role: 'mother', name: rec.mother, given: tidy(v.mother_given), surname: tidy(v.mother_surname) } : null
      ].filter(Boolean);
    }
    const date = notes.find((n) => /^Data (urodzenia|chrztu|ślubu|zgonu|pochówku|śmierci)/i.test(n));
    if (date) rec.date = tidy(date.split(':').slice(1).join(':')).replace(/\s*r\.$/, '');
    return rec;
  }

  // Lista zindeksowanych ksiąg (rejestry.php) – „czy dana parafia i rok w ogóle są w Genetece”.
  function parseCoverage(page) {
    const re = /<a\s+class="([BSD])"\s+href="index\.php\?rid=(\d+)&amp;w=(\w+)&amp;op=gt"\s+title="([^"]*)">([^<]+)<\/a>/g;
    const out = [];
    for (const m of String(page).matchAll(re)) out.push({ k: m[1] === 'S' ? 'M' : m[1], rid: +m[2], w: m[3], y: unescape(m[4]).trim(), p: unescape(m[5]).trim() });
    return out;
  }

  // „1741-55,90,98,1810-1930” → [[1741,1755],[1790,1790],[1798,1798],[1810,1930]]
  function yearSpans(years) {
    const spans = [];
    let prev = '';
    for (const token of String(years || '').trim().split(/\s*,\s*/)) {
      if (!token) continue;
      const ends = token.split('-').map((e) => e.trim());
      if (ends.length > 2 || !ends.every((e) => /^\d+$/.test(e))) continue;
      const vals = [];
      for (let end of ends) {
        if (end.length < 4 && prev) {
          let full = parseInt(prev.slice(0, prev.length - end.length) + end, 10);
          if (full < parseInt(prev, 10)) full += Math.pow(10, end.length);
          end = String(full);
        }
        vals.push(parseInt(end, 10));
        prev = end;
      }
      spans.push([vals[0], vals[vals.length - 1]]);
    }
    return spans;
  }
  const covers = (years, year) => yearSpans(years).some(([a, b]) => a <= year && year <= b);

  // ═════════════════════════════ POZNAŃ PROJECT ═════════════════════════════
  const P_BASE = 'https://poznan-project.psnc.pl/';
  const P_FIRST = 1800, P_LAST = 1899;
  const P_ARCHIVES = {
    1: 'Archiwum Archidiecezjalne (Poznań)', 2: 'Archiwum Państwowe (Poznań)', 3: 'Archiwum Diecezjalne (Zielona Góra)', 4: 'Archiwum Archidiecezjalne (Gniezno)',
    5: 'Archiwum Państwowe (Bydgoszcz)', 6: 'Archiwum Diecezjalne (Pelplin)', 7: 'Evangelisches Zentralarchiv (Berlin)', 8: 'Sächsisches Staatsarchiv (Lipsk) – tylko mikrofilm',
    9: 'Brandenburgisches Landeshauptarchiv (Poczdam)', 10: 'Parafia rzymskokatolicka (na miejscu)', 11: 'Archiwum Państwowe (Poznań) – duplikat; oryginał w Archiwum Archidiecezjalnym',
    12: 'Archiwum Diecezjalne (Włocławek)', 13: 'Archiwum Państwowe (Gorzów Wlkp.)', 14: 'Archiwum Państwowe (Łódź)', 15: 'Archiwum Diecezjalne (Toruń)',
    16: 'Geheimes Staatsarchiv PK (Berlin)', 17: 'Archiwum Państwowe (Kalisz)', 18: 'Archiwum Państwowe (Włocławek)', 19: 'Archiwum Państwowe (Inowrocław)',
    20: 'Archiwum Państwowe (Piła)', 21: 'Archiwum Państwowe (Konin)', 22: 'Archiwum Państwowe (Koszalin)', 23: 'Landesarchiv Berlin',
    24: 'Archiwum Archidiecezjalne (Łódź)', 25: 'Archiwum Archidiecezjalne (Częstochowa)', 26: 'Archiwum Archidiecezjalne (Wrocław)', 27: 'Archiwum Państwowe (Leszno)',
    28: 'Archiwum Diecezjalne (Koszalin)', 29: 'Archiwum Państwowe (Zielona Góra)', 30: 'Archiwum Państwowe (Szczecin)', 31: 'Archiwum Diecezjalne (Opole)',
    32: 'Archiwum Państwowe (Opole)', 33: 'Muzeum Okręgowe (Sieradz)', 34: 'Landesarchiv Greifswald', 35: 'Archiwum Diecezjalne (Łowicz)',
    36: 'Archiwum Państwowe (Wrocław)', 37: 'Archiwum Państwowe (Toruń)', 39: 'Archiwum Biskupa Polowego (Berlin)', 40: 'AP Koszalin, oddział Szczecinek'
  };
  const P_LABELS = { 'parafia katolicka': 'Parafia katolicka', 'parafia ewangelicka': 'Parafia ewangelicka', 'urząd stanu cywilnego': 'Urząd stanu cywilnego' };

  function poznanNameGroups(form, select) {
    const m = new RegExp('<select[^>]*name="' + select + '"[^>]*>([\\s\\S]*?)</select>').exec(form);
    if (!m) return [];
    const out = [];
    for (const o of m[1].matchAll(/<option[^>]*value="([^"]*)"[^>]*>([^<]*)/g)) if (o[1] !== '' && o[1] !== '0') out.push({ value: o[1], label: tidy(unescape(o[2])) });
    return out;
  }

  function groupForms(label) {
    const forms = new Set();
    for (let part of label.split(/[/,]/)) {
      part = part.trim();
      if (!part) continue;
      forms.add(fold(part.replace(/\(([^)]*)\)/g, '')).trim());
      forms.add(fold(part.replace(/\(([^)]*)\)/g, '$1')).trim());
    }
    forms.delete('');
    return forms;
  }

  // Grupa imion dla podanego imienia: { value, label } albo { ambiguous: [...] } albo null.
  function poznanPickGroup(groups, given) {
    const g = fold(String(given || '').split(/\s+/)[0]).trim();
    if (!g) return null;
    for (const gr of groups) if (groupForms(gr.label).has(g) || g === fold(gr.label)) return gr;
    const loose = groups.filter((gr) => [...groupForms(gr.label)].some((f) => (f.startsWith(g) && g.length >= 4) || (g.startsWith(f) && f.length >= 5)));
    if (loose.length === 1) return loose[0];
    if (loose.length > 1) return { ambiguous: loose.map((x) => x.label) };
    return null;
  }

  function poznanRequest(fields) {
    const form = {
      action: 'extended', extended_window_lastname_mode: fields.mode || 'any',
      groom_firstname: fields.groomGroup || '0', groom_lastname: fields.groomSurname || '',
      bride_firstname: fields.brideGroup || '0', bride_lastname: fields.brideSurname || '',
      lastname: fields.anySurname || '', parish_id: '', parish_distance: '',
      year_from: String(fields.yearFrom || P_FIRST), year_to: String(fields.yearTo || P_LAST),
      last_update: '', confession: '0', threshold: String(fields.threshold || 80)
    };
    return { source: 'poznan', method: 'POST', url: P_BASE + 'getresults.php', form, headers: { 'X-Requested-With': 'XMLHttpRequest', Referer: P_BASE }, publicUrl: P_BASE };
  }

  function parsePoznan(page) {
    page = String(page);
    const exact = /Wyniki zgodne:\s*(\d+)/.exec(page);
    const above = /Wyniki powyżej progu\s*(\d+)%:\s*(\d+)/.exec(page);
    const blocks = page.split('<div class="small-toolbox">').slice(1);
    const rows = blocks.map(poznanRow).filter(Boolean);
    const tooMany = page.includes('Zbyt duża liczba wyników') && !rows.length;
    if (!rows.length && !tooMany && !page.includes('Nie znaleziono pasujących zapisów')) throw new Error('Odpowiedź Poznań Project nie zawiera wyników ani komunikatu „nie znaleziono” – serwis mógł się zmienić.');
    return { exact: exact ? +exact[1] : 0, total: above ? +above[2] : rows.length, tooMany, rows };
  }

  function poznanPerson(inner) {
    const bar = /bar(\d+)\.gif[^>]*>\s*(?:(\d{1,3})\s*%)?/.exec(inner);
    const clean = inner.replace(/<img[^>]*bar\d+\.gif[^>]*>\s*(?:\d{1,3}\s*%)?/g, ' ');
    const head = clean.split(/<br\s*\/?>/i)[0];
    const headText = text(head);
    const age = (/\((\d+)\s*lat/.exec(headText) || [])[1] || '';
    const nameText = tidy(headText.split('(')[0]);
    let surname = text((/<b>([\s\S]*?)<\/b>/.exec(head) || [])[1] || '');
    if (!surname || !nameText.includes(surname)) surname = nameText.split(' ').slice(-1)[0] || '';
    const given = tidy(nameText.slice(0, nameText.lastIndexOf(surname)));
    const rest = text(clean.split(/<br\s*\/?>/i).slice(1).join(' '));
    return { given, surname, name: tidy(`${given} ${surname}`), age, parents: rest, match: bar ? +(bar[2] || bar[1]) : null, full: text(clean) };
  }

  function poznanRow(block) {
    const h3 = /<h3 class="result\s*([^"]*)">([\s\S]*?)<\/h3>/.exec(block);
    if (!h3) return null;
    const rec = { source: 'poznan', type: 'M', notes: [], links: [], persons: [], publicUrl: P_BASE };
    const id = /new_comment_for_(\d+)|showNewCommentForm\('(\d+)'/.exec(block);
    rec.sourceId = id ? (id[1] || id[2]) : '';
    const parts = /^([\s\S]*?)<b>([\s\S]*?)<\/b>([\s\S]*)$/.exec(h3[2]);
    if (parts) {
      const label = text(parts[1]);
      rec.register = P_LABELS[label.toLowerCase()] || label;
      rec.parish = text(parts[2]).replace(/[,\s]+$/, '');
      const entry = /wpis\s*(.+?)\s*\/\s*(\d{4})/.exec(text(parts[3]));
      if (entry) { rec.entry = entry[1]; rec.year = +entry[2]; }
    }
    rec.place = rec.parish || '';
    rec.matchKind = h3[1].startsWith('exact') ? 'exact' : 'approx';
    for (const role of ['groom', 'bride']) {
      const li = new RegExp('<li class="' + role + '[^"]*">([\\s\\S]*?)</li>').exec(block);
      if (!li) continue;
      const p = poznanPerson(li[1]);
      const widow = new RegExp('<li class="' + role + '_widow').test(block);
      rec.persons.push({ role, ...p, widowed: widow });
    }
    const g = rec.persons.find((p) => p.role === 'groom') || {};
    const b = rec.persons.find((p) => p.role === 'bride') || {};
    rec.given = g.given || ''; rec.surname = g.surname || '';
    rec.title = `${g.name || '?'} i ${b.name || '?'}`;
    const ms = rec.persons.map((p) => p.match).filter((x) => x != null);
    rec.match = ms.length ? Math.min(...ms) : null;
    if (rec.register) rec.notes.push(rec.register);
    for (const p of rec.persons) if (p.parents) rec.notes.push(`${p.role === 'groom' ? 'Pan młody' : 'Panna młoda'}: ${p.parents}`);
    for (const li of block.matchAll(/<li class="comment"[^>]*>([\s\S]*?)<\/li>/g)) {
      const said = /<i>([\s\S]*?)<\/i>/.exec(li[1]);
      if (said) rec.notes.push('Komentarz: ' + text(said[1]));
    }
    const arch = /href="pages\/arch_location\/arch(\d+)\.htm/.exec(block);
    if (arch) { rec.custodian = P_ARCHIVES[+arch[1]] || ''; rec.links.push({ label: 'Gdzie jest oryginał', url: P_BASE + `pages/arch_location/arch${arch[1]}.htm` }); }
    rec.key = 'poznan:' + (rec.sourceId || [rec.parish, rec.entry, rec.year, rec.title].join('|'));
    return rec;
  }

  // ═══════════════════════════════════ BaSIA ═══════════════════════════════════
  const B_BASE = 'https://www.basia.famula.pl';
  const B_RECORDS = { B: 'a', M: 'b', D: 'c' };

  function basiaRequest(q, { similarity = 90, today = new Date() } = {}) {
    const people = [[q.given || '', q.surname || '']];
    if (q.surname2 || q.given2) people.push([q.given2 || '', q.surname2 || '']);
    const types = q.types || ['B', 'M', 'D'];
    const iso = today.toISOString().slice(0, 10);
    const form = {
      p_count: String(people.length), od: String(q.yearFrom || 1577), do: String(q.yearTo || today.getFullYear()),
      placename: q.place || '', distance: String(q.place ? (q.distance || 10) : 10),
      type_unit: 'any', type_record: types.length === 1 ? B_RECORDS[types[0]] : 'any',
      datefrom: '2011-01-28', dateto: iso, showplaces: q.place ? 'block' : 'none', showtype: 'block', showdate: 'none',
      search_ext: 'szukaj', search_ext_button: 'Search'
    };
    people.forEach(([given, surname], i) => Object.assign(form, { [`fname${i}`]: given, [`lname${i}`]: surname, [`sex${i}`]: 'any', [`type${i}`]: 'any', [`sim${i}`]: String(similarity) }));
    return { source: 'basia', method: 'POST', url: B_BASE + '/en/', form, headers: { Referer: B_BASE + '/en/' }, publicUrl: B_BASE + '/pl/' };
  }

  const B_RECORD_TYPE = (s) => (/birth|urodz/i.test(s) ? 'B' : /marri|małż|ślub/i.test(s) ? 'M' : /death|zgon/i.test(s) ? 'D' : 'O');

  function parseBasia(page) {
    page = String(page);
    const re = /<div class='result_box[^']*' id='resboxid(\d+)'>([\s\S]*?)(?=<div class='result_box|<div id='resgroup|$)/g;
    const rows = [];
    for (const m of page.matchAll(re)) rows.push(basiaRow(m[1], m[2]));
    const tot = /wszystkie pasuj(?:\\u0105|ą)ce wpisy:\s*(\d+)/.exec(page);
    if (!rows.length && !/No search results for your query|Brak wyników/.test(page)) throw new Error('Odpowiedź BaSIA nie zawiera wpisów ani komunikatu „brak wyników” – serwis mógł się zmienić.');
    const total = tot ? +tot[1] : rows.length;
    const truncated = /class=['"]results-truncated/.test(page) || page.includes('exceeded maximum value') || total > rows.length;
    return { total, truncated, rows };
  }

  function basiaRow(id, body) {
    const rec = { key: 'basia:' + id, source: 'basia', sourceId: id, notes: [], links: [], persons: [] };
    const left = (/<div class='lbox'>([\s\S]*?)<\/div>\s*<div class='rbox'>/.exec(body) || [])[1] || '';
    const right = (/<div class='rbox'>([\s\S]*)/.exec(body) || [])[1] || body;
    const sims = [];
    const leftClean = left.replace(/<div class='progress-container' title='[^']*?(\d+)%'>\s*<div[^>]*>\s*<\/div>\s*<\/div>/g, (m, p) => { sims.push(+p); return ''; });
    const sections = leftClean.split(/<br>\s*<br>/);
    const unit = /<span[^>]*>\s*<a [^>]*>([^<]+)<\/a>\s*<\/span>/.exec(sections[0]);
    let header = text(sections[0]);
    if (unit) { rec.parish = tidy(unit[1]); header = text(sections[0].slice(unit.index + unit[0].length)); }
    const head = /^\((.*?)\)\s*-\s*(.*?),\s*year\s*(\d{3,4})\s*,?\s*(.*)$/.exec(header);
    if (head) {
      rec.register = head[1].replace('Registry office', 'Urząd stanu cywilnego').replace(/Catholic parish|Roman Catholic/i, 'Parafia katolicka').replace(/Evangelical|Protestant/i, 'Parafia ewangelicka');
      rec.type = B_RECORD_TYPE(head[2]);
      rec.year = +head[3];
      const entry = /wpis nr\s*([^,\s]+)/.exec(head[4]);
      if (entry) rec.entry = entry[1];
      const book = tidy(head[4].replace(/wpis nr\s*[^,\s]+/, '').replace(/^\[|\]$/g, ''));
      if (book) rec.notes.push(book);
    } else { rec.type = 'O'; if (header) rec.notes.push(header); }
    rec.place = rec.parish || '';
    if (rec.register) rec.notes.unshift(rec.register);
    const persons = text(sections[1] || '');
    rec.personsText = persons;
    // „Marianna, parents: Johann Kowalski, Josepha Raczak” / „Jan Kowalski, Marianna Nowak”
    const main = tidy(persons.split(/,\s*parents:/i)[0].split(/\s*,\s*/)[0]);
    const parents = /parents:\s*(.*)$/i.exec(persons);
    rec.title = main || persons || '?';
    const [g, ...sn] = main.split(' ');
    rec.given = g || ''; rec.surname = sn.join(' ');
    if (parents) {
      const [father, mother] = parents[1].split(/\s*,\s*/).map(tidy).filter(Boolean);
      rec.father = father || ''; rec.mother = mother || '';
      if (!rec.surname && father) { rec.surname = father.split(' ').slice(1).join(' '); rec.title = tidy(`${main} ${rec.surname}`); }
    }
    if (rec.type === 'M') {
      const pp = persons.split(/\s*,\s*/).map(tidy).filter((x) => x && !/^parents:/i.test(x));
      if (pp.length >= 2) {
        rec.title = `${pp[0]} i ${pp[1]}`;
        rec.persons = [{ role: 'groom', name: pp[0], given: pp[0].split(' ')[0], surname: pp[0].split(' ').slice(1).join(' ') }, { role: 'bride', name: pp[1], given: pp[1].split(' ')[0], surname: pp[1].split(' ').slice(1).join(' ') }];
      }
    }
    if (!rec.persons.length) {
      rec.persons = [{ role: rec.type === 'B' ? 'child' : rec.type === 'D' ? 'deceased' : 'person', name: rec.title, given: rec.given, surname: rec.surname },
        rec.father ? { role: 'father', name: rec.father, given: rec.father.split(' ')[0], surname: rec.father.split(' ').slice(1).join(' ') } : null,
        rec.mother ? { role: 'mother', name: rec.mother, given: rec.mother.split(' ')[0], surname: rec.mother.split(' ').slice(1).join(' ') } : null].filter(Boolean);
    }
    rec.match = sims.length ? Math.min(...sims) : null;
    rec.notes.push('Osoby we wpisie: ' + persons);
    for (const s of sections.slice(2)) {
      const lab = /\s*<b>([\s\S]*?)<\/b>\s*:?/.exec(s);
      if (!lab) continue;
      const label = text(lab[1]).toLowerCase();
      const value = text(s.slice(lab.index + lab[0].length));
      if (!value) continue;
      rec.notes.push((label.startsWith('indexer notes') ? 'Uwagi indeksującego' : label.startsWith('other people') ? 'Inne osoby w akcie' : text(lab[1])) + ': ' + value);
    }
    const archive = /<a href='\/showbox\.php\?id=([^&']+)[^']*'[^>]*>([^<]+)<\/a>/.exec(right);
    if (archive) rec.custodian = tidy(archive[2]).replace('State Archive in Poznan', 'Archiwum Państwowe w Poznaniu');
    const link = /<a href='(https?:\/\/[^']*szukajwarchiwach[^']*)'[^>]*>\s*([^<]+?)\s*<\/a>/.exec(right);
    if (link) {
      const label = tidy(link[2]);
      rec.callNumber = label.replace(/,\s*scan\s*\S+$/, '');
      const scan = /scan\s*(\S+)$/.exec(label);
      rec.notes.push(`Sygnatura wg BaSIA: ${rec.callNumber}${scan ? ', skan ' + scan[1] : ''} (sprawdź sygnaturę na stronie jednostki)`);
      if (/szukajwarchiwach\.gov\.pl\/jednostka/.test(link[1])) rec.links.push({ label: 'Skan (Szukaj w Archiwach)', url: link[1] });
      else rec.notes.push('Link BaSIA prowadzi do starej domeny szukajwarchiwach.pl – odszukaj jednostkę na www.szukajwarchiwach.gov.pl.');
    }
    const perm = /href='(\/record\/[A-Za-z0-9_=-]+)'/.exec(right);
    if (perm) { rec.publicUrl = B_BASE + perm[1]; rec.links.push({ label: 'Wpis w BaSIA', url: rec.publicUrl }); }
    return rec;
  }


  // ═══════════════════════════ DES (Verein für Computergenealogie) ═══════════════════════════
  // Wspólna wyszukiwarka projektów CompGen: niemieckie listy strat I wojny (ok. 9 mln wpisów, także Polacy
  // z zaboru pruskiego), austro-węgierskie listy strat 1914–1919 (Galicja, Legiony), listy zaginionych,
  // księgi adresowe, nagrobki i inne. robots.txt zabrania tylko /search/suggest/.
  // Lista wyników: wiersze z linkiem /search/uuid/<uuid> (Nazwisko, Imię, Źródło, Dodano).
  // Rekord: tabela „table table-striped” klucz → wartość, nagłówek h1, #entry-uuid, link do skanu strony listy.
  const D_BASE = 'https://des.genealogy.net';
  const MILITARY = /verlust|vermisst|krieg|milit|soldat|stammroll|regiment|gefallen|ehrenbuch|kriegsgr/i;
  const DES_STATUS = { 'verw.': 'ranny', 'schw. verw.': 'ciężko ranny', 'l. verw.': 'lekko ranny', 'tot': 'poległ / zmarł', 'gef.': 'poległ', 'kriegsgef.': 'w niewoli', 'verm.': 'zaginiony', 'gest.': 'zmarł', 'zurück': 'powrócił', 'bisher verm.': 'dotąd zaginiony' };
  const DES_KEYS = {
    'Last name': 'Nazwisko', 'Nachname': 'Nazwisko', 'First name': 'Imię', 'Vorname': 'Imię', 'Page Number': 'Strona', 'Seitenzahl': 'Strona', 'Ausgabe': 'Wydanie listy',
    'Datum': 'Data wydania', 'Ort': 'Miejscowość', 'Offizier/Mannschaft': 'Oficer / szeregowy', 'Charge': 'Stopień', 'Dienstgrad': 'Stopień',
    'Truppenkörper': 'Jednostka', 'Reg. o.ä.': 'Jednostka', 'Unterabteilung': 'Pododdział', 'Land': 'Kraj (kraj koronny)', 'Bezirk': 'Powiat', 'Heimatort': 'Miejscowość rodzinna',
    'Geburtsjahr': 'Rok urodzenia', 'Geburtsdatum': 'Data urodzenia', 'Status': 'Los', 'Ereignisdatum': 'Data zdarzenia', 'Ort des Ereignisses': 'Miejsce zdarzenia',
    'Region des Ereignisses': 'Region zdarzenia', 'Land des Ereignisses': 'Kraj zdarzenia', 'Bemerkung': 'Uwagi', 'Beruf o. ä.': 'Zawód', 'Beruf': 'Zawód', 'Sterbedatum': 'Data śmierci'
  };
  const desStatus = (v) => { const k = T.tidy(v).toLowerCase(); return DES_STATUS[k] ? `${DES_STATUS[k]} (${v})` : v; };

  function desRequest(q) {
    const params = { search: 'Search', lastname: q.surname || '', firstname: q.given || '' };
    const url = D_BASE + '/search/allProjects?' + urlencode(params);
    return { source: 'des', method: 'GET', url, headers: { Referer: D_BASE + '/search/allProjects' }, publicUrl: url };
  }

  function parseDes(page) {
    page = String(page);
    const rows = [];
    const seen = new Set();
    for (const tr of page.split(/<tr[\s>]/i).slice(1)) {
      const link = /href="((?:https:\/\/des\.genealogy\.net)?\/search\/(?:uuid|show)\/([0-9a-f-]{6,}))"/i.exec(tr);
      if (!link) continue;
      const id = link[2];
      if (seen.has(id)) continue;
      seen.add(id);
      const cells = [...tr.split(/<\/tr>/i)[0].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => text(m[1]));
      const vals = cells.filter((c) => c !== '');
      // [Nazwisko, Imię, Źródło, Dodano] – miniatura bywa pustą komórką
      const dateIdx = vals.findIndex((v) => /^\d{4}-\d{2}-\d{2}$/.test(v));
      const core = dateIdx >= 0 ? vals.slice(0, dateIdx) : vals;
      const project = core.length >= 3 ? core[core.length - 1] : core[2] || '';
      const surname = core[0] || '';
      const given = core.length >= 3 ? core.slice(1, -1).join(' ') : core[1] || '';
      rows.push(desRow(id, surname, given, project, link[1]));
    }
    const count = /Es wurden\s+([\d.]+)\s+Eintr/i.exec(page) || /([\d.,]+)\s+(?:entries|Einträge|results)\s+(?:were\s+)?found/i.exec(page);
    if (!rows.length && !/Es wurden\s+0\s+Eintr|keine\s+Eintr|no entries|0 Einträge|nichts gefunden|no results/i.test(page) && !/<form/i.test(page)) {
      throw new Error('Odpowiedź DES nie zawiera listy wpisów – serwis mógł się zmienić.');
    }
    const total = count ? parseInt(count[1].replace(/[.,]/g, ''), 10) : rows.length;
    return { total, rows, truncated: total > rows.length };
  }

  function desRow(id, surname, given, project, href) {
    const url = /^https?:/.test(href) ? href : D_BASE + href;
    const title = T.tidy(`${given} ${surname}`) || surname || '?';
    return {
      key: 'des:' + id, source: 'des', sourceId: id, type: MILITARY.test(project) ? 'W' : 'O',
      title, given: T.tidy(given), surname: T.tidy(surname), year: null, parish: '', place: '',
      project, notes: project ? [project] : [], links: [{ label: 'Wpis w DES', url }], publicUrl: url,
      persons: [{ role: 'person', name: title, given: T.tidy(given), surname: T.tidy(surname) }], details: null
    };
  }

  function desDetailRequest(rec) { return { source: 'des', method: 'GET', url: rec.publicUrl, headers: { Referer: D_BASE + '/search/allProjects' } }; }

  // Szczegóły rekordu → pola po polsku + link do skanu strony listy; uzupełnia rekord w miejscu.
  function parseDesDetail(page, rec) {
    page = String(page);
    const tbl = /<table[^>]*class="[^"]*table-striped[^"]*"[^>]*>([\s\S]*?)<\/table>/i.exec(page);
    if (!tbl) throw new Error('Strona wpisu DES ma nieoczekiwany układ.');
    const fields = [];
    for (const tr of tbl[1].split(/<tr[\s>]/i).slice(1)) {
      const cells = [...tr.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => text(m[1]));
      if (cells.length < 2) continue;
      const key = cells[0], value = cells[1].replace(/\s*-\s*$/, '');
      if (!key || !value) continue;
      fields.push({ key, label: DES_KEYS[key] || key, value: key === 'Status' ? desStatus(value) : value });
    }
    const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(page);
    const scan = /href="(https:\/\/files\.genealogy\.net\/[^"]+\.(?:jpe?g|png|gif|tif?f|pdf))"/i.exec(page);
    const out = rec || {};
    out.details = fields;
    if (h1) out.heading = text(h1[1]);
    const get = (k) => (fields.find((f) => f.key === k) || {}).value || '';
    const by = parseInt(get('Geburtsjahr') || (get('Geburtsdatum').match(/\d{4}/) || [])[0], 10);
    const dateIss = get('Datum');
    out.year = by || (dateIss.match(/\d{4}/) ? +dateIss.match(/\d{4}/)[0] : out.year);
    out.birthYear = by || null;
    out.place = [get('Heimatort') || get('Ort'), get('Bezirk'), get('Land')].filter(Boolean).join(', ');
    out.parish = '';
    out.unit = get('Truppenkörper') || get('Reg. o.ä.');
    out.status = get('Status') ? desStatus(get('Status')) : '';
    out.notes = [out.project, out.unit && 'Jednostka: ' + out.unit, out.status && 'Los: ' + out.status, by && 'Rok urodzenia: ' + by, out.place && 'Pochodzenie: ' + out.place, dateIss && 'Lista z ' + dateIss].filter(Boolean);
    if (scan && !(out.links || []).some((l) => l.url === scan[1])) (out.links = out.links || []).unshift({ label: 'Skan strony listy (DES)', url: scan[1] });
    return out;
  }

  // ═══════════════════════ ŹRÓDŁA OTWIERANE W PRZEGLĄDARCE ═══════════════════════
  // Te serwisy chronią się przed automatami albo nie mają interfejsu zapytań –
  // aplikacja otwiera właściwą stronę (z nazwiskiem, gdzie to możliwe).
  const google = (site, q) => 'https://www.google.com/search?q=' + encodeURIComponent(`site:${site} "${q.surname}"${q.given ? ' "' + q.given + '"' : ''}`);
  const LINK_SOURCES = [
    { id: 'geneteka-web', name: 'Geneteka (strona)', desc: 'Te same wyniki na stronie Geneteki – z mapą parafii i filtrami.', url: (q) => genetekaPublicUrl(genetekaQuery(q, { type: (q.types || ['B'])[0], region: (q.regions || [])[0] || '' })) },
    { id: 'metryki', name: 'Metryki (skany PTG)', desc: 'Skany ksiąg metrykalnych zebrane przez PTG – przeglądasz parafię i rok.', url: () => 'https://metryki.genealodzy.pl/', site: 'metryki.genealodzy.pl' },
    { id: 'swa', name: 'Szukaj w Archiwach', desc: 'Skany z archiwów państwowych. Wyszukiwarka akt metrykalnych po miejscowości.', url: () => 'https://www.szukajwarchiwach.gov.pl/wyszukiwanie-akt-metrykalnych' },
    { id: 'lubgens', name: 'Lubgens', desc: 'Indeksy i skany z Lubelszczyzny (Lubelskie Towarzystwo Genealogiczne).', url: (q) => google('lubgens.eu', q), home: 'https://www.lubgens.eu/' },
    { id: 'sejm-wielki', name: 'Sejm-Wielki.pl', desc: 'Genealogia rodzin szlacheckich i ziemiańskich – indeks nazwisk.', url: (q) => 'https://www.sejm-wielki.pl/s/i.php?l=' + encodeURIComponent((q.surname || 'A').charAt(0).toUpperCase()) },
    { id: 'genbaza', name: 'GenBaza', desc: 'Skany ksiąg (archiwa państwowe i kościelne), udostępniane po zalogowaniu.', url: () => 'https://metryki.genbaza.pl/' },
    { id: 'basia-web', name: 'BaSIA (mapa)', desc: 'Wyszukiwarka BaSIA z mapą wpisów – Wielkopolska.', url: () => B_BASE + '/pl/' },
    { id: 'poznan-web', name: 'Poznań Project (strona)', desc: 'Śluby 1800–1899 z Wielkopolski – z wyszukiwaniem po parafii i promieniu.', url: () => P_BASE },
    // ── archiwa i bazy wojskowe (bez publicznego interfejsu zapytań – otwierane w przeglądarce) ──
    { id: 'des-web', group: 'military', name: 'DES – listy strat (strona)', desc: 'Ta sama baza co w wynikach, z pełnymi filtrami: pułk, miejscowość, rok urodzenia.', url: (q) => desRequest(q).publicUrl },
    { id: 'straty', group: 'military', name: 'straty.pl (IPN)', desc: 'Ponad 5 mln ofiar i represjonowanych 1939–1945: polegli żołnierze, jeńcy, robotnicy przymusowi, więźniowie obozów.', url: () => 'https://straty.pl/' },
    { id: 'indeks-repr', group: 'military', name: 'Indeks Represjonowanych', desc: 'Obywatele II RP represjonowani przez ZSRS – w tym jeńcy wojenni 1939, żołnierze armii Andersa i ich rodziny.', url: (q) => 'https://www.indeksrepresjonowanych.pl/wyniki?' + urlencode({ 'search[last_name]': q.surname || '', 'search[name]': q.given || '', 'search[limit]': '100', 'search[start]': '1' }) },
    { id: 'gwar', group: 'military', name: 'Pamięci bohaterów Wielkiej Wojny', desc: 'Rosyjskie listy strat i karty żołnierzy 1914–1918 – Polacy z Królestwa Polskiego w armii carskiej (strona po rosyjsku).', url: () => 'https://gwar.mil.ru/' },
    { id: 'volksbund', group: 'military', name: 'Volksbund – groby wojenne', desc: 'Polegli w armii niemieckiej w obu wojnach (także Ślązacy, Pomorzanie, Wielkopolanie) z miejscem pochówku.', url: () => 'https://www.volksbund.de/erinnern-gedenken/graebersuche-online' },
    { id: 'cwgc', group: 'military', name: 'CWGC – groby wojenne Wspólnoty', desc: 'Polegli w siłach brytyjskich i sojuszniczych – przydatne przy żołnierzach Polskich Sił Zbrojnych na Zachodzie.', url: () => 'https://www.cwgc.org/find-records/find-war-dead/' },
    { id: 'powstancy', group: 'military', name: 'Powstańcze biogramy (1944)', desc: 'Uczestnicy Powstania Warszawskiego – Muzeum Powstania Warszawskiego.', url: () => 'https://www.1944.pl/powstancze-biogramy.html' },
    { id: 'krzystek', group: 'military', name: 'Lista Krzystka', desc: 'Personel Polskich Sił Powietrznych w Wielkiej Brytanii 1940–1947.', url: () => 'https://listakrzystka.pl/' },
    { id: 'kresy-siberia', group: 'military', name: 'Kresy-Siberia – 2. Korpus', desc: 'Indeks ok. 32 tys. żołnierzy armii Andersa i deportowanych (brak wpisu niczego nie przesądza).', url: () => 'https://kresy-siberia.org/' },
    // ── Kresy Wschodnie (skany i spisy ksiąg – bez publicznego interfejsu zapytań po nazwisku) ──
    { id: 'agad-skany', group: 'kresy', name: 'AGAD – księgi zabużańskie', desc: 'Bezpłatne skany ksiąg z woj. lwowskiego, tarnopolskiego, stanisławowskiego, wołyńskiego i poleskiego do ok. 1912 r.', url: () => 'https://agad.gov.pl/?page_id=2216' },
    { id: 'agad-miejsc', group: 'kresy', name: 'AGAD – indeks miejscowości', desc: 'Do której parafii należała wieś i w którym zespole AGAD są jej księgi.', url: () => 'https://www.agad.gov.pl/inwentarze/indemetr.html' },
    { id: 'agad-luck', group: 'kresy', name: 'AGAD – parafie diecezji łuckiej', desc: 'Wyszukiwarka parafii rzymskokatolickich Wołynia.', url: () => 'https://agad.gov.pl/genealogia/luceoria.html' },
    { id: 'wolyn-metryki', group: 'kresy', name: 'Wołyń – metryki', desc: 'Społeczny indeks akt metrykalnych z Wołynia, polecany przez AGAD.', url: () => 'https://wolyn-metryki.pl/' },
    { id: 'usc-skz', group: 'kresy', name: 'USC Warszawa – księgi zabużańskie', desc: 'Księgi młodsze niż ok. 1912 r. (lwowskie, tarnopolskie, stanisławowskie, wołyńskie, poleskie, nowogródzkie, białostockie). Odpis na wniosek.', url: () => 'https://warszawa19115.pl/-/ksiegi-aktow-stanu-cywilnego-znajdujace-sie-w-usc-m-st-warszawy-ksiegi-zabuzanskie' },
    { id: 'tsdial', group: 'kresy', name: 'Archiwum historyczne we Lwowie', desc: 'CDIAL: duplikaty ksiąg Galicji Wschodniej (konsystorze rzymsko- i greckokatolicki), katalogi zespołów.', url: () => 'https://tsdial.archives.gov.ua/' },
    { id: 'fs-lviv', group: 'kresy', name: 'FamilySearch – Lwów', desc: 'Zindeksowane księgi metrykalne z obwodu lwowskiego 1786–1937 (bezpłatne konto).', url: () => 'https://www.familysearch.org/en/search/collection/4426190' },
    { id: 'fs-zhytomyr', group: 'kresy', name: 'FamilySearch – Żytomierz', desc: 'Księgi guberni wołyńskiej 1795–1916 – Wołyń przed 1921 r. i ziemie za Zbruczem.', url: () => 'https://www.familysearch.org/search/collection/5000561' },
    { id: 'fs-grodno', group: 'kresy', name: 'FamilySearch – Grodno', desc: 'Księgi parafialne z obwodu grodzieńskiego 1649–1915 (Grodzieńszczyzna, Nowogródczyzna).', url: () => 'https://www.familysearch.org/search/collection/4166194' },
    { id: 'epaveldas', group: 'kresy', name: 'epaveldas.lt – Litwa', desc: 'Skany ksiąg parafii rzymskokatolickich z archiwum w Wilnie. Szuka się po parafii (nazwa litewska).', url: () => 'https://www.epaveldas.lt/' },
    { id: 'niab', group: 'kresy', name: 'Archiwa Białorusi', desc: 'Spisy ksiąg metrykalnych przechowywanych w Mińsku i Grodnie (bez skanów).', url: () => 'https://archives.gov.by/en/welcome-to-the-archives-of-belarus-website/genealogy-family-history/parish-registers-metric-books' },
    { id: 'ua-skany', group: 'kresy', name: 'Skany archiwów Ukrainy', desc: 'Biblioteka skanów A. Krakowskiego w Wikiźródłach i portal ukraińskich archiwów – przeglądanie po archiwum i zespole.', url: () => 'https://uk.wikisource.org/wiki/%D0%90%D1%80%D1%85%D1%96%D0%B2%D0%B8' },
    { id: 'caw', group: 'military', name: 'Centralne Archiwum Wojskowe', desc: 'Akta personalne i ewidencyjne żołnierzy WP od 1918 r. Brak wyszukiwarki imiennej – kwerendę zamawia się pisemnie.', url: () => 'https://wbh.wp.mil.pl/' }
  ];

  const AUTO_SOURCES = [
    { id: 'geneteka', name: 'Geneteka', short: 'Geneteka', host: 'geneteka.genealodzy.pl', interval: 3000, color: '#0a84ff', desc: 'Indeks PTG: dziesiątki milionów urodzeń, ślubów i zgonów z parafii i USC w całej Polsce i na dawnych Kresach.', types: ['B', 'M', 'D'] },
    { id: 'poznan', name: 'Poznań Project', short: 'Poznań', host: 'poznan-project.psnc.pl', interval: 4000, color: 'var(--purple)', desc: 'Śluby z lat 1800–1899 z Wielkopolski i Kujaw, z wiekiem i rodzicami nowożeńców.', types: ['M'], years: [P_FIRST, P_LAST] },
    { id: 'basia', name: 'BaSIA', short: 'BaSIA', host: 'www.basia.famula.pl', interval: 10000, color: 'var(--green)', desc: 'Indeks WTG „Gniazdo” połączony ze skanami w Szukaj w Archiwach – głównie Wielkopolska.', types: ['B', 'M', 'D'] },
    { id: 'des', name: 'Listy strat I wojny (DES)', short: 'DES', host: 'des.genealogy.net', interval: 3000, color: '#8e6c4a', desc: 'Niemieckie i austro-węgierskie listy strat 1914–1919 (zabór pruski, Galicja, Legiony) ze skanami stron, a także inne projekty CompGen: listy zaginionych, księgi adresowe, nagrobki.', types: ['W', 'O'] }
  ];
  const HOSTS = AUTO_SOURCES.map((s) => s.host);

  return {
    TYPE_LABEL, REGIONS, REGION_NAME, AUTO_SOURCES, LINK_SOURCES, HOSTS,
    geneteka: { BASE: G_BASE, COVERAGE_URL: G_BASE + 'rejestry.php?lang=pol', PAGE: G_PAGE, query: genetekaQuery, request: genetekaRequest, publicUrl: genetekaPublicUrl, parse: parseGeneteka, parseCoverage, yearSpans, covers },
    poznan: { BASE: P_BASE, FIRST: P_FIRST, LAST: P_LAST, ARCHIVES: P_ARCHIVES, nameGroups: poznanNameGroups, pickGroup: poznanPickGroup, request: poznanRequest, parse: parsePoznan },
    basia: { BASE: B_BASE, request: basiaRequest, parse: parseBasia },
    des: { BASE: D_BASE, request: desRequest, parse: parseDes, detailRequest: desDetailRequest, parseDetail: parseDesDetail, KEYS: DES_KEYS }
  };
});
