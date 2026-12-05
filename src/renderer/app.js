'use strict';
/* global UI, icon, Rodowod */
const { h, iconEl, toast, sheet, toggle, segmented, select, spinner, group, row, busy } = UI;
const { text: TX, sources: SRC, variants: VAR, search: SEARCH, tree: TREE, ai: AI } = Rodowod;
// window.api – most z procesem głównym (preload.js) albo z Androidem (platform-android.js)

const TYPE_ICON = { B: 'baby', M: 'rings', D: 'cross', O: 'doc' };
const TYPE_SHORT = { B: 'Urodzenie', M: 'Ślub', D: 'Zgon', O: 'Inny' };
const SOURCE_NAME = { geneteka: 'Geneteka', poznan: 'Poznań Project', basia: 'BaSIA' };
const SOURCE_CHIP = { geneteka: 'blue', poznan: 'purple', basia: 'green' };

const state = {
  info: null,
  settings: null,
  hasApiKey: false,
  claudePath: null,
  data: { persons: {}, rootId: null, history: [], saved: {}, transcripts: [] },
  view: 'search',
  form: { given: '', surname: '', given2: '', surname2: '', yearFrom: '', yearTo: '', place: '' },
  variants: { surnames: [], given: [], tips: '', asking: false, for: '' },
  run: null, // ostatni wynik Search.snapshot()
  searcher: null,
  filter: { text: '', type: 'all', source: 'all', sort: 'score' },
  showTasks: false,
  treeQuery: '',
  coverage: { list: null, loading: false, q: '', year: '' },
  scan: { image: null, hint: '', result: null, busy: false },
  settingsTab: 'search',
  claude: { status: null, login: null, installing: false, log: '', advanced: false },
  research: {} // personId -> { busy, result }
};

// ───────────────────────── narzędzia ─────────────────────────
function errToast(e) { toast(e.message || String(e), 'error', 7000); }
const plural = (n, a, b, c) => { if (n === 1) return a; const d = n % 10, t = n % 100; return d >= 2 && d <= 4 && !(t >= 12 && t <= 14) ? b : c; };
const persons = () => state.data.persons;
const isMobile = () => state.info && state.info.mobile;
let saveTimer = null;
function saveData(keys) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const patch = {};
    for (const k of keys || ['persons', 'rootId', 'history', 'saved', 'transcripts']) patch[k] = state.data[k];
    api.setData(patch).catch(errToast);
  }, 150);
}
function aiReady() {
  const s = state.settings.ai;
  if (s.provider === 'api') return state.hasApiKey;
  return !!(state.claude.status && state.claude.status.loggedIn);
}
function needAi() {
  if (aiReady()) return true;
  sheet({
    title: 'Połącz z Claude',
    body: h('p', null, isMobile() ? 'Na telefonie Claude działa z kluczem API. Wklej klucz w Ustawieniach → Claude.' : 'Ta funkcja korzysta z Twojego konta Claude. Połączenie zajmuje minutę – logujesz się na oficjalnej stronie Claude.'),
    actions: [{ label: 'Anuluj' }, { label: 'Przejdź do ustawień', kind: 'primary', onClick: () => { state.settingsTab = 'ai'; go('settings'); } }]
  });
  return false;
}
async function aiRun(task, opts) {
  return api.aiRun({ system: task.system, prompt: task.prompt, images: (opts && opts.images) || [], webSearch: !!(opts && opts.webSearch) });
}

// ───────────────────────── start ─────────────────────────
async function init() {
  state.info = await api.info();
  document.body.classList.add('platform-' + state.info.platform);
  if (state.info.mobile) document.body.classList.add('mobile');
  await loadSettings();
  state.data = { ...state.data, ...(await api.getData()) };
  state.form.yearFrom = '';

  document.querySelectorAll('#traffic .tl').forEach((b) => b.addEventListener('click', async () => {
    const maximized = await api.windowControl(b.dataset.act);
    if (b.dataset.act === 'maximize') b.title = maximized ? 'Przywróć' : 'Maksymalizuj';
  }));
  document.querySelector('.titlebar').addEventListener('dblclick', (e) => { if (!e.target.closest('.traffic')) api.windowControl('maximize'); });
  window.addEventListener('blur', () => document.body.classList.add('window-blur'));
  window.addEventListener('focus', () => document.body.classList.remove('window-blur'));
  document.getElementById('content').addEventListener('scroll', (e) => e.target.classList.toggle('scrolled', e.target.scrollTop > 4));
  api.on('claude:log', (t) => { state.claude.log = (state.claude.log + t).slice(-4000); const el = document.querySelector('.acc-log'); if (el) el.textContent = state.claude.log.split('\n').slice(-6).join('\n'); });
  api.on('claude:login', (ev) => {
    const C = state.claude;
    if (ev.stage === 'url' || ev.stage === 'code') { C.login = { ...(C.login || {}), stage: ev.stage, url: ev.url || (C.login && C.login.url) }; if (state.view === 'settings') render(); }
    if (ev.stage === 'done') { C.login = null; C.status = ev.status; toast('Połączono z kontem Claude', 'success'); render(); }
    if (ev.stage === 'error') { C.login = null; errToast(new Error(ev.error)); render(); }
  });
  render();
  if (state.settings.ai.provider === 'claude-code' && !isMobile()) refreshClaude();
}

async function loadSettings() {
  const r = await api.getSettings();
  state.settings = r.settings;
  state.hasApiKey = r.hasApiKey;
  state.claudePath = r.claudePath;
}

async function saveSettings(patch, quiet) {
  try {
    state.settings = await api.setSettings(patch);
    if (!quiet) toast('Zapisano ustawienia', 'success', 1500);
  } catch (e) { errToast(e); }
}

function go(view) {
  state.view = view;
  render();
  document.getElementById('content').scrollTop = 0;
}

// ───────────────────────── pasek boczny ─────────────────────────
function renderSidebar() {
  const sb = document.getElementById('sidebar');
  const nPersons = Object.keys(persons()).length;
  const nSaved = Object.keys(state.data.saved).length;
  const running = state.run && !state.run.done;
  const items = [
    ['search', 'search', 'Szukaj', running ? '…' : (state.run ? state.run.results.length || null : null)],
    ['tree', 'tree', 'Drzewo', nPersons || null],
    ['saved', 'bookmark', 'Zapisane', nSaved || null],
    ['scan', 'scroll', 'Odczyt aktu'],
    ['sources', 'database', 'Bazy i zasięg']
  ];
  const C = state.claude.status;
  const ok = aiReady();
  sb.replaceChildren(
    h('div', { class: 'brand' },
      h('div', { class: 'brand-logo', html: icon('tree', 20) }),
      h('div', null, h('div', { class: 'brand-name' }, 'Rodowód'), h('div', { class: 'brand-sub' }, 'Poszukiwanie przodków'))),
    h('div', { class: 'nav-section' }, 'Badania'),
    ...items.map(([v, ic, label, badge]) => h('div', { class: 'nav-item' + (state.view === v ? ' active' : ''), onclick: () => go(v), title: label },
      h('span', { html: icon(ic, 17) }), h('span', { class: 'nav-label' }, label), badge ? h('span', { class: 'nav-badge' }, badge) : null)),
    h('div', { class: 'nav-section' }, 'Aplikacja'),
    h('div', { class: 'nav-item' + (state.view === 'settings' ? ' active' : ''), onclick: () => go('settings'), title: 'Ustawienia' }, h('span', { html: icon('gear', 17) }), h('span', { class: 'nav-label' }, 'Ustawienia')),
    h('div', { class: 'sidebar-spacer' }),
    h('div', { class: 'agent-pill', onclick: () => { state.settingsTab = 'ai'; go('settings'); } },
      h('span', { class: 'agent-dot ' + (ok ? '' : 'off') }),
      h('div', { style: { minWidth: 0 } },
        h('div', { class: 't1' }, ok ? 'Claude połączony' : 'Claude niepołączony'),
        h('div', { class: 't2' }, ok ? (state.settings.ai.provider === 'api' ? 'Klucz API' : (C && C.email) || 'Twoje konto Claude') : 'Kliknij, aby połączyć')))
  );
}

// ───────────────────────── render ─────────────────────────
function render() {
  renderSidebar();
  const c = document.getElementById('content');
  const views = { search: viewSearch, tree: viewTree, saved: viewSaved, scan: viewScan, sources: viewSources, settings: viewSettings };
  const el = views[state.view]();
  el.classList.add('fade-in');
  c.replaceChildren(el);
  const titles = { search: 'Szukaj przodków', tree: 'Drzewo rodzinne', saved: 'Zapisane wpisy', scan: 'Odczyt aktu', sources: 'Bazy i zasięg', settings: 'Ustawienia' };
  document.getElementById('window-title').textContent = titles[state.view] + ' — Rodowód';
  if (state.view === 'sources') { ensureCoverageLoaded(); drawCoverage(); }
}

// Odświeżenie samych wyników bez przebudowy formularza (żeby nie gubić fokusu).
function renderResults() {
  renderSidebar();
  const box = document.getElementById('results-box');
  if (box) box.replaceChildren(resultsPanel()); else if (state.view === 'search') render();
}

// ════════════════════════════════ SZUKAJ ════════════════════════════════
function field(label, key, attrs = {}) {
  return h('div', { class: 'field' + (attrs.wide ? ' wide' : '') },
    h('label', null, label),
    h('input', {
      class: 'input full', value: state.form[key] || '', placeholder: attrs.placeholder || '', type: attrs.type || 'text', inputmode: attrs.inputmode,
      oninput: (e) => { state.form[key] = e.target.value; if (key === 'surname' || key === 'given') updateEstimate(); },
      onchange: (e) => { if (key === 'surname' || key === 'given') refreshVariants(); state.form[key] = e.target.value; },
      onkeydown: (e) => { if (e.key === 'Enter') { state.form[key] = e.target.value; startSearch(); } }
    }));
}

function currentQuery() {
  const s = state.settings.search;
  const f = state.form;
  const y = (v) => { const n = parseInt(v, 10); return n > 1000 && n < 2100 ? n : null; };
  return {
    given: TX.tidy(f.given), surname: TX.tidy(f.surname), given2: TX.tidy(f.given2), surname2: TX.tidy(f.surname2),
    yearFrom: y(f.yearFrom), yearTo: y(f.yearTo), place: TX.tidy(f.place),
    types: s.types.length ? s.types : ['B', 'M', 'D'], regions: s.regions, sources: s.sources, exact: s.exact,
    rid: f.rid || null, ridType: f.ridType, ridName: f.ridName, ridRegion: f.ridRegion,
    chosenVariants: { surnames: state.variants.surnames.filter((v) => v.on).map((v) => v.value), given: state.variants.given.filter((v) => v.on).map((v) => v.value) }
  };
}

function estimate(q) {
  const tasks = SEARCH.plan(q);
  const per = {};
  for (const t of tasks) { const s = SRC.AUTO_SOURCES.find((x) => x.id === t.source); per[s.host] = (per[s.host] || 0) + s.interval / 1000 + 1; }
  const secs = Math.max(0, ...Object.values(per));
  return { tasks: tasks.length, secs };
}
const fmtSecs = (s) => (s < 60 ? `ok. ${Math.max(5, Math.round(s / 5) * 5)} s` : `ok. ${Math.round(s / 60)} min`);

function updateEstimate() {
  const el = document.getElementById('estimate');
  if (!el) return;
  const q = currentQuery();
  if (!q.surname) { el.textContent = 'Wpisz nazwisko, aby zacząć.'; return; }
  const e = estimate(q);
  el.textContent = `${e.tasks} ${plural(e.tasks, 'zapytanie', 'zapytania', 'zapytań')} · ${fmtSecs(e.secs)}`;
}

function refreshVariants() {
  const f = state.form;
  const key = TX.fold(`${f.given}|${f.surname}`);
  if (state.variants.for === key) return;
  const keepOn = new Set([...state.variants.surnames, ...state.variants.given].filter((v) => v.on).map((v) => TX.fold(v.value)));
  state.variants = {
    for: key, asking: false, tips: '',
    surnames: VAR.surnameVariants(f.surname).map((v) => ({ ...v, on: keepOn.has(TX.fold(v.value)) || (state.settings.search.autoVariants && /forma (żeńska|męska)/.test(v.note)) })),
    given: VAR.givenVariants(f.given).map((v) => ({ ...v, on: keepOn.has(TX.fold(v.value)) }))
  };
  const box = document.getElementById('variants-box');
  if (box) box.replaceChildren(variantsPanel());
  updateEstimate();
}

