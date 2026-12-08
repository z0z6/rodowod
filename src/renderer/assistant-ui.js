'use strict';
/* global UI, icon, api, state, render, renderSidebar, saveData, saveSettings, toast, errToast, go, plural, isMobile, aiRun, aiReady, localVerdict, openPerson, regionPicker, PROVIDER_NAME, Rodowod */
// Asystent przodków (kreator dziadków → praca pokolenie po pokoleniu → decyzje) oraz Wizualizacja rodu
// (drzewo przodków z małżeństwami i wachlarz) z eksportem do SVG/PNG.

// ════════════════════════════════ ASYSTENT ════════════════════════════════
const GP_ROLES = [
  { key: 'pf', label: 'Dziadek', side: 'ze strony ojca', sex: 'M' },
  { key: 'pm', label: 'Babcia', side: 'ze strony ojca', sex: 'F' },
  { key: 'mf', label: 'Dziadek', side: 'ze strony matki', sex: 'M' },
  { key: 'mm', label: 'Babcia', side: 'ze strony matki', sex: 'F' }
];

function assistState() { return state.data.assistant; }

function assistForm() {
  if (!state.assist.form) {
    state.assist.form = { people: GP_ROLES.map((r) => ({ key: r.key, on: true, given: '', surname: '', birth: '', death: '', places: '', fatherGiven: '', motherGiven: '', motherSurname: '' })), maxGenerations: 8, autoAccept: true };
  }
  return state.assist.form;
}

function aiAllowedForAssistant() {
  const s = state.settings.ai;
  const pick = (s.tasks || {}).assistant;
  const prov = pick && pick !== 'auto' ? pick : s.provider;
  if (isMobile()) return state.hasApiKey;
  if (prov === 'none') return false;
  if (prov === 'local') return localVerdict().ok;
  return aiReady() || prov === 'api';
}

let assistTimer = null;
function assistChanged() {
  saveData(['persons', 'assistant', 'rootId']);
  if (assistTimer) return;
  assistTimer = setTimeout(() => {
    assistTimer = null;
    if (state.view === 'assistant') {
      const c = document.getElementById('content');
      const y = c.scrollTop;
      const a = document.activeElement;
      if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) { renderSidebar(); return; }
      render();
      c.scrollTop = y;
    } else renderSidebar();
  }, 400);
}

function assistant() {
  const S = assistState();
  if (!S) return null;
  if (!state.assist.obj) {
    state.assist.obj = new Rodowod.assistant.Assistant({
      http: (req) => api.http(req),
      ai: (task) => aiRun(task, { task: 'assistant' }),
      aiAllowed: aiAllowedForAssistant,
      persons: state.data.persons,
      state: S,
      searchSettings: { regions: state.settings.search.regions, paceScale: state.devPace || 1 },
      onUpdate: assistChanged
    });
  }
  state.assist.obj.persons = state.data.persons;
  return state.assist.obj;
}

async function startAssistant() {
  const A = assistant();
  if (!A || A.s.status === 'running') return;
  if (A.s.settings.useAi && !aiAllowedForAssistant()) toast('Asystent pracuje bez AI – niejednoznaczne dopasowania zostawi Tobie do decyzji.', 'info', 6000);
  render();
  try { await A.run(); } catch (e) { errToast(e); }
  saveData(['persons', 'assistant', 'rootId']);
  render();
  const pend = A.s.proposals.filter((p) => p.status === 'pending').length;
  if (A.s.status === 'finished') toast('Asystent zakończył – zobacz pełną wizualizację rodu.', 'success', 6000);
  else if (pend) toast(`Asystent czeka na ${pend} ${plural(pend, 'decyzję', 'decyzje', 'decyzji')}.`, 'info', 5000);
}

function beginFromWizard() {
  const F = assistForm();
  const P = state.data.persons;
  const T = Rodowod.tree;
  const roots = [];
  const filled = F.people.filter((x) => x.on && (x.surname || x.given));
  if (!filled.length) { toast('Wpisz co najmniej jedną osobę (imię i nazwisko).', 'info'); return; }
  for (const x of filled) {
    const role = GP_ROLES.find((r) => r.key === x.key);
    const p = T.person({ given: x.given.trim(), surname: x.surname.trim(), sex: role.sex, birth: { date: x.birth.trim(), place: (x.places.split(',')[0] || '').trim() }, death: { date: x.death.trim(), place: '' }, places: x.places.split(',').map((v) => v.trim()).filter(Boolean), notes: `${role.label} ${role.side} – wpisane w kreatorze asystenta.` });
    P[p.id] = p;
    if (x.fatherGiven) { const f = T.person({ given: x.fatherGiven.trim(), surname: p.surname, sex: 'M', notes: 'Imię podane przez rodzinę / z odpisu aktu.' }); P[f.id] = f; p.fatherId = f.id; }
    if (x.motherGiven || x.motherSurname) { const m = T.person({ given: x.motherGiven.trim(), surname: x.motherSurname.trim(), sex: 'F', notes: 'Dane podane przez rodzinę / z odpisu aktu.' }); P[m.id] = m; p.motherId = m.id; }
    if (p.fatherId && p.motherId) T.marry(P, p.fatherId, p.motherId);
    x.id = p.id;
    roots.push(p.id);
  }
  // małżeństwa dziadków
  const byKey = Object.fromEntries(filled.map((x) => [x.key, x.id]));
  if (byKey.pf && byKey.pm) T.marry(P, byKey.pf, byKey.pm);
  if (byKey.mf && byKey.mm) T.marry(P, byKey.mf, byKey.mm);
  const S = Rodowod.assistant.emptyState();
  S.rootIds = roots;
  S.settings.maxGenerations = F.maxGenerations;
  S.settings.autoAccept = F.autoAccept;
  state.data.assistant = S;
  if (!state.data.rootId) state.data.rootId = roots[0];
  state.assist.obj = null;
  state.assist.form = null;
  saveData(['persons', 'assistant', 'rootId']);
  startAssistant();
}