async function askVariants(btn) {
  if (!state.form.surname) { toast('Najpierw wpisz nazwisko.', 'info'); return; }
  if (!needAi()) return;
  await busy(btn, async () => {
    try {
      const r = AI.parseVariants((await aiRun(AI.variantsTask({ given: state.form.given, surname: state.form.surname, region: state.form.place }))).text);
      const have = new Set([TX.fold(state.form.surname), ...state.variants.surnames.map((v) => TX.fold(v.value))]);
      for (const v of r.surnames) if (!have.has(TX.fold(v.value))) { state.variants.surnames.push({ ...v, on: false, ai: true }); have.add(TX.fold(v.value)); }
      const haveG = new Set([TX.fold(state.form.given), ...state.variants.given.map((v) => TX.fold(v.value))]);
      for (const v of r.given) if (!haveG.has(TX.fold(v.value))) { state.variants.given.push({ ...v, on: false, ai: true }); haveG.add(TX.fold(v.value)); }
      state.variants.tips = r.tips;
      document.getElementById('variants-box').replaceChildren(variantsPanel());
    } catch (e) { errToast(e); }
  }, 'Claude myśli…');
}

function variantsPanel() {
  const V = state.variants;
  if (!state.form.surname) return h('div');
  const chip = (v) => h('button', {
    class: 'vchip' + (v.on ? ' on' : '') + (v.ai ? ' ai' : ''), title: v.note || '', type: 'button',
    onclick: (e) => { v.on = !v.on; e.currentTarget.classList.toggle('on', v.on); updateEstimate(); }
  }, v.on ? iconEl('check', 12) : null, v.value, h('small', null, v.note));
  return h('div', { class: 'variants' },
    h('div', { class: 'variants-head' }, iconEl('wand', 14), h('b', null, 'Szukaj też wariantów'), h('span', { class: 'muted small' }, ' – zaznacz, które dołączyć'),
      h('span', { class: 'spacer' }), h('button', { class: 'btn sm', type: 'button', onclick: (e) => askVariants(e.currentTarget) }, iconEl('sparkles', 13), 'Zapytaj Claude o warianty')),
    V.surnames.length ? h('div', { class: 'vrow' }, h('span', { class: 'vlabel' }, 'Nazwisko'), V.surnames.map(chip)) : null,
    V.given.length ? h('div', { class: 'vrow' }, h('span', { class: 'vlabel' }, 'Imię'), V.given.map(chip)) : null,
    !V.surnames.length && !V.given.length ? h('div', { class: 'muted small', style: { padding: '4px 2px' } }, 'Brak podpowiedzi offline dla tego nazwiska – zapytaj Claude.') : null,
    V.tips ? h('div', { class: 'note-box', style: { marginTop: '8px' } }, iconEl('info', 14), h('span', null, V.tips)) : null);
}

function typeToggles() {
  const s = state.settings.search;
  return h('div', { class: 'chips-row' }, ['B', 'M', 'D'].map((t) => h('button', {
    type: 'button', class: 'tchip' + (s.types.includes(t) ? ' on' : ''),
    onclick: async () => {
      let types = s.types.includes(t) ? s.types.filter((x) => x !== t) : [...s.types, t];
      if (!types.length) types = [t];
      await saveSettings({ search: { types } }, true); render();
    }
  }, iconEl(TYPE_ICON[t], 14), TYPE_SHORT[t])));
}

function sourceToggles() {
  const s = state.settings.search;
  return h('div', { class: 'chips-row' }, SRC.AUTO_SOURCES.map((src) => h('button', {
    type: 'button', class: 'tchip' + (s.sources[src.id] ? ' on' : ''), title: src.desc,
    onclick: async () => { await saveSettings({ search: { sources: { [src.id]: !s.sources[src.id] } } }, true); render(); }
  }, h('span', { class: 'sdot', style: { background: src.color } }), src.name)));
}

function regionPicker() {
  const s = state.settings.search;
  const label = s.regions.length ? s.regions.map((c) => SRC.REGION_NAME[c]).join(', ') : 'wszystkie regiony (21)';
  return h('button', { type: 'button', class: 'btn region-btn', onclick: openRegions, title: label }, iconEl('globe', 14), h('span', { class: 'ellipsis' }, 'Geneteka: ' + label), iconEl('chevronR', 12));
}

function openRegions() {
  const sel = new Set(state.settings.search.regions);
  const list = h('div', { class: 'region-grid' }, SRC.REGIONS.map((r) => h('label', { class: 'check' },
    h('input', { type: 'checkbox', checked: sel.has(r.code), onchange: (e) => { if (e.target.checked) sel.add(r.code); else sel.delete(r.code); } }), r.name)));
  sheet({
    title: 'Regiony Geneteki',
    subtitle: 'Geneteka przeszukuje każdy region osobno. Mniej regionów = szybsze wyniki. Brak zaznaczenia = wszystkie.',
    body: list,
    actions: [{ label: 'Wszystkie', onClick: async () => { await saveSettings({ search: { regions: [] } }, true); render(); } }, { label: 'Zapisz', kind: 'primary', onClick: async () => { await saveSettings({ search: { regions: [...sel] } }, true); render(); } }]
  });
}

function viewSearch() {
  const f = state.form;
  const running = state.run && !state.run.done;
  refreshVariantsSilently();
  return h('div', null,
    h('div', { class: 'toolbar' }, h('h1', null, 'Szukaj przodków'), h('div', { class: 'spacer' }),
      state.run ? h('button', { class: 'btn', onclick: clearSearch }, iconEl('refresh', 14), 'Nowe wyszukiwanie') : null),
    h('div', { class: 'page' },
      !aiReady() && !isMobile() && state.claude.status ? h('div', { class: 'card connect-banner' },
        h('div', { class: 'acc-logo', html: icon('sparkles', 22) }),
        h('div', { style: { flex: 1 } }, h('div', { class: 'acc-title' }, 'Połącz z kontem Claude'), h('div', { class: 'muted small' }, 'Claude podpowie warianty nazwisk, odczyta skany aktów (łacina, rosyjski, niemiecki) i zaplanuje dalsze poszukiwania. Wyszukiwanie w bazach działa także bez tego.')),
        h('button', { class: 'btn primary', onclick: () => { state.settingsTab = 'ai'; go('settings'); } }, 'Połącz')) : null,
      h('div', { class: 'card card-pad search-card' },
        f.rid ? h('div', { class: 'note-box', style: { marginBottom: '12px' } }, iconEl('info', 14),
          h('span', null, `Szukasz tylko w księdze: ${f.ridName} (${TYPE_SHORT[f.ridType]}).`),
          h('span', { class: 'spacer' }), h('button', { class: 'btn plain sm', onclick: () => { delete f.rid; render(); } }, 'Szukaj wszędzie')) : null,
        h('div', { class: 'form-grid' },
          field('Nazwisko', 'surname', { placeholder: 'np. Kowalski' }),
          field('Imię', 'given', { placeholder: 'np. Jan (opcjonalnie)' }),
          field('Lata od', 'yearFrom', { placeholder: 'np. 1820', inputmode: 'numeric' }),
          field('do', 'yearTo', { placeholder: 'np. 1900', inputmode: 'numeric' })),
        h('details', { class: 'more', open: !!(f.surname2 || f.given2 || f.place) || null },
          h('summary', null, 'Druga osoba (małżonek, matka) i miejscowość'),
          h('div', { class: 'form-grid', style: { marginTop: '10px' } },
            field('Nazwisko 2. osoby', 'surname2', { placeholder: 'np. nazwisko panieńskie matki' }),
            field('Imię 2. osoby', 'given2', { placeholder: 'opcjonalnie' }),
            field('Miejscowość (BaSIA)', 'place', { placeholder: 'np. Kalisz', wide: true }))),
        h('div', { class: 'opts-row' }, h('span', { class: 'opt-label' }, 'Akty'), typeToggles()),
        h('div', { class: 'opts-row' }, h('span', { class: 'opt-label' }, 'Bazy'), sourceToggles(), regionPicker()),
        h('div', { id: 'variants-box' }, variantsPanel()),
        h('div', { class: 'search-actions' },
          h('span', { id: 'estimate', class: 'muted small' }),
          h('span', { class: 'spacer' }),
          running ? h('button', { class: 'btn danger lg', onclick: () => state.searcher && state.searcher.cancel() }, iconEl('stop', 14), 'Zatrzymaj')
            : h('button', { class: 'btn primary lg', onclick: startSearch }, iconEl('search', 16), 'Szukaj we wszystkich bazach'))),
      h('div', { id: 'results-box' }, resultsPanel()),
      !state.run ? startPanel() : null));
}

function refreshVariantsSilently() {
  const f = state.form;
  const key = TX.fold(`${f.given}|${f.surname}`);
  if (state.variants.for !== key) {
    state.variants = { for: key, asking: false, tips: '', surnames: VAR.surnameVariants(f.surname).map((v) => ({ ...v, on: state.settings.search.autoVariants && /forma (żeńska|męska)/.test(v.note) })), given: VAR.givenVariants(f.given).map((v) => ({ ...v, on: false })) };
  }
  setTimeout(updateEstimate, 0);
}

function startPanel() {
  const hist = state.data.history.slice(0, 8);
  return h('div', { class: 'grid grid-2', style: { marginTop: '16px' } },
    h('div', { class: 'card card-pad' },
      h('div', { class: 'card-title' }, iconEl('clock', 16), 'Ostatnie wyszukiwania'),
      hist.length ? hist.map((x) => h('div', { class: 'hist-item', onclick: () => { Object.assign(state.form, x.form); delete state.form.rid; render(); startSearch(); } },
        h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { style: { fontWeight: 550 } }, TX.tidy(`${x.form.given || ''} ${x.form.surname}`) + (x.form.surname2 ? ` + ${x.form.surname2}` : '')),
          h('div', { class: 'muted small' }, [x.form.yearFrom || x.form.yearTo ? `${x.form.yearFrom || '…'}–${x.form.yearTo || '…'}` : null, `${x.count} ${plural(x.count, 'wynik', 'wyniki', 'wyników')}`, new Date(x.at).toLocaleDateString('pl-PL')].filter(Boolean).join(' · '))),
        iconEl('chevronR', 14)))
        : h('div', { class: 'empty' }, 'Tu pojawią się Twoje wyszukiwania.')),
    h('div', { class: 'card card-pad' },
      h('div', { class: 'card-title' }, iconEl('info', 16), 'Jak szukać skutecznie'),
      h('ul', { class: 'bullets' },
        h('li', null, 'Zacznij od najmłodszego pewnego przodka – np. ślubu dziadków – i cofaj się pokoleniami.'),
        h('li', null, 'Wpis ślubu zwykle podaje rodziców nowożeńców: przyciski „Szukaj ślubu rodziców” i „Szukaj chrztu pana młodego” ułożą kolejne zapytanie.'),
        h('li', null, 'Nazwisko kobiety szukaj w formie panieńskiej; aplikacja dołącza formy -ska/-ski.'),
        h('li', null, 'Brak wyniku nie znaczy, że aktu nie ma – sprawdź w „Bazy i zasięg”, czy parafia i lata są zindeksowane.'),
        h('li', null, 'Indeks to drogowskaz – zawsze otwórz skan aktu i odczytaj go (pomoże „Odczyt aktu”).'))));
}

function clearSearch() {
  if (state.searcher) state.searcher.cancel();
  state.run = null; state.searcher = null;
  state.filter = { text: '', type: 'all', source: 'all', sort: 'score' };
  render();
}

async function startSearch() {
  const q = currentQuery();
  if (!q.surname) { toast('Wpisz nazwisko.', 'info'); return; }
  if (!Object.values(q.sources).some(Boolean)) { toast('Włącz co najmniej jedną bazę.', 'info'); return; }
  if (state.searcher) state.searcher.cancel();
  const s = state.settings.search;
  const searcher = new SEARCH.Search({
    http: (req) => api.http(req),
    settings: { maxPages: s.maxPages, poznanThreshold: s.poznanThreshold, basiaSimilarity: s.basiaSimilarity, paceScale: state.devPace || 1 },
    onUpdate: (snap) => { if (state.searcher === searcher) { state.run = snap; scheduleResults(); } }
  });
  state.searcher = searcher;
  state.filter = { text: '', type: 'all', source: 'all', sort: 'score' };
  const p = searcher.run(q);
  render();
  const snap = await p;
  if (state.searcher !== searcher) return;
  state.run = snap;
  const errors = snap.tasks.filter((t) => t.status === 'error');
  state.data.history = [{ at: new Date().toISOString(), form: { ...state.form, rid: undefined }, count: snap.results.length }, ...state.data.history.filter((x) => JSON.stringify(x.form) !== JSON.stringify({ ...state.form, rid: undefined }))].slice(0, 40);
  saveData(['history']);
  render();
  if (errors.length === snap.tasks.length && errors.length) toast('Żadna baza nie odpowiedziała: ' + errors[0].message, 'error', 9000);
  else toast(`Znaleziono ${snap.results.length} ${plural(snap.results.length, 'wpis', 'wpisy', 'wpisów')}`, snap.results.length ? 'success' : 'info');
}

let resultsTimer = null;
function scheduleResults() { if (resultsTimer) return; resultsTimer = setTimeout(() => { resultsTimer = null; renderResults(); }, 250); }

function filteredResults() {
  const R = state.run;
  if (!R) return [];
  const F = state.filter;
  const t = TX.fold(F.text);
  let list = R.results.filter((r) => (F.type === 'all' || r.type === F.type) && (F.source === 'all' || r.source === F.source));
  if (t) list = list.filter((r) => TX.fold([r.title, r.father, r.mother, r.parish, r.place, ...(r.notes || []), ...(r.persons || []).map((p) => p.parents || '')].join(' ')).includes(t));
  return SEARCH.sortResults(list, R.query, F.sort);
}

function resultsPanel() {
  const R = state.run;
  if (!R) return h('div');
  const running = !R.done;
  const list = filteredResults();
  const bySource = {};
  for (const t of R.tasks) { const b = (bySource[t.source] = bySource[t.source] || { done: 0, total: 0, found: 0, errors: [], warns: [], running: false }); b.total++; if (!['pending', 'running'].includes(t.status)) b.done++; if (t.status === 'running') b.running = true; b.found += t.found; if (t.status === 'error') b.errors.push(t); if (t.status === 'warn' || t.message) b.warns.push(t); }
  const counts = { B: 0, M: 0, D: 0, O: 0 };
  for (const r of R.results) counts[r.type] = (counts[r.type] || 0) + 1;

  return h('div', null,
    h('div', { class: 'card card-pad progress-card' },
      h('div', { class: 'prog-head' },
        running ? spinner(16) : iconEl('checkCircle', 18, 'ok-ic'),
        h('b', null, running ? 'Przeszukuję bazy…' : `Gotowe – ${R.results.length} ${plural(R.results.length, 'wpis', 'wpisy', 'wpisów')}`),
        h('span', { class: 'muted small' }, ` · ${Math.round(R.progress * 100)}% zapytań`),
        h('span', { class: 'spacer' }),
        h('button', { class: 'btn plain sm', onclick: () => { state.showTasks = !state.showTasks; renderResults(); } }, state.showTasks ? 'Ukryj szczegóły' : 'Szczegóły')),
      h('div', { class: 'progress' }, h('div', { style: { width: Math.round(R.progress * 100) + '%' } })),
      h('div', { class: 'src-status' }, Object.entries(bySource).map(([id, b]) => h('div', { class: 'src-pill' },
        h('span', { class: 'sdot', style: { background: SRC.AUTO_SOURCES.find((s) => s.id === id).color } }),
        h('b', null, SOURCE_NAME[id]),
        h('span', { class: 'muted' }, ` ${b.found} · ${b.done}/${b.total}`),
        b.running ? spinner(11) : null,
        b.errors.length ? h('span', { class: 'chip red', title: b.errors[0].message }, `${b.errors.length} ${plural(b.errors.length, 'błąd', 'błędy', 'błędów')}`) : null))),
      state.showTasks ? h('div', { class: 'task-list' }, R.tasks.map((t) => h('div', { class: 'task ' + t.status },
        h('span', { class: 'task-st' }, { pending: '○', running: '◌', done: '✓', error: '✕', warn: '!', cancelled: '–' }[t.status]),
        h('span', { class: 'task-l' }, `${SOURCE_NAME[t.source]} · ${t.label}`),
        h('span', { class: 'muted' }, t.total != null ? ` ${t.found}${t.total > t.found ? ' z ' + t.total : ''}` : ''),
        t.message ? h('span', { class: 'task-msg' }, t.message) : null,
        t.publicUrl ? h('button', { class: 'btn plain sm', onclick: () => api.openExternal(t.publicUrl) }, iconEl('external', 12)) : null))) : null,
      [...new Map(Object.values(bySource).flatMap((b) => b.warns).filter((t) => t.message).map((t) => [t.source + t.message, t])).values()].slice(0, 3).map((t) => h('div', { class: 'note-box warn', style: { marginTop: '8px' } }, iconEl('warn', 14), h('span', null, `${SOURCE_NAME[t.source]}: ${t.message}`)))),
    R.results.length ? h('div', { class: 'card results-card' },
      h('div', { class: 'filterbar' },
        h('input', { class: 'input', placeholder: 'Filtruj: imię, rodzic, parafia…', value: state.filter.text, style: { flex: 1, minWidth: '160px' }, oninput: (e) => { state.filter.text = e.target.value; clearTimeout(window._ft); window._ft = setTimeout(() => { const b = document.getElementById('rows-box'); if (b) b.replaceChildren(rowsTable(filteredResults())); }, 200); } }),
        segmented([{ value: 'all', label: `Wszystkie ${R.results.length}` }, ...['B', 'M', 'D'].filter((t) => counts[t]).map((t) => ({ value: t, label: `${TYPE_SHORT[t]} ${counts[t]}` }))], state.filter.type, (v) => { state.filter.type = v; renderResults(); }),
        select([{ value: 'all', label: 'Wszystkie bazy' }, ...Object.keys(SOURCE_NAME).filter((k) => R.results.some((r) => r.source === k)).map((k) => ({ value: k, label: SOURCE_NAME[k] }))], state.filter.source, (v) => { state.filter.source = v; renderResults(); }),
        select([{ value: 'score', label: 'Najtrafniejsze' }, { value: 'year', label: 'Wg roku' }, { value: 'place', label: 'Wg parafii' }], state.filter.sort, (v) => { state.filter.sort = v; renderResults(); }),
        h('button', { class: 'btn', title: 'Eksport do CSV (Excel)', onclick: () => exportCsv(list) }, iconEl('download', 14), 'CSV')),
      h('div', { id: 'rows-box' }, rowsTable(list))) : (R.done ? h('div', { class: 'card card-pad empty' }, iconEl('search', 28), h('p', { style: { marginTop: '8px' } }, 'Nic nie znaleziono w zindeksowanych księgach.'), h('p', { class: 'muted small' }, 'Spróbuj bez imienia, z szerszym zakresem lat albo z wariantami nazwiska. Sprawdź też, czy parafia jest zindeksowana (Bazy i zasięg).')) : null),
    R.done || R.results.length ? linkSourcesCard(R.query) : null);
}

function rowsTable(list) {
  if (!list.length) return h('div', { class: 'empty' }, 'Brak wpisów pasujących do filtra.');
  const max = 400;
  return h('div', null,
    h('div', { class: 'rec-list' }, list.slice(0, max).map(recRow)),
    list.length > max ? h('div', { class: 'muted small', style: { padding: '10px 16px' } }, `Pokazano ${max} z ${list.length} – zawęź filtrem lub eksportuj do CSV.`) : null);
}

function recRow(r) {
  const saved = !!state.data.saved[r.key];
  const parents = r.type === 'M' ? (r.persons || []).map((p) => p.parents).filter(Boolean).join(' · ') : [r.father && 'ojciec: ' + r.father, r.mother && 'matka: ' + r.mother].filter(Boolean).join(', ');
  return h('div', { class: 'rec', onclick: () => openRecord(r) },
    h('div', { class: 'rec-ic t-' + r.type, html: icon(TYPE_ICON[r.type] || 'doc', 16) }),
    h('div', { class: 'rec-year' }, h('b', null, r.year || '—'), h('small', null, TYPE_SHORT[r.type] || '')),
    h('div', { class: 'rec-main' },
      h('div', { class: 'rec-title' }, r.title, r.match != null && r.match < 100 ? h('span', { class: 'chip orange', title: 'Podobieństwo zapisu' }, r.match + '%') : null),
      parents ? h('div', { class: 'rec-sub' }, parents) : null,
      h('div', { class: 'rec-meta' }, [r.parish, r.place && r.place !== r.parish ? r.place : null, r.entry ? 'akt ' + r.entry : null, r.date].filter(Boolean).join(' · '))),
    h('div', { class: 'rec-side' },
      h('span', { class: 'chip ' + SOURCE_CHIP[r.source] }, SOURCE_NAME[r.source]),
      (r.links || []).some((l) => /Skan/.test(l.label)) ? h('span', { class: 'chip teal', title: 'Jest skan' }, iconEl('photo', 11), 'skan') : null,
      h('button', { class: 'icon-btn' + (saved ? ' on' : ''), title: saved ? 'Usuń z zapisanych' : 'Zapisz', onclick: (e) => { e.stopPropagation(); toggleSaved(r); e.currentTarget.classList.toggle('on', !!state.data.saved[r.key]); renderSidebar(); }, html: icon('bookmark', 15) })));
}

function linkSourcesCard(q) {
  return h('div', { class: 'card card-pad', style: { marginTop: '16px' } },
    h('div', { class: 'card-title' }, iconEl('link', 16), 'Szukaj dalej w innych serwisach', h('span', { class: 'muted small', style: { fontWeight: 400 } }, ' – otworzą się w przeglądarce')),
    h('div', { class: 'link-grid' }, SRC.LINK_SOURCES.map((s) => h('button', { class: 'link-src', onclick: () => api.openExternal(s.url(q)) },
      h('div', { class: 'ls-name' }, s.name, iconEl('external', 12)), h('div', { class: 'muted small' }, s.desc)))));
}

function toggleSaved(r) {
  if (state.data.saved[r.key]) delete state.data.saved[r.key];
  else state.data.saved[r.key] = { ...r, savedAt: new Date().toISOString() };
  saveData(['saved']);
}

async function exportCsv(list) {
  try {
    const name = `Rodowód ${TX.tidy(state.form.surname) || 'wyniki'} ${new Date().toISOString().slice(0, 10)}.csv`;
    const r = await api.saveFile({ name, text: SEARCH.toCsv(list), filters: [{ name: 'CSV (Excel)', extensions: ['csv'] }] });
    if (r) toast('Zapisano: ' + r.path, 'success');
  } catch (e) { errToast(e); }
}