function viewAssistant() {
  const S = assistState();
  return h('div', null,
    h('div', { class: 'toolbar' }, h('h1', null, 'Asystent przodków'), h('div', { class: 'spacer' }),
      S ? h('button', { class: 'btn', onclick: () => go('chart') }, iconEl('share', 14), 'Wizualizacja') : null,
      S ? h('button', { class: 'btn', onclick: assistSettingsSheet }, iconEl('gear', 14), 'Ustawienia') : null),
    h('div', { class: 'page' }, S && S.rootIds.length ? assistDashboard(S) : assistWizard()));
}

function assistWizard() {
  const F = assistForm();
  const inp = (x, key, ph, attrs) => h('input', { class: 'input full', value: x[key], placeholder: ph, inputmode: attrs && attrs.inputmode, oninput: (e) => { x[key] = e.target.value; } });
  const card = (x) => {
    const role = GP_ROLES.find((r) => r.key === x.key);
    return h('div', { class: 'card card-pad gp-card' + (x.on ? '' : ' off') },
      h('div', { class: 'gp-head' }, h('div', { class: 'avatar ' + (role.sex === 'F' ? 'f' : 'm') }, role.label.charAt(0)),
        h('div', { style: { flex: 1 } }, h('b', null, role.label), h('div', { class: 'muted small' }, role.side)),
        UI.toggle(x.on, (v) => { x.on = v; render(); })),
      x.on ? h('div', null,
        h('div', { class: 'form-grid two' },
          h('div', { class: 'field' }, h('label', null, 'Imię'), inp(x, 'given', 'np. Stanisław')),
          h('div', { class: 'field' }, h('label', null, role.sex === 'F' ? 'Nazwisko rodowe' : 'Nazwisko'), inp(x, 'surname', role.sex === 'F' ? 'panieńskie, np. Nowak' : 'np. Kowalski')),
          h('div', { class: 'field' }, h('label', null, 'Urodzenie (data lub rok)'), inp(x, 'birth', 'np. 1921')),
          h('div', { class: 'field' }, h('label', null, 'Śmierć'), inp(x, 'death', 'np. 1988')),
          h('div', { class: 'field wide' }, h('label', null, 'Miejscowości, z którymi był(a) związany(a)'), inp(x, 'places', 'np. Skępe, Lipno – po przecinku'))),
        h('details', { class: 'more', open: !!(x.fatherGiven || x.motherGiven) || null },
          h('summary', null, 'Rodzice – jeśli znasz (bardzo pomaga)'),
          h('div', { class: 'form-grid two', style: { marginTop: '8px' } },
            h('div', { class: 'field' }, h('label', null, 'Imię ojca'), inp(x, 'fatherGiven', 'np. Józef')),
            h('div', { class: 'field' }, h('label', null, 'Imię matki'), inp(x, 'motherGiven', 'np. Marianna')),
            h('div', { class: 'field wide' }, h('label', null, 'Nazwisko panieńskie matki'), inp(x, 'motherSurname', 'np. Wiśniewska'))))) : null);
  };
  return h('div', null,
    h('div', { class: 'assist-hero card' },
      h('div', { class: 'orb' }),
      h('div', { class: 'hero-pill' }, h('span', { class: 'live-dot' }), aiAllowedForAssistant() ? `AI: ${PROVIDER_NAME[(state.settings.ai.tasks || {}).assistant !== 'auto' && (state.settings.ai.tasks || {}).assistant ? state.settings.ai.tasks.assistant : state.settings.ai.provider] || 'Claude'}` : 'tryb bez AI'),
      h('h2', { class: 'hero-title' }, 'Od kogo zaczynamy?', h('span', null, ' Wpisz swoich dziadków.')),
      h('p', { class: 'muted' }, 'Asystent poszuka ich aktów, z Twoją pomocą ustali pradziadków, a potem sam będzie szedł w górę drzewa – pokolenie po pokoleniu. Każdy przodek ma dowód: wpis z indeksu z linkiem do skanu.')),
    h('div', { class: 'note-box', style: { margin: '14px 0' } }, iconEl('info', 14), h('span', null, 'Dziadkowie urodzeni po 1926 r. nie są jeszcze w indeksach (akty leżą w USC). Wtedy najważniejsze są imiona ich rodziców – znajdziesz je w rodzinnych dokumentach albo w odpisie zupełnym aktu urodzenia z USC.')),
    h('div', { class: 'grid grid-2' }, F.people.map(card)),
    h('div', { class: 'card card-pad', style: { marginTop: '16px' } },
      h('div', { class: 'opts-row', style: { borderTop: 0 } }, h('span', { class: 'opt-label', style: { width: 'auto' } }, 'Gdzie szukać'), regionPicker()),
      h('div', { class: 'opts-row' }, h('span', { class: 'opt-label', style: { width: 'auto' } }, 'Ile pokoleń wstecz'),
        UI.select([4, 5, 6, 7, 8, 10, 12].map((n) => ({ value: String(n), label: `${n} pokoleń` })), String(F.maxGenerations), (v) => { F.maxGenerations = +v; })),
      h('div', { class: 'opts-row' }, h('span', { class: 'opt-label', style: { width: 'auto' } }, 'Pewne dopasowania od pradziadków wzwyż przyjmuj automatycznie'), UI.toggle(F.autoAccept, (v) => { F.autoAccept = v; })),
      h('div', { class: 'search-actions' }, h('span', { class: 'muted small' }, 'Pradziadków zawsze potwierdzasz Ty. Każdą automatyczną decyzję można cofnąć.'), h('span', { class: 'spacer' }),
        h('button', { class: 'btn primary lg', onclick: beginFromWizard }, iconEl('wand', 16), 'Rozpocznij poszukiwania'))));
}

function assistSettingsSheet() {
  const S = assistState();
  const st = S.settings;
  sheet({
    title: 'Ustawienia asystenta',
    body: h('div', null,
      UI.group('Automatyzacja', [
        UI.row('Przyjmuj pewne dopasowania automatycznie', UI.toggle(st.autoAccept, (v) => { st.autoAccept = v; assistChanged(); }), { icon: 'bolt', color: 'var(--accent)', hint: `Pewne = co najmniej ${st.strong} pkt i ${st.margin} pkt przewagi nad drugim kandydatem.` }),
        UI.row('Pytaj AI o niejednoznaczne', UI.toggle(st.useAi, (v) => { st.useAi = v; assistChanged(); }), { icon: 'sparkles', color: 'var(--purple)', hint: aiAllowedForAssistant() ? 'Wskazanie AI zawsze czeka na Twoje potwierdzenie.' : 'Obecny dostawca AI nie jest dopuszczony (brak połączenia albo model lokalny bez zaliczonego Testu trafności).' }),
        UI.row('Liczba pokoleń', UI.select([4, 5, 6, 7, 8, 10, 12].map((n) => ({ value: String(n), label: String(n) })), String(st.maxGenerations), (v) => { st.maxGenerations = +v; assistChanged(); }), { icon: 'tree', color: 'var(--green)' }),
        UI.row('Regiony Geneteki', regionPicker(), { icon: 'globe', color: 'var(--teal)', hint: S.regions.length ? 'Wykryte z odnalezionych aktów: ' + S.regions.map((r) => Rodowod.sources.REGION_NAME[r]).join(', ') : null })
      ])),
    actions: [
      { label: 'Zacznij od nowa', kind: 'danger', onClick: () => { if (!confirm('Usunąć postęp asystenta? Osoby w drzewie zostaną.')) return false; if (state.assist.obj) state.assist.obj.cancel(); state.data.assistant = null; state.assist.obj = null; saveData(['assistant']); render(); return true; } },
      { label: 'Gotowe', kind: 'primary' }
    ]
  });
}