// ── szczegóły wpisu ──
function openRecord(r) {
  const P = (r.persons || []);
  const roleName = (role) => ({ child: 'Dziecko', deceased: 'Zmarły/a', groom: 'Pan młody', bride: 'Panna młoda', father: 'Ojciec', mother: 'Matka', person: 'Osoba' }[role] || role);
  const body = h('div', null,
    h('div', { class: 'rec-detail-head' },
      h('div', { class: 'rec-ic big t-' + r.type, html: icon(TYPE_ICON[r.type] || 'doc', 22) }),
      h('div', null, h('div', { class: 'muted small' }, `${SRC.TYPE_LABEL[r.type] || 'Wpis'} · ${SOURCE_NAME[r.source]}`), h('h3', null, r.title))),
    h('table', { class: 'tbl kv' }, h('tbody', null,
      [['Rok', r.year], ['Data', r.date], ['Parafia / urząd', r.parish], ['Miejscowość', r.place !== r.parish ? r.place : ''], ['Numer aktu', r.entry], ['Region', r.regionName], ['Księgi przechowuje', [r.custodian, r.custodianAddress].filter(Boolean).join(', ')]]
        .filter(([, v]) => v).map(([k, v]) => h('tr', null, h('th', null, k), h('td', null, String(v)))))),
    P.length ? h('div', { class: 'persons-box' }, P.map((p) => h('div', { class: 'person-line' },
      h('span', { class: 'chip' }, roleName(p.role)), h('b', null, p.name || '?'), p.age ? h('span', { class: 'muted' }, ` (${p.age} lat)`) : null,
      p.parents ? h('div', { class: 'muted small', style: { marginLeft: '4px' } }, 'rodzice: ' + p.parents) : null))) : null,
    (r.notes || []).length ? h('div', { class: 'notes-box' }, h('div', { class: 'muted small' }, 'Uwagi z indeksu'), h('ul', { class: 'bullets' }, r.notes.map((n) => h('li', null, n)))) : null,
    h('div', { class: 'link-row' },
      (r.links || []).map((l) => h('button', { class: 'btn sm', onclick: () => api.openExternal(l.url) }, iconEl(/Skan/.test(l.label) ? 'photo' : 'external', 13), l.label)),
      r.publicUrl && !(r.links || []).some((l) => l.url === r.publicUrl) ? h('button', { class: 'btn sm', onclick: () => api.openExternal(r.publicUrl) }, iconEl('external', 13), 'Otwórz w ' + SOURCE_NAME[r.source]) : null),
    h('div', { class: 'note-box', style: { marginTop: '12px' } }, iconEl('info', 14), h('span', null, 'Indeks to drogowskaz, nie dowód. Otwórz skan, odczytaj akt i cytuj sygnaturę z archiwum.')));
  const s = sheet({
    title: 'Szczegóły wpisu', body, wide: true,
    actions: [
      { label: state.data.saved[r.key] ? 'Usuń z zapisanych' : 'Zapisz wpis', onClick: () => { toggleSaved(r); renderResults(); if (state.view === 'saved') render(); } },
      ...followUps(r).map((fu) => ({ label: fu.label, onClick: () => { applyFollowUp(fu.query); } })),
      { label: 'Dodaj do drzewa', kind: 'primary', onClick: () => { setTimeout(() => addToTree(r), 250); } }
    ]
  });
  return s;
}

// Kolejne kroki z wpisu: rodzice z aktu urodzenia → ich ślub; nowożeńcy → ich chrzty.
function followUps(r) {
  const out = [];
  const yr = r.year;
  if ((r.type === 'B' || r.type === 'D') && r.father) {
    const fp = TREE.splitName(r.father, r.surname) || {};
    const mp = r.mother ? TREE.splitName(r.mother, '') : null;
    out.push({ label: 'Szukaj ślubu rodziców', query: { surname: fp.surname || r.surname, given: fp.given || '', surname2: mp ? mp.surname : '', given2: mp ? mp.given : '', yearFrom: yr ? yr - (r.type === 'B' ? 25 : 60) : '', yearTo: yr || '', types: ['M'] } });
  }
  if (r.type === 'M') {
    const g = (r.persons || []).find((p) => p.role === 'groom');
    const b = (r.persons || []).find((p) => p.role === 'bride');
    if (g && b) out.push({ label: 'Szukaj dzieci tej pary', query: { surname: g.surname, given: '', surname2: b.surname, given2: '', yearFrom: yr || '', yearTo: yr ? yr + 30 : '', types: ['B'] } });
    if (g) {
      const age = parseInt(g.age, 10);
      out.push({ label: 'Szukaj chrztu pana młodego', query: { surname: g.surname, given: (g.given || '').split(' ')[0], surname2: '', given2: '', yearFrom: yr ? (age ? yr - age - 2 : yr - 45) : '', yearTo: yr ? (age ? yr - age + 2 : yr - 16) : '', types: ['B'] } });
    }
  }
  return out.slice(0, 2);
}

async function applyFollowUp(q) {
  Object.assign(state.form, { given: q.given || '', surname: q.surname || '', given2: q.given2 || '', surname2: q.surname2 || '', yearFrom: q.yearFrom ? String(q.yearFrom) : '', yearTo: q.yearTo ? String(q.yearTo) : '' });
  delete state.form.rid;
  if (q.types) await saveSettings({ search: { types: q.types } }, true);
  state.view = 'search';
  render();
  document.getElementById('content').scrollTop = 0;
  startSearch();
}

// ════════════════════════════════ DRZEWO ════════════════════════════════
function addToTree(r, presetRole) {
  const roles = (r.persons || []).filter((p) => p.name && p.name !== '?');
  let role = presetRole || (roles[0] && roles[0].role) || 'person';
  let target = 'new';
  let withParents = true, withSpouse = true;
  const bodyEl = h('div');
  const draw = () => {
    const base = TREE.fromRecord(r, role);
    const sim = TREE.similar(persons(), base.given, base.surname);
    const par = TREE.parentsFromRecord(r, role);
    const hasPar = par.father || par.mother;
    const spouseRole = role === 'groom' ? 'bride' : role === 'bride' ? 'groom' : null;
    bodyEl.replaceChildren(
      roles.length > 1 ? h('div', { class: 'field' }, h('label', null, 'Kogo dodać z tego wpisu?'), segmented(roles.map((p) => ({ value: p.role, label: `${p.name} (${TREE.ROLE_LABEL[p.role] || p.role})` })), role, (v) => { role = v; target = 'new'; draw(); })) : null,
      h('div', { class: 'field' }, h('label', null, 'Osoba w drzewie'),
        h('div', { class: 'pick-list' },
          h('label', { class: 'check' }, h('input', { type: 'radio', name: 'tgt', checked: target === 'new', onchange: () => { target = 'new'; } }), `Nowa osoba: ${TREE.fullName(base)}`),
          sim.map((p) => h('label', { class: 'check' }, h('input', { type: 'radio', name: 'tgt', checked: target === p.id, onchange: () => { target = p.id; } }), `Dołącz do: ${TREE.fullName(p)} ${TREE.lifespan(p)}`)))),
      hasPar ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: withParents, onchange: (e) => { withParents = e.target.checked; } }), `Dodaj też rodziców ze wpisu: ${[par.father && TREE.fullName(par.father), par.mother && TREE.fullName(par.mother)].filter(Boolean).join(' i ')}`) : null,
      spouseRole && roles.find((p) => p.role === spouseRole) ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: withSpouse, onchange: (e) => { withSpouse = e.target.checked; } }), `Dodaj też współmałżonka: ${roles.find((p) => p.role === spouseRole).name}`) : null,
      h('p', { class: 'muted small', style: { marginTop: '10px' } }, 'Wpis zostanie dołączony do osoby jako źródło – z linkiem do skanu i indeksu.'));
  };
  draw();
  sheet({
    title: 'Dodaj do drzewa', body: bodyEl,
    actions: [{ label: 'Anuluj' }, {
      label: 'Dodaj', kind: 'primary', onClick: () => {
        const P = persons();
        const base = TREE.fromRecord(r, role);
        let id;
        if (target === 'new') { const p = TREE.person(base); P[p.id] = p; id = p.id; } else { id = target; mergeInto(P[id], base); }
        if (withParents) {
          const par = TREE.parentsFromRecord(r, role);
          for (const [k, pr] of [['fatherId', par.father], ['motherId', par.mother]]) {
            if (!pr || P[id][k]) continue;
            const sex = k === 'fatherId' ? 'M' : 'F';
            const np = TREE.person({ given: pr.given, surname: pr.surname, sex, sources: [TREE.sourceRef(r)], notes: pr.deceased ? 'Wg wpisu nie żył/a w chwili zdarzenia.' : '' });
            P[np.id] = np; P[id][k] = np.id;
          }
          const f = P[P[id].fatherId], m = P[P[id].motherId];
          if (f && m && !(f.spouses || []).some((s) => s.id === m.id)) TREE.marry(P, f.id, m.id);
        }
        const spouseRole = role === 'groom' ? 'bride' : role === 'bride' ? 'groom' : null;
        if (withSpouse && spouseRole && (r.persons || []).find((p) => p.role === spouseRole)) {
          const sb = TREE.fromRecord(r, spouseRole);
          const ex = TREE.similar(P, sb.given, sb.surname).find((p) => (p.spouses || []).some((s) => s.id === id));
          let sid = ex && ex.id;
          if (!sid) { const sp = TREE.person(sb); P[sp.id] = sp; sid = sp.id; }
          TREE.marry(P, id, sid, { date: r.date || (r.year ? String(r.year) : ''), place: r.parish || '' });
          const par2 = TREE.parentsFromRecord(r, spouseRole);
          if (withParents) for (const [k, pr] of [['fatherId', par2.father], ['motherId', par2.mother]]) {
            if (!pr || P[sid][k]) continue;
            const np = TREE.person({ given: pr.given, surname: pr.surname, sex: k === 'fatherId' ? 'M' : 'F', sources: [TREE.sourceRef(r)] });
            P[np.id] = np; P[sid][k] = np.id;
          }
        }
        if (!state.data.rootId) state.data.rootId = id;
        saveData(['persons', 'rootId']);
        toast('Dodano do drzewa', 'success');
        renderSidebar();
      }
    }]
  });
}

function mergeInto(p, base) {
  if (!p) return;
  for (const k of ['given', 'surname']) if (!p[k]) p[k] = base[k];
  if (p.sex === 'U' && base.sex) p.sex = base.sex;
  for (const ev of ['birth', 'death']) if (base[ev]) { p[ev] = p[ev] || { date: '', place: '' }; if (!p[ev].date || /^ok\./.test(p[ev].date)) p[ev].date = base[ev].date || p[ev].date; if (!p[ev].place) p[ev].place = base[ev].place; }
  for (const s of base.sources || []) if (!(p.sources || []).some((x) => x.key === s.key)) p.sources.push(s);
  p.updatedAt = new Date().toISOString();
}

function viewTree() {
  const P = persons();
  const all = Object.values(P);
  if (!all.length) {
    return h('div', null,
      h('div', { class: 'toolbar' }, h('h1', null, 'Drzewo rodzinne'), h('div', { class: 'spacer' }), importButton()),
      h('div', { class: 'page' }, h('div', { class: 'card card-pad empty big-empty' },
        h('div', { class: 'empty-ic', html: icon('tree', 40) }),
        h('h2', null, 'Zacznij od siebie albo od najstarszego pewnego przodka'),
        h('p', { class: 'muted' }, 'Dodaj osobę ręcznie albo dodawaj wpisy z wyników wyszukiwania – aplikacja sama połączy rodziców, małżonków i źródła.'),
        h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'center', marginTop: '14px' } },
          h('button', { class: 'btn primary lg', onclick: () => editPerson(null) }, iconEl('plus', 15), 'Dodaj osobę'),
          h('button', { class: 'btn lg', onclick: () => go('search') }, iconEl('search', 15), 'Szukaj w bazach')))));
  }
  if (!state.data.rootId || !P[state.data.rootId]) state.data.rootId = all[0].id;
  const rootP = P[state.data.rootId];
  const gens = TREE.ancestors(P, state.data.rootId, isMobile() ? 3 : 4);
  const q = TX.fold(state.treeQuery);
  const filtered = all.filter((p) => !q || TX.fold(TREE.fullName(p)).includes(q)).sort((a, b) => (a.surname || '').localeCompare(b.surname || '', 'pl') || (a.given || '').localeCompare(b.given || '', 'pl'));
  const kids = TREE.children(P, rootP.id);
  return h('div', null,
    h('div', { class: 'toolbar' }, h('h1', null, 'Drzewo rodzinne'), h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: () => editPerson(null) }, iconEl('plus', 14), 'Osoba'),
      h('button', { class: 'btn', onclick: exportGedcom, title: 'GEDCOM – do MyHeritage, Ancestry, Gramps, FamilySearch' }, iconEl('download', 14), 'GEDCOM'),
      h('button', { class: 'btn', onclick: exportBackup }, iconEl('upload', 14), 'Kopia')),
    h('div', { class: 'page tree-page' },
      h('div', { class: 'tree-layout' },
        h('div', { class: 'card card-pad pedigree-card' },
          h('div', { class: 'card-title' }, iconEl('tree', 16), 'Przodkowie: ', TREE.fullName(rootP),
            h('span', { class: 'spacer' }),
            kids.length ? select([{ value: '', label: 'Przejdź do dziecka…' }, ...kids.map((k) => ({ value: k.id, label: TREE.fullName(k) }))], '', (v) => { if (v) { state.data.rootId = v; saveData(['rootId']); render(); } }) : null),
          h('div', { class: 'pedigree-wrap' },
            h('div', { class: 'pedigree labels', style: { gridTemplateColumns: `repeat(${gens.length}, minmax(140px, 1fr))` } }, gens.map((g, gi) => h('div', { class: 'gen-label' }, ['Osoba', 'Rodzice', 'Dziadkowie', 'Pradziadkowie'][gi]))),
            h('div', { class: 'pedigree', style: { gridTemplateColumns: `repeat(${gens.length}, minmax(140px, 1fr))`, height: Math.max(300, gens[gens.length - 1].length * 70) + 'px' } }, gens.map((g, gi) => h('div', { class: 'gen' },
              g.map((p, i) => h('div', { class: 'slot' }, pedCard(p, gi, i, gens))))))),
          h('p', { class: 'muted small', style: { marginTop: '10px' } }, 'Kliknij osobę, aby zobaczyć szczegóły. Puste pole = brakujący przodek: kliknij, aby go dodać albo wyszukać.')),
        h('div', { class: 'card people-list' },
          h('div', { class: 'filterbar' }, h('input', { class: 'input', placeholder: `Szukaj wśród ${all.length} ${plural(all.length, 'osoby', 'osób', 'osób')}…`, value: state.treeQuery, style: { flex: 1 }, oninput: (e) => { state.treeQuery = e.target.value; const b = document.getElementById('plist'); if (b) b.replaceChildren(...peopleRows()); } })),
          h('div', { id: 'plist', class: 'plist' }, ...peopleRows(filtered))))));
}