function assistDashboard(S) {
  const A = assistant();
  const P = state.data.persons;
  const gens = A.generations();
  const perGen = {};
  for (const [, g] of Object.entries(gens)) perGen[g] = (perGen[g] || 0) + 1;
  const pending = S.proposals.filter((p) => p.status === 'pending');
  const autoDone = S.proposals.filter((p) => p.status === 'accepted' && p.acceptedBy === 'auto').slice(0, 15);
  const running = S.status === 'running';
  const statusText = { idle: 'Gotowy do pracy', running: 'Szukam w indeksach…', waiting: 'Czekam na Twoją decyzję', paused: 'Wstrzymany', finished: 'Zakończył – nic więcej nie da się znaleźć automatycznie' }[S.status] || S.status;
  const cur = S.current ? (S.current.startsWith('birth:') ? 'akt urodzenia: ' + Rodowod.tree.fullName(P[S.current.slice(6)]) : 'ślub: ' + S.current.slice(9).split('|').map((id) => Rodowod.tree.fullName(P[id])).join(' i ')) : '';
  const GEN_NAMES = ['Dziadkowie', 'Pradziadkowie', 'Prapradziadkowie', '3× pra', '4× pra', '5× pra', '6× pra', '7× pra', '8× pra', '9× pra', '10× pra', '11× pra'];
  return h('div', null,
    h('div', { class: 'assist-status card' + (running ? ' running' : '') },
      h('div', { class: 'orb small' + (running ? ' spin' : '') }),
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('div', { class: 'hero-pill' }, h('span', { class: 'live-dot' + (running ? '' : ' off') }), running ? 'Asystent pracuje' : S.status === 'finished' ? 'Zakończono' : 'Asystent'),
        h('h2', { class: 'status-title' }, statusText),
        cur && running ? h('div', { class: 'muted small ellipsis' }, 'Teraz: ' + cur) : null),
      running ? h('button', { class: 'btn danger', onclick: () => { A.cancel(); } }, iconEl('stop', 14), 'Wstrzymaj')
        : h('button', { class: 'btn primary lg', onclick: startAssistant }, iconEl('bolt', 15), S.status === 'idle' ? 'Uruchom' : 'Szukaj dalej')),
    h('div', { class: 'gen-stats' }, Object.keys(perGen).sort((a, b) => a - b).map((g) => h('div', { class: 'stat-tile' }, h('div', { class: 'stat-num' }, perGen[g]), h('div', { class: 'stat-lab' }, GEN_NAMES[g] || g + '. pokolenie'))),
      h('div', { class: 'stat-tile accent' }, h('div', { class: 'stat-num' }, pending.length), h('div', { class: 'stat-lab' }, 'do decyzji'))),
    pending.length ? h('div', null, h('h3', { class: 'section-title' }, `Do Twojej decyzji (${pending.length})`), pending.map(proposalCard)) : null,
    S.status === 'finished' || (!running && !pending.length && S.status !== 'idle') ? h('div', { class: 'card card-pad finish-card' }, iconEl('checkCircle', 22, 'ok-ic'),
      h('div', { style: { flex: 1 } }, h('b', null, 'Drzewo gotowe do obejrzenia'), h('div', { class: 'muted small' }, 'Asystent sprawdził wszystko, co dało się znaleźć w indeksach. Brakujące gałęzie warto poszukać ręcznie: w księgach jeszcze niezindeksowanych (Metryki, Szukaj w Archiwach) albo w innych regionach.')),
      h('button', { class: 'btn primary', onclick: () => go('chart') }, iconEl('share', 14), 'Pełna wizualizacja')) : null,
    !running ? kresyBranches() : null,
    h('div', { class: 'grid grid-2', style: { marginTop: '16px' } },
      h('div', { class: 'card card-pad' }, h('div', { class: 'card-title' }, iconEl('clock', 16), 'Przebieg'),
        h('div', { class: 'feed' }, S.log.slice(0, 40).map((l) => h('div', { class: 'feed-item ' + l.kind }, h('span', { class: 'feed-dot' }), h('div', null, h('div', null, l.text), h('div', { class: 'muted small' }, new Date(l.at).toLocaleTimeString('pl-PL', { hour: '2-digit', minute: '2-digit' }))))))),
      h('div', { class: 'card card-pad' }, h('div', { class: 'card-title' }, iconEl('bolt', 16), 'Przyjęte automatycznie'),
        autoDone.length ? autoDone.map((pr) => { const c = pr.candidates.find((x) => x.key === pr.choice) || {}; return h('div', { class: 'hist-item' }, h('div', { style: { flex: 1, minWidth: 0 } }, h('b', null, pr.target), h('div', { class: 'muted small ellipsis' }, `${c.rec ? c.rec.title + ', ' + c.rec.year + (c.rec.parish ? ', ' + c.rec.parish : '') : ''} · ${pr.score} pkt`)), h('button', { class: 'btn plain sm', onclick: () => { A.reject(pr.id); assistChanged(); toast('Cofnięto – asystent poszuka innego wpisu.', 'info'); } }, 'Cofnij')); })
          : h('div', { class: 'empty' }, 'Tu pojawią się dopasowania przyjęte bez pytania.'))));
}

function proposalCard(pr) {
  const A = assistant();
  const kind = pr.step === 'birth' ? 'Akt urodzenia' : 'Ślub rodziców';
  const badge = pr.decidedBy === 'auto' ? h('span', { class: 'chip green' }, 'pewne dopasowanie') : pr.decidedBy === 'ai' ? h('span', { class: 'chip purple' }, iconEl('sparkles', 11), `AI: ${Math.round((pr.ai && pr.ai.confidence || 0) * 100)}%`) : h('span', { class: 'chip orange' }, 'wybierz');
  const decide = (key) => { A.accept(pr.id, key, 'user'); assistChanged(); if (assistState().status !== 'running') startAssistant(); };
  return h('div', { class: 'card proposal' },
    h('div', { class: 'proposal-head' }, h('div', { class: 'rec-ic t-' + (pr.step === 'birth' ? 'B' : 'M'), html: icon(pr.step === 'birth' ? 'baby' : 'rings', 16) }),
      h('div', { style: { flex: 1, minWidth: 0 } }, h('div', { class: 'muted small' }, kind), h('b', null, pr.target)), badge),
    pr.ai && pr.ai.reason ? h('div', { class: 'note-box', style: { margin: '0 14px 8px' } }, iconEl('sparkles', 14), h('span', null, pr.ai.reason)) : null,
    h('div', { class: 'cand-list' }, pr.candidates.map((c) => h('div', { class: 'cand' + (c.key === pr.choice ? ' chosen' : '') },
      h('div', { class: 'cand-score' }, h('b', null, c.score), h('div', { class: 'score-bar' }, h('span', { style: { width: c.score + '%' } }))),
      h('div', { style: { flex: 1, minWidth: 0 } },
        h('div', { class: 'cand-title' }, c.rec.title, h('span', { class: 'muted' }, ` · ${c.rec.year || '?'}${c.rec.parish ? ' · ' + c.rec.parish : ''}`)),
        h('div', { class: 'muted small' }, Rodowod.assistant.describe(c.rec).split(', ').slice(3).join(', ')),
        h('div', { class: 'chips-row', style: { marginTop: '4px' } }, c.reasons.slice(0, 7).map((r) => h('span', { class: 'chip ' + (/✓/.test(r) ? 'green' : /✗/.test(r) ? 'red' : '') }, r)))),
      h('div', { class: 'cand-actions' },
        (c.rec.links || [])[0] ? h('button', { class: 'icon-btn', title: c.rec.links[0].label, onclick: () => api.openExternal(c.rec.links[0].url), html: icon(/Skan/.test(c.rec.links[0].label) ? 'photo' : 'external', 15) }) : null,
        h('button', { class: 'btn sm ' + (c.key === pr.choice ? 'primary' : ''), onclick: () => decide(c.key) }, iconEl('check', 12), 'To ten')))) ),
    h('div', { class: 'proposal-foot' }, h('span', { class: 'muted small' }, 'Punkty liczy aplikacja: imiona (z wariantami), lata, rodzice, małżonek, parafia.'), h('span', { class: 'spacer' }),
      h('button', { class: 'btn sm', onclick: () => { A.reject(pr.id); assistChanged(); } }, 'Żaden nie pasuje')));
}

// ════════════════════════════════ WIZUALIZACJA ════════════════════════════════
function chartRoots() {
  const S = assistState();
  const P = state.data.persons;
  const ids = (S && S.rootIds.length ? S.rootIds : [state.data.rootId]).filter((id) => P[id]);
  return ids;
}