function peopleRows(list) {
  const P = persons();
  const q = TX.fold(state.treeQuery);
  const arr = list || Object.values(P).filter((p) => !q || TX.fold(TREE.fullName(p)).includes(q)).sort((a, b) => (a.surname || '').localeCompare(b.surname || '', 'pl'));
  return arr.map((p) => h('div', { class: 'prow' + (p.id === state.data.rootId ? ' active' : ''), onclick: () => openPerson(p.id) },
    h('div', { class: 'avatar ' + (p.sex === 'F' ? 'f' : p.sex === 'M' ? 'm' : '') }, (p.given || '?').charAt(0)),
    h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'ellipsis', style: { fontWeight: 550 } }, TREE.fullName(p)), h('div', { class: 'muted small' }, [TREE.lifespan(p), (p.sources || []).length ? `${p.sources.length} ${plural(p.sources.length, 'źródło', 'źródła', 'źródeł')}` : null].filter(Boolean).join(' · ') || '—')),
    h('button', { class: 'icon-btn', title: 'Pokaż przodków tej osoby', onclick: (e) => { e.stopPropagation(); state.data.rootId = p.id; saveData(['rootId']); render(); }, html: icon('tree', 14) })));
}

function pedCard(p, gi, i, gens) {
  if (p) {
    return h('div', { class: 'ped ' + (p.sex === 'F' ? 'f' : 'm'), onclick: () => openPerson(p.id) },
      h('div', { class: 'ped-name' }, TREE.fullName(p)),
      h('div', { class: 'ped-life' }, TREE.lifespan(p) || ' '),
      (p.birth && p.birth.place) ? h('div', { class: 'ped-place ellipsis' }, p.birth.place) : null);
  }
  const child = gi > 0 ? gens[gi - 1][Math.floor(i / 2)] : null;
  if (!child) return h('div', { class: 'ped empty-ped none' });
  const isFather = i % 2 === 0;
  return h('div', { class: 'ped empty-ped', onclick: () => missingParent(child, isFather) },
    iconEl('plus', 13), isFather ? 'Ojciec' : 'Matka', h('div', { class: 'muted small' }, 'dodaj lub szukaj'));
}

function missingParent(child, isFather) {
  sheet({
    title: `${isFather ? 'Ojciec' : 'Matka'}: ${TREE.fullName(child)}`,
    body: h('p', null, isFather ? 'Ojca najłatwiej znaleźć w akcie chrztu tej osoby albo w jej akcie ślubu (podaje rodziców nowożeńców).' : 'Matka w aktach występuje zwykle z nazwiskiem panieńskim. Szukaj aktu chrztu dziecka lub ślubu rodziców.'),
    actions: [
      { label: 'Szukaj chrztu w bazach', onClick: () => { const y = parseInt(TREE.yearOf(child.birth && child.birth.date), 10); applyFollowUp({ surname: child.surname, given: (child.given || '').split(' ')[0], yearFrom: y ? y - 3 : '', yearTo: y ? y + 3 : '', types: ['B'] }); } },
      { label: 'Dodaj ręcznie', kind: 'primary', onClick: () => { setTimeout(() => editPerson(null, { sex: isFather ? 'M' : 'F', surname: isFather ? child.surname : '', childId: child.id }), 250); } }
    ]
  });
}

function openPerson(id) {
  const P = persons();
  const p = P[id];
  if (!p) return;
  const rel = (pid) => (pid && P[pid] ? h('a', { class: 'plink', onclick: () => { s.close(); setTimeout(() => openPerson(pid), 240); } }, TREE.fullName(P[pid])) : h('span', { class: 'muted' }, '—'));
  const kids = TREE.children(P, id);
  const R = state.research[id] || {};
  const researchBox = h('div');
  const drawResearch = () => {
    const r = state.research[id] || {};
    researchBox.replaceChildren(r.result ? researchView(r.result) : h('div'));
  };
  const body = h('div', null,
    h('div', { class: 'rec-detail-head' }, h('div', { class: 'avatar big ' + (p.sex === 'F' ? 'f' : 'm') }, (p.given || '?').charAt(0)),
      h('div', null, h('h3', null, TREE.fullName(p)), h('div', { class: 'muted' }, TREE.lifespan(p) || 'brak dat'))),
    h('table', { class: 'tbl kv' }, h('tbody', null,
      h('tr', null, h('th', null, 'Urodzenie'), h('td', null, [p.birth && p.birth.date, p.birth && p.birth.place].filter(Boolean).join(', ') || '—')),
      h('tr', null, h('th', null, 'Zgon'), h('td', null, [p.death && p.death.date, p.death && p.death.place].filter(Boolean).join(', ') || '—')),
      h('tr', null, h('th', null, 'Ojciec'), h('td', null, rel(p.fatherId))),
      h('tr', null, h('th', null, 'Matka'), h('td', null, rel(p.motherId))),
      h('tr', null, h('th', null, 'Małżonek/ka'), h('td', null, (p.spouses || []).length ? p.spouses.map((sp, i) => h('span', null, i ? ', ' : '', rel(sp.id), sp.date ? ` (ślub ${sp.date}${sp.place ? ', ' + sp.place : ''})` : '')) : h('span', { class: 'muted' }, '—'))),
      h('tr', null, h('th', null, 'Dzieci'), h('td', null, kids.length ? kids.map((k, i) => h('span', null, i ? ', ' : '', rel(k.id))) : h('span', { class: 'muted' }, '—'))))),
    p.notes ? h('div', { class: 'notes-box' }, h('div', { class: 'muted small' }, 'Notatki'), h('p', { style: { whiteSpace: 'pre-wrap' } }, p.notes)) : null,
    h('div', { class: 'notes-box' }, h('div', { class: 'muted small' }, `Źródła (${(p.sources || []).length})`),
      (p.sources || []).length ? p.sources.map((src, si) => h('div', { class: 'src-line' },
        h('span', { class: 'chip ' + (SOURCE_CHIP[src.source] || '') }, SOURCE_NAME[src.source] || src.source),
        h('span', { style: { flex: 1 } }, `${TYPE_SHORT[src.type] || ''} ${src.year || ''} · ${src.title}${src.parish ? ' · ' + src.parish : ''}${src.entry ? ', akt ' + src.entry : ''}`),
        (src.links || [])[0] ? h('button', { class: 'icon-btn', title: src.links[0].label, onclick: () => api.openExternal(src.links[0].url), html: icon('external', 13) }) : null,
        h('button', { class: 'icon-btn', title: 'Usuń źródło', onclick: (e) => { p.sources.splice(si, 1); saveData(['persons']); e.currentTarget.closest('.src-line').remove(); }, html: icon('trash', 13) })))
        : h('div', { class: 'muted small' }, 'Brak – dodawaj wpisy z wyników wyszukiwania.')),
    h('div', { class: 'link-row', style: { marginTop: '12px' } },
      h('button', { class: 'btn sm', onclick: () => { s.close(); const y = parseInt(TREE.yearOf(p.birth && p.birth.date), 10); applyFollowUp({ surname: p.surname, given: (p.given || '').split(' ')[0], yearFrom: y ? y - 5 : '', yearTo: y ? y + 80 : '', types: ['B', 'M', 'D'] }); } }, iconEl('search', 13), 'Szukaj w bazach'),
      h('button', { class: 'btn sm', onclick: (e) => researchPerson(id, e.currentTarget, drawResearch) }, iconEl('sparkles', 13), R.result ? 'Odśwież plan (Claude)' : 'Plan poszukiwań (Claude)'),
      h('button', { class: 'btn sm', onclick: () => { state.data.rootId = id; saveData(['rootId']); s.close(); render(); } }, iconEl('tree', 13), 'Pokaż przodków')),
    researchBox);
  drawResearch();
  const s = sheet({
    title: 'Osoba', body, wide: true,
    actions: [
      { label: 'Usuń', kind: 'danger', onClick: () => { if (!confirm(`Usunąć ${TREE.fullName(p)} z drzewa?`)) return false; TREE.remove(P, id); if (state.data.rootId === id) state.data.rootId = Object.keys(P)[0] || null; saveData(['persons', 'rootId']); render(); return true; } },
      { label: 'Edytuj', kind: 'primary', onClick: () => { setTimeout(() => editPerson(id), 240); } }
    ]
  });
}

async function researchPerson(id, btn, redraw) {
  if (!needAi()) return;
  const P = persons();
  const p = P[id];
  const relatives = [p.fatherId && 'ojciec ' + TREE.fullName(P[p.fatherId]), p.motherId && 'matka ' + TREE.fullName(P[p.motherId]), ...(p.spouses || []).map((s) => P[s.id] && 'małżonek ' + TREE.fullName(P[s.id])), ...TREE.children(P, id).map((k) => 'dziecko ' + TREE.fullName(k) + ' ' + TREE.lifespan(k))].filter(Boolean).join('; ');
  await busy(btn, async () => {
    try {
      const r = AI.parseResearch((await aiRun(AI.researchTask({ person: p, relatives, sources: p.sources, webSearch: true }), { webSearch: true })).text);
      state.research[id] = { result: r };
      redraw();
    } catch (e) { errToast(e); }
  }, 'Claude analizuje…');
}

function researchView(r) {
  return h('div', { class: 'research' },
    h('div', { class: 'card-title', style: { marginTop: '14px' } }, iconEl('sparkles', 15), 'Plan poszukiwań od Claude'),
    r.summary ? h('p', null, r.summary) : null,
    r.estimates.length ? h('ul', { class: 'bullets' }, r.estimates.map((e) => h('li', null, h('b', null, e.what + ': '), e.value, e.basis ? h('span', { class: 'muted' }, ` – ${e.basis}`) : null))) : null,
    r.conflicts.length ? h('div', { class: 'note-box warn' }, iconEl('warn', 14), h('span', null, r.conflicts.join(' '))) : null,
    r.searches.length ? h('div', { class: 'sugg-list' }, r.searches.map((s) => h('div', { class: 'sugg' },
      h('div', { style: { flex: 1 } }, h('b', null, s.who), h('span', { class: 'muted small' }, ` · ${s.source} · ${s.years}${s.where ? ' · ' + s.where : ''}`), s.why ? h('div', { class: 'small' }, s.why) : null),
      s.query.surname ? h('button', { class: 'btn sm primary', onclick: () => { document.querySelectorAll('.sheet-overlay').forEach((o) => o.remove()); applyFollowUp(s.query); } }, iconEl('search', 12), 'Szukaj') : null))) : null,
    r.hypotheses.length ? h('div', null, h('div', { class: 'muted small', style: { marginTop: '10px' } }, 'Hipotezy'), h('ul', { class: 'bullets' }, r.hypotheses.map((x) => h('li', null, x.text, h('span', { class: 'chip', style: { marginLeft: '6px' } }, x.confidence))))) : null,
    r.archives.length ? h('div', { class: 'muted small' }, 'Archiwa: ' + r.archives.join('; ')) : null);
}