function themeColors() {
  const cs = getComputedStyle(document.body);
  const v = (n, d) => (cs.getPropertyValue(n) || d).trim() || d;
  return { bg: v('--bg', '#f5f5f7'), card: v('--card', '#ffffff'), text: v('--text', '#1d1d1f'), text2: v('--text-2', '#6e6e73'), sep: v('--sep-strong', '#d2d2d7'), m: v('--chart-m', '#0a84ff'), f: v('--chart-f', '#ff375f'), accent: v('--accent', '#0a84ff'), font: v('--font', 'Inter, sans-serif') };
}
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Drzewo przodków: osoba po lewej, przodkowie w prawo; małżeństwa z datą i miejscem przy łącznikach.
function pedigreeSvg(rootIds, C) {
  const P = state.data.persons;
  const T = Rodowod.tree;
  const W = 210, H = 64, COL = 270, ROW = 78;
  const pos = {};
  let nextY = 0, maxGen = 0;
  const seen = new Set();
  const place = (id, g) => {
    const p = P[id];
    if (!p || seen.has(id)) return null;
    seen.add(id);
    maxGen = Math.max(maxGen, g);
    const ys = [p.fatherId, p.motherId].map((pid) => (pid ? place(pid, g + 1) : null)).filter((y) => y != null);
    const y = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : nextY++ * ROW;
    pos[id] = { x: g * COL, y, g };
    return y;
  };
  for (const r of rootIds) { place(r, 0); nextY += 0.6; }
  const width = (maxGen + 1) * COL + 40, height = Math.max(nextY * ROW, ROW) + 40;
  const parts = [];
  for (const [id, q] of Object.entries(pos)) {
    const p = P[id];
    for (const pid of [p.fatherId, p.motherId]) {
      const r = pid && pos[pid];
      if (!r) continue;
      const x1 = q.x + W, y1 = q.y + H / 2, x2 = r.x, y2 = r.y + H / 2, mx = (x1 + x2) / 2;
      parts.push(`<path d="M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}" fill="none" stroke="${C.sep}" stroke-width="1.6"/>`);
    }
    // koligacja: małżeństwo rodziców (data, miejsce) między ich kartami
    const f = p.fatherId && pos[p.fatherId], m = p.motherId && pos[p.motherId];
    if (f && m) {
      const sp = (P[p.fatherId].spouses || []).find((s) => s.id === p.motherId);
      const label = sp && (sp.date || sp.place) ? `⚭ ${[T.yearOf(sp.date) || sp.date, sp.place].filter(Boolean).join(', ')}` : '⚭';
      const lx = f.x + 8, ly = (f.y + m.y) / 2 + H / 2 + 4;
      parts.push(`<text x="${lx}" y="${ly}" font-size="11" fill="${C.text2}" font-family="${esc(C.font)}">${esc(label)}</text>`);
    }
  }
  for (const [id, q] of Object.entries(pos)) {
    const p = P[id];
    const col = p.sex === 'F' ? C.f : C.m;
    const life = T.lifespan(p);
    const place2 = (p.birth && p.birth.place) || ((p.sources || [])[0] || {}).parish || '';
    const others = (p.spouses || []).length > 1 ? ` · ${p.spouses.length} małż.` : '';
    parts.push(`<g class="node" data-id="${id}" style="cursor:pointer"><rect x="${q.x}" y="${q.y}" width="${W}" height="${H}" rx="12" fill="${C.card}" stroke="${C.sep}" ${p.assistant ? 'stroke-dasharray="0"' : ''}/>` +
      `<rect x="${q.x}" y="${q.y + 10}" width="4" height="${H - 20}" rx="2" fill="${col}"/>` +
      `<text x="${q.x + 14}" y="${q.y + 22}" font-size="13" font-weight="600" fill="${C.text}" font-family="${esc(C.font)}">${esc(T.fullName(p).slice(0, 28))}</text>` +
      `<text x="${q.x + 14}" y="${q.y + 39}" font-size="11.5" fill="${C.text2}" font-family="${esc(C.font)}">${esc((life || (p.estBirth ? '* ok. ' + p.estBirth : '')) + others)}</text>` +
      `<text x="${q.x + 14}" y="${q.y + 54}" font-size="10.5" fill="${C.text2}" font-family="${esc(C.font)}">${esc(place2.slice(0, 32))}${(p.sources || []).length ? ` · ${p.sources.length} źr.` : ''}</text></g>`);
  }
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -20 ${width} ${height}" width="${width}" height="${height}"><rect x="-20" y="-20" width="${width}" height="${height}" fill="${C.bg}"/>${parts.join('')}</svg>`, width, height, count: Object.keys(pos).length, gens: maxGen + 1 };
}

// Wachlarz: osoba w środku, każde pokolenie to kolejny pierścień (linia ojca – lewa połowa).
function fanSvg(rootId, C) {
  const P = state.data.persons;
  const T = Rodowod.tree;
  const gens = T.ancestors(P, rootId, 7);
  const depth = gens.reduce((d, g, i) => (g.some(Boolean) ? i + 1 : d), 1);
  const R0 = 70, RING = 78;
  const R = R0 + (depth - 1) * RING;
  const size = 2 * R + 40;
  const cx = size / 2, cy = size / 2 + 10;
  const START = -210, SPAN = 240;
  const pt = (r, a) => { const t = (a * Math.PI) / 180; return [cx + r * Math.cos(t), cy + r * Math.sin(t)]; };
  const parts = [`<rect width="${size}" height="${size}" fill="${C.bg}"/>`];
  const root = P[rootId];
  parts.push(`<circle cx="${cx}" cy="${cy}" r="${R0 - 4}" fill="${C.card}" stroke="${C.sep}"/>`,
    `<text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="13" font-weight="700" fill="${C.text}" font-family="${esc(C.font)}">${esc((root.given || '').split(' ')[0])}</text>`,
    `<text x="${cx}" y="${cy + 13}" text-anchor="middle" font-size="12" fill="${C.text2}" font-family="${esc(C.font)}">${esc(root.surname || '')}</text>`);
  for (let g = 1; g < depth; g++) {
    const n = gens[g].length;
    const r1 = R0 + (g - 1) * RING, r2 = r1 + RING - 3;
    gens[g].forEach((p, i) => {
      const a1 = START + (SPAN * i) / n, a2 = START + (SPAN * (i + 1)) / n;
      const [x1, y1] = pt(r1, a1), [x2, y2] = pt(r2, a1), [x3, y3] = pt(r2, a2), [x4, y4] = pt(r1, a2);
      const large = a2 - a1 > 180 ? 1 : 0;
      const col = !p ? 'none' : p.sex === 'F' ? C.f : C.m;
      parts.push(`<path ${p ? `class="node" data-id="${p.id}" style="cursor:pointer"` : ''} d="M${x1} ${y1} L${x2} ${y2} A${r2} ${r2} 0 ${large} 1 ${x3} ${y3} L${x4} ${y4} A${r1} ${r1} 0 ${large} 0 ${x1} ${y1} Z" fill="${p ? col : C.card}" fill-opacity="${p ? Math.max(0.16, 0.5 - g * 0.06) : 0.35}" stroke="${C.sep}"/>`);
      if (p) {
        const mid = (a1 + a2) / 2, rm = (r1 + r2) / 2;
        const [tx, ty] = pt(rm, mid);
        const wide = ((a2 - a1) * Math.PI / 180) * rm;
        let rot = mid + 90;
        if (g >= 3) rot = mid; // dalsze pierścienie – tekst wzdłuż promienia
        if (rot > 90 && rot < 270) rot += 180;
        if (rot < -90 && rot > -270) rot += 180;
        const name = wide > 60 || g >= 3 ? (p.given || '').split(' ')[0] : (p.given || '').charAt(0) + '.';
        const fs = g >= 5 ? 9 : g >= 3 ? 10 : 11.5;
        parts.push(`<text transform="translate(${tx} ${ty}) rotate(${rot})" text-anchor="middle" font-size="${fs}" fill="${C.text}" font-family="${esc(C.font)}"><tspan x="0" dy="-2" font-weight="600">${esc(name)}</tspan><tspan x="0" dy="${fs + 1}">${esc((p.surname || '').slice(0, g >= 4 ? 10 : 14))}</tspan></text>`);
      }
    });
  }
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">${parts.join('')}</svg>`, width: size, height: size, gens: depth };
}

function viewChart() {
  const roots = chartRoots();
  const CH = state.chart;
  if (!roots.length) {
    return h('div', null, h('div', { class: 'toolbar' }, h('h1', null, 'Wizualizacja rodu')),
      h('div', { class: 'page' }, h('div', { class: 'card card-pad empty big-empty' }, h('div', { class: 'empty-ic', html: icon('share', 36) }), h('h2', null, 'Jeszcze nie ma kogo pokazać'), h('p', { class: 'muted' }, 'Uruchom asystenta przodków albo dodaj osoby do drzewa.'),
        h('button', { class: 'btn primary lg', onclick: () => go('assistant') }, iconEl('wand', 15), 'Asystent przodków'))));
  }
  if (!CH.root || !state.data.persons[CH.root]) CH.root = roots[0];
  const C = themeColors();
  const res = CH.mode === 'fan' ? fanSvg(CH.root, C) : pedigreeSvg(CH.mode === 'all' ? roots : [CH.root], C);
  const P = state.data.persons;
  const stage = h('div', { class: 'chart-stage' });
  stage.innerHTML = res.svg;
  const svg = stage.firstChild;
  svg.removeAttribute('width'); svg.removeAttribute('height');
  const vb = svg.getAttribute('viewBox').split(' ').map(Number);
  let view = CH.view && CH.viewFor === CH.mode + CH.root ? CH.view : vb.slice();
  const setVb = () => { svg.setAttribute('viewBox', view.join(' ')); CH.view = view; CH.viewFor = CH.mode + CH.root; };
  setVb();
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const k = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    const r = svg.getBoundingClientRect();
    const px = view[0] + ((e.clientX - r.left) / r.width) * view[2], py = view[1] + ((e.clientY - r.top) / r.height) * view[3];
    view = [px - (px - view[0]) * k, py - (py - view[1]) * k, view[2] * k, view[3] * k];
    setVb();
  }, { passive: false });
  let drag = null;
  stage.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, v: view.slice(), moved: false }; stage.setPointerCapture(e.pointerId); });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const r = svg.getBoundingClientRect();
    const dx = ((e.clientX - drag.x) / r.width) * drag.v[2], dy = ((e.clientY - drag.y) / r.height) * drag.v[3];
    if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) drag.moved = true;
    view = [drag.v[0] - dx, drag.v[1] - dy, drag.v[2], drag.v[3]];
    setVb();
  });
  stage.addEventListener('pointerup', (e) => {
    const wasDrag = drag && drag.moved;
    drag = null;
    if (wasDrag) return;
    const node = document.elementsFromPoint(e.clientX, e.clientY).map((el) => el.closest && el.closest('.node')).find(Boolean);
    if (node) openPerson(node.getAttribute('data-id'));
  });
  const zoom = (k) => { const cx = view[0] + view[2] / 2, cy = view[1] + view[3] / 2; view = [cx - (view[2] * k) / 2, cy - (view[3] * k) / 2, view[2] * k, view[3] * k]; setVb(); };
  const count = Object.values(P).length;
  const couples = Object.values(P).reduce((a, p) => a + (p.spouses || []).length, 0) / 2;
  return h('div', { class: 'chart-view' },
    h('div', { class: 'toolbar' }, h('h1', null, 'Wizualizacja rodu'), h('div', { class: 'spacer' }),
      UI.segmented([{ value: 'pedigree', label: 'Drzewo' }, ...(roots.length > 1 ? [{ value: 'all', label: 'Wszyscy dziadkowie' }] : []), { value: 'fan', label: 'Wachlarz' }], CH.mode, (v) => { CH.mode = v; CH.view = null; render(); }),
      CH.mode !== 'all' && roots.length > 1 ? UI.select(roots.map((id) => ({ value: id, label: Rodowod.tree.fullName(P[id]) })), CH.root, (v) => { CH.root = v; CH.view = null; render(); }) : null,
      h('button', { class: 'btn', onclick: () => exportChart('svg') }, iconEl('download', 14), 'SVG'),
      h('button', { class: 'btn', onclick: () => exportChart('png') }, iconEl('photo', 14), 'PNG')),
    h('div', { class: 'page chart-page' },
      h('div', { class: 'chart-meta' },
        h('span', { class: 'chip' }, `${count} ${plural(count, 'osoba', 'osoby', 'osób')} w drzewie`),
        h('span', { class: 'chip' }, `${res.gens} ${plural(res.gens, 'pokolenie', 'pokolenia', 'pokoleń')}`),
        h('span', { class: 'chip' }, `${Math.round(couples)} ${plural(Math.round(couples), 'małżeństwo', 'małżeństwa', 'małżeństw')}`),
        h('span', { class: 'spacer' }),
        h('button', { class: 'icon-btn', title: 'Pomniejsz', onclick: () => zoom(1.25), html: icon('minus', 15) }),
        h('button', { class: 'icon-btn', title: 'Powiększ', onclick: () => zoom(0.8), html: icon('plus', 15) }),
        h('button', { class: 'icon-btn', title: 'Dopasuj', onclick: () => { view = vb.slice(); setVb(); }, html: icon('refresh', 15) })),
      h('div', { class: 'card chart-card' }, stage),
      h('p', { class: 'muted small' }, 'Przeciągnij, aby przesunąć; kółko myszy – powiększenie; kliknij osobę, aby zobaczyć szczegóły, źródła i małżeństwa. ⚭ – ślub (rok i parafia).')));
}