function editPerson(id, preset) {
  const P = persons();
  const p = id ? JSON.parse(JSON.stringify(P[id])) : TREE.person({ ...(preset || {}), childId: undefined });
  const inp = (val, on, ph) => h('input', { class: 'input full', value: val || '', placeholder: ph || '', oninput: (e) => on(e.target.value) });
  const others = Object.values(P).filter((x) => x.id !== p.id);
  const opt = (sex) => [{ value: '', label: '— brak —' }, ...others.filter((x) => !sex || x.sex === sex || x.sex === 'U').map((x) => ({ value: x.id, label: `${TREE.fullName(x)} ${TREE.lifespan(x)}` }))];
  let spouseId = '';
  const body = h('div', { class: 'form-grid two' },
    h('div', { class: 'field' }, h('label', null, 'Imię (imiona)'), inp(p.given, (v) => { p.given = v; })),
    h('div', { class: 'field' }, h('label', null, 'Nazwisko (kobiety – rodowe)'), inp(p.surname, (v) => { p.surname = v; })),
    h('div', { class: 'field' }, h('label', null, 'Płeć'), segmented([{ value: 'M', label: 'Mężczyzna' }, { value: 'F', label: 'Kobieta' }, { value: 'U', label: 'Nieznana' }], p.sex, (v) => { p.sex = v; })),
    h('div', { class: 'field' }),
    h('div', { class: 'field' }, h('label', null, 'Data urodzenia / chrztu'), inp(p.birth.date, (v) => { p.birth.date = v; }, 'np. 12.03.1851 albo ok. 1850')),
    h('div', { class: 'field' }, h('label', null, 'Miejsce urodzenia (parafia)'), inp(p.birth.place, (v) => { p.birth.place = v; })),
    h('div', { class: 'field' }, h('label', null, 'Data zgonu'), inp(p.death.date, (v) => { p.death.date = v; })),
    h('div', { class: 'field' }, h('label', null, 'Miejsce zgonu'), inp(p.death.place, (v) => { p.death.place = v; })),
    h('div', { class: 'field' }, h('label', null, 'Ojciec'), select(opt('M'), p.fatherId || '', (v) => { p.fatherId = v || null; }, { style: { width: '100%' } })),
    h('div', { class: 'field' }, h('label', null, 'Matka'), select(opt('F'), p.motherId || '', (v) => { p.motherId = v || null; }, { style: { width: '100%' } })),
    h('div', { class: 'field wide' }, h('label', null, 'Dodaj małżonka/kę'), select(opt(''), '', (v) => { spouseId = v; }, { style: { width: '100%' } })),
    h('div', { class: 'field wide' }, h('label', null, 'Notatki'), h('textarea', { class: 'input full', rows: 4, oninput: (e) => { p.notes = e.target.value; } }, p.notes || '')));
  sheet({
    title: id ? 'Edytuj osobę' : 'Nowa osoba', body, wide: true,
    actions: [{ label: 'Anuluj' }, {
      label: 'Zapisz', kind: 'primary', onClick: () => {
        if (!p.given && !p.surname) { toast('Podaj imię lub nazwisko.', 'info'); return false; }
        if (p.sex === 'U') p.sex = TREE.guessSex(p.given);
        p.updatedAt = new Date().toISOString();
        P[p.id] = p;
        if (spouseId) TREE.marry(P, p.id, spouseId);
        if (preset && preset.childId && P[preset.childId]) TREE.link(P, preset.childId, p.id);
        if (!state.data.rootId) state.data.rootId = p.id;
        saveData(['persons', 'rootId']);
        render();
        return true;
      }
    }]
  });
}

function importButton() {
  const input = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' }, onchange: async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (!j || typeof j.persons !== 'object') throw new Error('To nie jest kopia Rodowodu.');
      if (Object.keys(persons()).length && !confirm('Zastąpić obecne drzewo i zapisane wpisy danymi z kopii?')) return;
      for (const k of ['persons', 'rootId', 'saved', 'transcripts', 'history']) if (k in j) state.data[k] = j[k];
      saveData();
      toast('Wczytano kopię', 'success');
      render();
    } catch (er) { errToast(er); }
  } });
  return h('span', null, input, h('button', { class: 'btn', onclick: () => input.click() }, iconEl('download', 14), 'Wczytaj kopię'));
}

async function exportGedcom() {
  try {
    const r = await api.saveFile({ name: `Rodowód ${new Date().toISOString().slice(0, 10)}.ged`, text: TREE.toGedcom(persons(), { version: state.info.version }), filters: [{ name: 'GEDCOM', extensions: ['ged'] }] });
    if (r) toast('Zapisano GEDCOM: ' + r.path, 'success', 5000);
  } catch (e) { errToast(e); }
}
async function exportBackup() {
  try {
    const { persons: ps, rootId, saved, transcripts, history } = state.data;
    const r = await api.saveFile({ name: `Rodowód kopia ${new Date().toISOString().slice(0, 10)}.json`, text: JSON.stringify({ app: 'rodowod', version: state.info.version, persons: ps, rootId, saved, transcripts, history }, null, 1), filters: [{ name: 'Kopia Rodowodu', extensions: ['json'] }] });
    if (r) toast('Zapisano kopię: ' + r.path, 'success', 5000);
  } catch (e) { errToast(e); }
}

// ════════════════════════════════ ZAPISANE ════════════════════════════════
function viewSaved() {
  const list = Object.values(state.data.saved).sort((a, b) => (a.year || 0) - (b.year || 0));
  return h('div', null,
    h('div', { class: 'toolbar' }, h('h1', null, 'Zapisane wpisy'), h('div', { class: 'spacer' }),
      list.length ? h('button', { class: 'btn', onclick: () => exportCsv(list) }, iconEl('download', 14), 'CSV') : null),
    h('div', { class: 'page' },
      list.length ? h('div', { class: 'card results-card' }, h('div', { class: 'rec-list' }, list.map(recRow)))
        : h('div', { class: 'card card-pad empty big-empty' }, h('div', { class: 'empty-ic', html: icon('bookmark', 36) }), h('h2', null, 'Brak zapisanych wpisów'), h('p', { class: 'muted' }, 'Kliknij zakładkę przy wyniku wyszukiwania, aby zachować go na później.')),
      state.data.transcripts.length ? h('div', { class: 'card card-pad', style: { marginTop: '16px' } },
        h('div', { class: 'card-title' }, iconEl('scroll', 16), 'Odczytane akty'),
        state.data.transcripts.map((t, i) => h('div', { class: 'hist-item', onclick: () => { state.scan = { image: null, hint: '', result: t.result, busy: false, savedIndex: i }; go('scan'); } },
          h('div', { style: { flex: 1 } }, h('b', null, t.title), h('div', { class: 'muted small' }, new Date(t.at).toLocaleString('pl-PL'))), iconEl('chevronR', 14)))) : null));
}

// ════════════════════════════════ ODCZYT AKTU ════════════════════════════════
const fileInput = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
document.body.appendChild(fileInput);
fileInput.addEventListener('change', () => { if (fileInput.files[0]) loadScan(fileInput.files[0]); fileInput.value = ''; });

async function prepareImage(file) {
  if (!file.type.startsWith('image/')) throw new Error(`${file.name}: to nie jest obraz.`);
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(`${file.name}: nie mogę otworzyć tego formatu (zapisz jako JPG).`)); i.src = url; });
    const max = 2600;
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    return { name: file.name, dataUrl, data: dataUrl.split(',')[1], mediaType: 'image/jpeg' };
  } finally { URL.revokeObjectURL(url); }
}
async function loadScan(file) {
  try { state.scan.image = await prepareImage(file); state.scan.result = null; render(); } catch (e) { errToast(e); }
}

function viewScan() {
  const S = state.scan;
  const drop = h('div', { class: 'dropzone', onclick: () => fileInput.click() },
    h('div', { class: 'dz-ic', html: icon('photo', 30) }),
    h('h2', null, 'Wrzuć skan lub zdjęcie aktu'),
    h('p', null, 'Ze Szukaj w Archiwach, Metryk, FamilySearch albo zdjęcie księgi. Claude odczyta akt po łacinie, polsku, rosyjsku lub niemiecku i przetłumaczy go.'));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) loadScan(e.dataTransfer.files[0]); });
  return h('div', null,
    h('div', { class: 'toolbar' }, h('h1', null, 'Odczyt aktu'), h('div', { class: 'spacer' }),
      S.image || S.result ? h('button', { class: 'btn', onclick: () => { state.scan = { image: null, hint: '', result: null, busy: false }; render(); } }, iconEl('refresh', 14), 'Nowy akt') : null),
    h('div', { class: 'page' },
      !S.image && !S.result ? drop : null,
      S.image ? h('div', { class: 'scan-layout' },
        h('div', { class: 'card scan-img' }, h('img', { src: S.image.dataUrl, alt: 'skan' })),
        h('div', { class: 'card card-pad' },
          h('div', { class: 'field' }, h('label', null, 'Wskazówka (opcjonalnie)'), h('textarea', { class: 'input full', rows: 3, placeholder: 'np. „szukam aktu nr 16, Jan Kowalski, 1856” albo „akt po rosyjsku, parafia Skępe”', oninput: (e) => { S.hint = e.target.value; } }, S.hint)),
          h('button', { class: 'btn primary lg', style: { width: '100%', justifyContent: 'center' }, disabled: S.busy || null, onclick: (e) => transcribe(e.currentTarget) }, iconEl('sparkles', 15), 'Odczytaj z Claude'),
          h('p', { class: 'muted small', style: { marginTop: '10px' } }, 'Obraz trafia tylko do Claude (Twoje konto lub klucz API). Odczyt to propozycja – porównaj go ze skanem.'))) : null,
      S.result ? transcriptView(S.result) : null));
}

async function transcribe(btn) {
  if (!needAi()) return;
  const S = state.scan;
  S.busy = true;
  await busy(btn, async () => {
    try {
      S.result = AI.parseTranscription((await aiRun(AI.transcribeTask({ hint: S.hint }), { images: [S.image] })).text);
      render();
    } catch (e) { errToast(e); }
  }, 'Claude czyta akt…');
  S.busy = false;
}