async function exportChart(kind) {
  const roots = chartRoots();
  const CH = state.chart;
  const C = themeColors();
  const res = CH.mode === 'fan' ? fanSvg(CH.root || roots[0], C) : pedigreeSvg(CH.mode === 'all' ? roots : [CH.root || roots[0]], C);
  const name = `Rodowód ${CH.mode === 'fan' ? 'wachlarz' : 'drzewo'} ${new Date().toISOString().slice(0, 10)}`;
  try {
    if (kind === 'svg') {
      const r = await api.saveFile({ name: name + '.svg', text: res.svg, filters: [{ name: 'SVG', extensions: ['svg'] }] });
      if (r) toast('Zapisano: ' + r.path, 'success');
      return;
    }
    const scale = Math.min(3, 8000 / Math.max(res.width, res.height));
    const img = new Image();
    const url = URL.createObjectURL(new Blob([res.svg], { type: 'image/svg+xml' }));
    await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('Nie udało się narysować obrazu.')); img.src = url; });
    const cv = document.createElement('canvas');
    cv.width = Math.round(res.width * scale); cv.height = Math.round(res.height * scale);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    URL.revokeObjectURL(url);
    const r = await api.saveFile({ name: name + '.png', base64: cv.toDataURL('image/png').split(',')[1], filters: [{ name: 'PNG', extensions: ['png'] }] });
    if (r) toast('Zapisano: ' + r.path, 'success');
  } catch (e) { errToast(e); }
}

// Gałęzie urwane na Kresach: osoby bez rodziców, urodzone lub zmarłe za Bugiem.
function kresyBranches() {
  const KR = window.Rodowod.kresy;
  const P = persons();
  const list = Object.values(P).filter((p) => (!p.fatherId || !p.motherId) && KR.forPerson(p)).slice(0, 12);
  if (!list.length) return null;
  return h('div', { class: 'card card-pad', style: { marginTop: '16px' } },
    h('div', { class: 'card-title' }, iconEl('globe', 16), `Gałęzie z Kresów (${list.length})`),
    h('p', { class: 'muted small' }, 'Tych przodków asystent nie poprowadzi dalej przez indeksy – wiele ksiąg kresowych ma tylko skany. Zobacz, gdzie prawdopodobnie są ich akta.'),
    list.map((p) => { const r = KR.forPerson(p); return h('div', { class: 'hist-item' },
      h('div', { style: { flex: 1, minWidth: 0 } }, h('b', null, TREE.fullName(p) + ' ' + TREE.lifespan(p)), h('div', { class: 'muted small ellipsis' }, `${r.name} · ${(p.birth && p.birth.place) || (p.death && p.death.place) || ''}`)),
      h('button', { class: 'btn sm', onclick: () => openKresy(r, kresyCtxFromPerson(p)) }, 'Gdzie szukać')); }));
}