function transcriptView(r) {
  const main = r.persons.find((p) => /dziecko|zmarły|pan młody/.test(p.role)) || r.persons[0] || {};
  const title = `${TYPE_SHORT[r.type] || 'Akt'}: ${TX.tidy(`${main.given || ''} ${main.surname || ''}`) || '?'}${r.year ? ', ' + r.year : ''}${r.parish ? ', ' + r.parish : ''}`;
  return h('div', { class: 'card card-pad', style: { marginTop: '16px' } },
    h('div', { class: 'card-title' }, iconEl('scroll', 16), title, h('span', { class: 'spacer' }),
      h('span', { class: 'chip ' + (r.confidence >= 0.75 ? 'green' : r.confidence >= 0.5 ? 'orange' : 'red') }, `pewność ${Math.round(r.confidence * 100)}%`),
      h('button', { class: 'btn sm', onclick: () => { state.data.transcripts.unshift({ at: new Date().toISOString(), title, result: r }); state.data.transcripts = state.data.transcripts.slice(0, 100); saveData(['transcripts']); toast('Zapisano odczyt (Zapisane)', 'success'); } }, iconEl('bookmark', 13), 'Zapisz')),
    h('div', { class: 'muted small' }, [r.language && 'Język: ' + r.language, r.actNumber && 'akt nr ' + r.actNumber, r.place].filter(Boolean).join(' · ')),
    r.events.length ? h('div', { class: 'chips-row', style: { margin: '10px 0' } }, r.events.map((e) => h('span', { class: 'chip blue' }, `${e.kind}: ${e.date}${e.place ? ', ' + e.place : ''}`))) : null,
    r.persons.length ? h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Rola', 'Imię i nazwisko', 'Wiek', 'Zawód / zamieszkanie', ''].map((x) => h('th', null, x)))),
      h('tbody', null, r.persons.map((p) => h('tr', null,
        h('td', null, p.role), h('td', null, h('b', null, TX.tidy(`${p.given} ${p.surname}`)), p.maidenName ? h('span', { class: 'muted' }, ` z d. ${p.maidenName}`) : null),
        h('td', null, p.age), h('td', null, [p.occupation, p.residence, p.note].filter(Boolean).join('; ')),
        h('td', null, h('button', { class: 'btn plain sm', onclick: () => addTranscribedPerson(r, p) }, iconEl('plus', 12), 'Do drzewa')))))) : null,
    h('div', { class: 'grid grid-2', style: { marginTop: '14px' } },
      h('div', null, h('div', { class: 'muted small' }, 'Transkrypcja'), h('pre', { class: 'transcript' }, r.transcription || '—')),
      h('div', null, h('div', { class: 'muted small' }, 'Tłumaczenie'), h('pre', { class: 'transcript' }, r.translation || '—'))),
    r.remarks ? h('div', { class: 'note-box', style: { marginTop: '10px' } }, iconEl('info', 14), h('span', null, r.remarks)) : null);
}

function addTranscribedPerson(r, p) {
  const ev = r.events[0] || {};
  const pre = { given: p.given, surname: p.maidenName || p.surname, sex: /matka|chrzestna|panna|córka/.test(p.role) ? 'F' : /ojciec|chrzestny|pan młody|syn/.test(p.role) ? 'M' : TREE.guessSex(p.given), notes: `Z odczytu aktu (${r.parish || ''} ${r.year || ''}, akt ${r.actNumber || '?'}): ${p.role}${p.occupation ? ', ' + p.occupation : ''}${p.residence ? ', ' + p.residence : ''}` };
  if (/dziecko/.test(p.role)) pre.birth = { date: (r.events.find((e) => /urodz|chrzest/.test(e.kind)) || ev).date || '', place: r.parish || r.place || '' };
  if (/zmarły/.test(p.role)) pre.death = { date: (r.events.find((e) => /zgon/.test(e.kind)) || ev).date || '', place: r.parish || r.place || '' };
  editPerson(null, pre);
}

// ════════════════════════════════ BAZY I ZASIĘG ════════════════════════════════
function viewSources() {
  const C = state.coverage;
  return h('div', null,
    h('div', { class: 'toolbar' }, h('h1', null, 'Bazy i zasięg')),
    h('div', { class: 'page' },
      h('div', { class: 'grid grid-3' }, SRC.AUTO_SOURCES.map((s) => h('div', { class: 'card card-pad src-card' },
        h('div', { class: 'card-title' }, h('span', { class: 'sdot', style: { background: s.color } }), s.name, h('span', { class: 'spacer' }), h('span', { class: 'chip green' }, 'automatycznie')),
        h('p', { class: 'small' }, s.desc),
        h('div', { class: 'muted small' }, `Rodzaje aktów: ${s.types.map((t) => TYPE_SHORT[t]).join(', ')}${s.years ? ` · lata ${s.years[0]}–${s.years[1]}` : ''} · odstęp między zapytaniami ${s.interval / 1000} s`)))),
      h('div', { class: 'card card-pad', style: { marginTop: '16px' } },
        h('div', { class: 'card-title' }, iconEl('database', 16), 'Zasięg Geneteki – czy parafia i lata są zindeksowane?'),
        h('p', { class: 'muted small' }, 'Brak wyniku znaczy coś tylko wtedy, gdy księga z tego roku jest w indeksie. Lista ksiąg ma ok. 2,5 MB – pobierzesz ją raz, potem działa bez internetu.'),
        !C.list ? h('button', { class: 'btn primary', disabled: C.loading || null, onclick: loadCoverage }, C.loading ? spinner(14) : iconEl('download', 14), C.loading ? 'Pobieram listę ksiąg…' : 'Pobierz listę zindeksowanych ksiąg')
          : h('div', null,
            h('div', { class: 'filterbar', style: { padding: '0 0 10px' } },
              h('input', { class: 'input', placeholder: 'Parafia, np. Skępe', value: C.q, style: { flex: 1 }, oninput: (e) => { C.q = e.target.value; drawCoverage(); } }),
              h('input', { class: 'input', placeholder: 'Rok', value: C.year, style: { width: '90px' }, inputmode: 'numeric', oninput: (e) => { C.year = e.target.value; drawCoverage(); } }),
              h('button', { class: 'btn', onclick: loadCoverage, title: 'Pobierz ponownie' }, iconEl('refresh', 14))),
            h('div', { class: 'muted small' }, `${C.list.items.length} ksiąg · lista z ${new Date(C.list.at).toLocaleDateString('pl-PL')}`),
            h('div', { id: 'coverage-box' }))),
      h('div', { class: 'card card-pad', style: { marginTop: '16px' } },
        h('div', { class: 'card-title' }, iconEl('link', 16), 'Serwisy otwierane w przeglądarce'),
        h('p', { class: 'muted small' }, 'Te serwisy chronią się przed automatycznymi zapytaniami albo udostępniają skany do przeglądania – aplikacja otwiera je z Twoim nazwiskiem tam, gdzie to możliwe.'),
        h('div', { class: 'link-grid' }, SRC.LINK_SOURCES.map((s) => h('button', { class: 'link-src', onclick: () => api.openExternal(s.home || s.url(currentQuery())) }, h('div', { class: 'ls-name' }, s.name, iconEl('external', 12)), h('div', { class: 'muted small' }, s.desc)))))));
}

async function ensureCoverageLoaded() {
  if (state.coverage.list) return;
  const c = await api.cacheGet('geneteka-rejestry').catch(() => null);
  if (c && c.items) { state.coverage.list = c; if (state.view === 'sources') render(); }
}

async function loadCoverage() {
  const C = state.coverage;
  C.loading = true; render();
  try {
    const r = await api.http({ method: 'GET', url: SRC.geneteka.COVERAGE_URL });
    if (r.status >= 400) throw new Error('Geneteka odpowiedziała błędem ' + r.status);
    const items = SRC.geneteka.parseCoverage(r.text);
    if (!items.length) throw new Error('Nie udało się odczytać listy ksiąg – serwis mógł się zmienić.');
    C.list = { at: new Date().toISOString(), items };
    await api.cacheSet('geneteka-rejestry', C.list);
    toast(`Pobrano listę: ${items.length} ksiąg`, 'success');
  } catch (e) { errToast(e); }
  C.loading = false; render();
}

function drawCoverage() {
  const box = document.getElementById('coverage-box');
  const C = state.coverage;
  if (!box || !C.list) return;
  const q = TX.fold(C.q).trim();
  const year = parseInt(C.year, 10);
  if (q.length < 2) { box.replaceChildren(h('div', { class: 'muted small', style: { padding: '10px 0' } }, 'Wpisz co najmniej 2 litery nazwy parafii.')); return; }
  const found = C.list.items.filter((x) => TX.fold(x.p).includes(q)).slice(0, 150);
  box.replaceChildren(found.length ? h('table', { class: 'tbl' },
    h('thead', null, h('tr', null, ['Parafia / księga', 'Akty', 'Lata w indeksie', 'Region', year ? `Rok ${year}` : '', ''].map((x) => h('th', null, x)))),
    h('tbody', null, found.map((x) => h('tr', null,
      h('td', null, h('b', null, x.p)), h('td', null, h('span', { class: 'chip' }, TYPE_SHORT[x.k])), h('td', { class: 'small' }, x.y || '(brak lat)'), h('td', { class: 'small' }, SRC.REGION_NAME[x.w] || x.w),
      h('td', null, year ? (SRC.geneteka.covers(x.y, year) ? h('span', { class: 'chip green' }, 'jest') : h('span', { class: 'chip red' }, 'brak')) : ''),
      h('td', null, h('button', { class: 'btn plain sm', onclick: () => { Object.assign(state.form, { rid: x.rid, ridType: x.k, ridName: x.p, ridRegion: x.w }); go('search'); toast('Wpisz nazwisko – szukam tylko w tej księdze.', 'info'); } }, iconEl('search', 12), 'Szukaj tu'))))))
    : h('div', { class: 'muted small', style: { padding: '10px 0' } }, 'Brak takiej parafii w Genetece – może jest w innej bazie (BaSIA, Lubgens) albo jeszcze nie zindeksowana.'));
}

// ════════════════════════════════ USTAWIENIA ════════════════════════════════
function viewSettings() {
  const tabs = [{ value: 'search', label: 'Wyszukiwanie', icon: 'search' }, { value: 'ai', label: 'Claude', icon: 'sparkles' }, { value: 'general', label: 'Ogólne', icon: 'gear' }];
  const body = { search: settingsSearch, ai: settingsAi, general: settingsGeneral }[state.settingsTab]();
  return h('div', null,
    h('div', { class: 'toolbar' }, h('h1', null, 'Ustawienia')),
    h('div', { class: 'page' }, h('div', { class: 'settings-tabs' }, segmented(tabs, state.settingsTab, (v) => { state.settingsTab = v; render(); })), body));
}

function settingsSearch() {
  const s = state.settings.search;
  const num = (opts, v, on) => select(opts.map((o) => ({ value: String(o), label: String(o) })), String(v), (x) => on(Number(x)));
  return h('div', null,
    group('Geneteka', [
      row('Regiony', regionPicker(), { icon: 'globe', color: 'var(--teal)', hint: 'Każdy region to osobne zapytanie. Gdy wiesz, skąd pochodzi rodzina, zawęź – wyniki będą szybciej.' }),
      row('Stron wyników na zapytanie', num([1, 2, 3, 4, 5], s.maxPages, (v) => saveSettings({ search: { maxPages: v } }, true)), { icon: 'table', color: 'var(--accent)', hint: 'Strona = 50 wpisów.' }),
      row('Tylko dokładne nazwisko', toggle(s.exact, (v) => saveSettings({ search: { exact: v } }, true)), { icon: 'check', color: 'var(--indigo)', hint: 'Bez tego Geneteka dopasowuje też podobne nazwiska (Kowalski → Kowalska, Kowalewska).' })
    ]),
    group('Poznań Project i BaSIA', [
      row('Próg podobieństwa – Poznań Project', num([50, 60, 70, 80, 90, 100], s.poznanThreshold, (v) => saveSettings({ search: { poznanThreshold: v } }, true)), { icon: 'rings', color: 'var(--purple)', hint: 'Niżej = więcej wariantów pisowni (Soundex).' }),
      row('Podobieństwo nazwisk – BaSIA', num([50, 60, 70, 80, 90, 100], s.basiaSimilarity, (v) => saveSettings({ search: { basiaSimilarity: v } }, true)), { icon: 'filter', color: 'var(--green)' })
    ]),
    group('Warianty', [
      row('Automatycznie dołączaj formę żeńską/męską', toggle(s.autoVariants, (v) => saveSettings({ search: { autoVariants: v } }, true)), { icon: 'wand', color: 'var(--orange)', hint: 'Np. Kowalski + Kowalska. Pozostałe warianty zaznaczasz ręcznie.' })
    ], 'Aplikacja zachowuje odstępy między zapytaniami do każdego serwisu (3–10 s). To bazy prowadzone przez wolontariuszy – prosimy, nie obciążaj ich niepotrzebnie.'));
}

function settingsGeneral() {
  const s = state.settings;
  return h('div', null,
    group('Wygląd', [row('Motyw', segmented([{ value: 'system', label: 'Systemowy' }, { value: 'light', label: 'Jasny' }, { value: 'dark', label: 'Ciemny' }], s.ui.theme, (v) => saveSettings({ ui: { theme: v } }, true)), { icon: 'paint', color: 'var(--pink)', hint: isMobile() ? 'Na telefonie motyw zależy od ustawień systemu.' : null })]),
    group('Dane', [
      row('Folder danych', h('span', { class: 'path', style: { maxWidth: '380px' } }, state.info.dataDir), { icon: 'folder', color: 'var(--orange)', hint: state.info.portable ? 'Wersja przenośna – dane leżą obok pliku .exe.' : 'Aplikacja robi codzienną kopię (7 ostatnich dni).' }),
      row('Kopia drzewa i zapisanych wpisów', h('div', { style: { display: 'flex', gap: '6px' } }, h('button', { class: 'btn sm', onclick: exportBackup }, 'Zapisz kopię'), importButton()), { icon: 'upload', color: 'var(--green)' }),
      row('Eksport GEDCOM', h('button', { class: 'btn sm', onclick: exportGedcom }, 'Zapisz .ged'), { icon: 'tree', color: 'var(--accent)', hint: 'Format wymiany drzew: MyHeritage, Ancestry, FamilySearch, Gramps.' }),
      row('Wersja', h('span', { class: 'muted' }, state.info.version), { icon: 'info', color: 'var(--text-3)' })
    ]),
    group('O źródłach', [h('div', { style: { padding: '10px 14px' }, class: 'small' },
      'Rodowód korzysta z publicznych wyszukiwarek: Geneteka (Polskie Towarzystwo Genealogiczne), Poznań Project, BaSIA (WTG „Gniazdo”). Aplikacja nie jest z nimi powiązana. Indeksy tworzą wolontariusze – jeśli znajdziesz błąd, zgłoś go w serwisie źródłowym.')]));
}

function accountCard() {
  const C = state.claude;
  const st = C.status;
  const wrap = h('div', { class: 'account' });
  if (!st) { wrap.append(h('div', { class: 'acc-row' }, spinner(18), h('span', { class: 'muted' }, 'Sprawdzam połączenie z kontem Claude…'))); return wrap; }
  const logo = (cls) => h('div', { class: 'acc-logo ' + (cls || ''), html: icon(st.loggedIn ? 'checkCircle' : 'person', 24) });
  if (st.loggedIn) {
    wrap.append(h('div', { class: 'acc-row' }, logo('ok'),
      h('div', { style: { flex: 1 } }, h('div', { class: 'acc-title' }, 'Połączono z kontem Claude'), h('div', { class: 'muted small' }, [st.email, st.plan ? `plan ${st.plan}` : null].filter(Boolean).join(' · ') || 'Aplikacja korzysta z Twojego planu Claude.')),
      h('button', { class: 'btn', onclick: (e) => busy(e.currentTarget, async () => { try { toast(await api.testAi(), 'success', 5000); } catch (er) { errToast(er); } }, 'Testuję…') }, iconEl('bolt', 14), 'Testuj'),
      h('button', { class: 'btn danger', onclick: async () => { try { C.status = await api.claudeLogout(); render(); } catch (er) { errToast(er); } } }, 'Wyloguj')));
    return wrap;
  }
  if (!st.installed) {
    wrap.append(h('div', { class: 'acc-row' }, logo(),
      h('div', { style: { flex: 1 } }, h('div', { class: 'acc-title' }, 'Połącz aplikację ze swoim kontem Claude'), h('div', { class: 'muted small' }, 'Jednorazowo zainstaluję oficjalny program Claude Code od Anthropic (ok. 1 minuty), a potem otworzę stronę logowania Claude.')),
      h('button', { class: 'btn primary lg', disabled: C.installing || null, onclick: installAndLogin }, C.installing ? spinner(14) : iconEl('upload', 15), C.installing ? 'Instaluję…' : 'Zainstaluj i połącz')));
    if (C.installing || C.log) wrap.append(h('pre', { class: 'acc-log' }, (C.log || '').split('\n').slice(-6).join('\n')));
    return wrap;
  }
  const L = C.login;
  if (!L) {
    wrap.append(h('div', { class: 'acc-row' }, logo(),
      h('div', { style: { flex: 1 } }, h('div', { class: 'acc-title' }, 'Zaloguj się swoim kontem Claude'), h('div', { class: 'muted small' }, 'Otworzy się strona logowania Claude w przeglądarce – zaloguj się tak samo jak na claude.ai.')),
      h('button', { class: 'btn primary lg', onclick: startLogin }, iconEl('key', 15), 'Zaloguj się')));
    return wrap;
  }
  const code = h('input', { class: 'input', style: { flex: 1 }, placeholder: 'Wklej kod ze strony logowania (jeśli się pojawił)' });
  wrap.append(
    h('div', { class: 'acc-row' }, h('div', { class: 'acc-logo' }, spinner(20)),
      h('div', { style: { flex: 1 } }, h('div', { class: 'acc-title' }, 'Czekam na zalogowanie w przeglądarce…'), h('div', { class: 'muted small' }, 'Zaloguj się na stronie Claude, która otworzyła się w przeglądarce. Po zalogowaniu aplikacja połączy się sama.')),
      h('button', { class: 'btn', onclick: async () => { await api.claudeCancel(); C.login = null; render(); } }, 'Anuluj')),
    h('div', { class: 'acc-sub' },
      L.url ? h('button', { class: 'btn plain sm', onclick: () => api.openExternal(L.url) }, iconEl('globe', 12), 'Przeglądarka się nie otworzyła? Otwórz stronę logowania') : null,
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '8px' } }, code,
        h('button', { class: 'btn primary', onclick: async () => { if (!code.value.trim()) return; try { await api.claudeCode(code.value); toast('Przekazano kod – trwa łączenie…', 'info', 3000); } catch (er) { errToast(er); } } }, 'Zatwierdź kod'))));
  return wrap;
}

async function refreshClaude() {
  try { state.claude.status = await api.claudeStatus(); } catch (e) { state.claude.status = { installed: false, loggedIn: false }; }
  renderSidebar();
  if (state.view === 'settings' || state.view === 'search') { if (!document.activeElement || document.activeElement.tagName !== 'INPUT') render(); }
}
async function installAndLogin() {
  const C = state.claude;
  C.installing = true; C.log = ''; render();
  try {
    C.status = await api.claudeInstall();
    C.installing = false; render();
    if (C.status.installed && !C.status.loggedIn) await startLogin();
  } catch (e) { C.installing = false; errToast(e); render(); }
}
async function startLogin() {
  const C = state.claude;
  try { C.login = { stage: 'start' }; render(); await api.claudeLogin(); await loadSettings(); } catch (e) { C.login = null; errToast(e); render(); }
}

function settingsAi() {
  const s = state.settings;
  const mobile = isMobile();
  const status = h('div', { class: 'status-line' });
  const adv = mobile || state.claude.advanced || s.ai.provider === 'api';
  const testBtn = h('button', { class: 'btn' }, iconEl('bolt', 14), 'Testuj połączenie');
  testBtn.addEventListener('click', () => busy(testBtn, async () => {
    status.className = 'status-line'; status.replaceChildren(spinner(12), ' Łączę…');
    try { const r = await api.testAi(); status.className = 'status-line ok'; status.replaceChildren(iconEl('checkCircle', 14), r); } catch (e) { status.className = 'status-line bad'; status.replaceChildren(iconEl('warn', 14), e.message); }
  }, 'Testuję…'));
  const keyInput = h('input', { class: 'input', type: 'password', style: { width: mobile ? '100%' : '300px' }, placeholder: state.hasApiKey ? '•••••••• (zapisany)' : 'sk-ant-…' });
  const ccStatus = state.claudePath ? h('div', { class: 'status-line ok' }, iconEl('checkCircle', 14), h('span', { class: 'path' }, state.claudePath)) : h('div', { class: 'status-line bad' }, iconEl('warn', 14), 'Nie znaleziono Claude Code');
  return h('div', null,
    !mobile && s.ai.provider === 'claude-code' ? h('div', { class: 'group' }, h('h3', { class: 'group-title' }, 'Konto Claude'), h('div', { class: 'group-body' }, accountCard()),
      h('p', { class: 'group-footer' }, 'Logujesz się na oficjalnej stronie Claude – aplikacja nie widzi Twojego hasła i nie przechowuje danych logowania. Zapytania wykonuje program Claude Code w ramach Twojego planu (Pro/Max).')) : null,
    group('Do czego służy Claude w Rodowodzie', [h('div', { style: { padding: '10px 14px' } }, h('ul', { class: 'bullets' },
      h('li', null, 'warianty pisowni nazwisk i imion (łacina, niemiecki, rosyjski, dawne formy),'),
      h('li', null, 'odczyt i tłumaczenie skanów aktów,'),
      h('li', null, 'plan dalszych poszukiwań dla osoby z drzewa (szacowanie dat, hipotezy, kolejne zapytania).')))]),
    group('Model', [
      s.ai.provider === 'claude-code'
        ? row('Model Claude', select([{ value: 'sonnet', label: 'Sonnet (zalecany)' }, { value: 'opus', label: 'Opus (najlepszy do trudnych skanów)' }, { value: 'haiku', label: 'Haiku (najszybszy)' }], s.ai.model, (v) => saveSettings({ ai: { model: v } })), { icon: 'sparkles', color: 'var(--purple)' })
        : row('Model Claude', select([{ value: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (zalecany)' }, { value: 'claude-opus-5-5', label: 'Claude Opus 5.5' }, { value: 'claude-haiku-5-5', label: 'Claude Haiku 5.5' }], s.ai.apiModel, (v) => saveSettings({ ai: { apiModel: v } })), { icon: 'sparkles', color: 'var(--purple)' }),
      row('Wyszukiwanie w internecie przy planie poszukiwań', toggle(s.ai.useWebSearch, (v) => saveSettings({ ai: { useWebSearch: v } }, true)), { icon: 'globe', color: 'var(--teal)', hint: 'Claude sprawdza przynależność parafii, zasób archiwów i dostępność skanów.' })
    ]),
    !mobile ? h('div', { class: 'group' }, h('button', { class: 'btn plain', onclick: () => { state.claude.advanced = !adv; render(); } }, iconEl(adv ? 'chevronL' : 'chevronR', 12), adv ? 'Ukryj ustawienia zaawansowane' : 'Ustawienia zaawansowane')) : null,
    adv ? h('div', null,
      !mobile ? group('Sposób połączenia', [row('Dostawca', segmented([{ value: 'claude-code', label: 'Konto Claude' }, { value: 'api', label: 'Klucz API' }], s.ai.provider, async (v) => { await saveSettings({ ai: { provider: v } }, true); render(); if (v === 'claude-code') refreshClaude(); }), { icon: 'cpu', color: 'var(--accent)' })], 'Klucz API (platform.claude.com) jest rozliczany osobno, za faktyczne zużycie.') : null,
      s.ai.provider === 'api' || mobile ? group('Klucz API', [
        row('Klucz', h('div', { style: { display: 'flex', gap: '6px', width: '100%' } }, keyInput, h('button', { class: 'btn', onclick: async () => { try { state.hasApiKey = await api.setApiKey(keyInput.value); keyInput.value = ''; toast(state.hasApiKey ? 'Zapisano klucz' : 'Usunięto klucz', 'success'); render(); } catch (e) { errToast(e); } } }, 'Zapisz')), { icon: 'key', color: 'var(--green)', stack: mobile }),
        row('Pobierz klucz', h('button', { class: 'btn sm', onclick: () => api.openExternal('https://platform.claude.com/settings/keys') }, 'platform.claude.com'), { icon: 'globe', color: 'var(--teal)' })
      ], mobile ? 'Na telefonie Claude działa z kluczem API. Klucz jest zapisany tylko na tym urządzeniu.' : null) : group('Claude Code', [
        row('Program', h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px', alignItems: 'flex-end' } }, ccStatus, h('button', { class: 'btn sm', onclick: async () => { try { const p = await api.browseClaude(); if (p) { await loadSettings(); await refreshClaude(); } } catch (e) { errToast(e); } } }, 'Wskaż ręcznie…')), { icon: 'cpu', color: 'var(--orange)' })
      ]),
      h('div', { class: 'group', style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } }, testBtn, status)) : null);
}

init().catch((e) => { document.body.innerHTML = '<pre style="padding:20px;white-space:pre-wrap">Błąd uruchamiania aplikacji:\n' + (e && e.stack ? e.stack : e) + '</pre>'; });
