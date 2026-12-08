'use strict';
// Android (Capacitor): ten sam interfejs `window.api` co w Electronie (preload.js).
// Zapytania do baz – natywnie (CapacitorHttp, bez ograniczeń CORS), dane – w prywatnym
// katalogu aplikacji, AI – klucz API Claude (Claude Code działa tylko na komputerze).
(function () {
  if (window.api || !window.Capacitor || !window.Capacitor.isNativePlatform || !window.Capacitor.isNativePlatform()) return;
  const cap = window.Capacitor;
  const plugin = (name) => (cap.Plugins && cap.Plugins[name]) || cap.registerPlugin(name);
  const FS = plugin('Filesystem');
  const PREF = plugin('Preferences');
  const HTTP = plugin('CapacitorHttp');
  const SHARE = plugin('Share');
  const BROWSER = plugin('Browser');
  const DATA = 'DATA';
  const FILE = 'rodowod-dane.json';
  const VERSION = '1.3.0';
  const HOSTS = window.Rodowod.sources.HOSTS;

  const DEFAULT_SETTINGS = {
    ai: { provider: 'api', model: 'sonnet', apiModel: 'claude-sonnet-5-5', claudePath: '', useWebSearch: true, connected: {}, tasks: { assistant: 'auto', variants: 'auto', research: 'auto', scan: 'auto' }, local: { url: '', model: '', visionModel: '' }, bench: {} },
    search: { regions: [], types: ['B', 'M', 'D'], sources: { geneteka: true, poznan: true, basia: true, des: true }, maxPages: 2, poznanThreshold: 80, basiaSimilarity: 90, exact: false, autoVariants: true },
    ui: { theme: 'system', skin: 'classic' },
    kresyApplicant: { name: '', address: '', city: '' }
  };
  const DEFAULT_DATA = { version: 1, settings: DEFAULT_SETTINGS, persons: {}, rootId: null, history: [], saved: {}, transcripts: [], assistant: null };

  function deepMerge(base, extra) {
    if (Array.isArray(base)) return Array.isArray(extra) ? extra : base;
    if (base && typeof base === 'object') {
      const out = { ...base };
      if (extra && typeof extra === 'object' && !Array.isArray(extra)) for (const k of Object.keys(extra)) out[k] = k in base ? deepMerge(base[k], extra[k]) : extra[k];
      return out;
    }
    return extra === undefined ? base : extra;
  }

  let data = null;
  async function load() {
    if (data) return data;
    try {
      const r = await FS.readFile({ path: FILE, directory: DATA, encoding: 'utf8' });
      data = deepMerge(DEFAULT_DATA, JSON.parse(r.data));
    } catch (_) { data = JSON.parse(JSON.stringify(DEFAULT_DATA)); }
    data.settings.ai.provider = 'api';
    return data;
  }
  let saving = Promise.resolve();
  function save() {
    saving = saving.then(() => FS.writeFile({ path: FILE, directory: DATA, encoding: 'utf8', data: JSON.stringify(data) })).catch((e) => console.error(e));
    return saving;
  }
  async function getKey() { const r = await PREF.get({ key: 'anthropic_api_key' }); return r.value || ''; }

  async function anthropic({ system, prompt, images, webSearch }) {
    const key = await getKey();
    if (!key) throw new Error('Brak klucza API. Wklej klucz w Ustawieniach → Claude.');
    const content = (images || []).map((img) => ({ type: 'image', source: { type: 'base64', media_type: img.mediaType || 'image/jpeg', data: img.data } }));
    content.push({ type: 'text', text: prompt });
    const messages = [{ role: 'user', content }];
    const body = { model: data.settings.ai.apiModel || 'claude-sonnet-5-5', max_tokens: 12000, system, messages };
    if (webSearch) body.tools = [{ type: 'web_search_20250305', name: 'web_search', max_uses: 6 }];
    let texts = [];
    for (let i = 0; i < 5; i++) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify(body)
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error('Claude API: ' + ((j.error && j.error.message) || res.status));
      texts = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text);
      if (j.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: j.content }); continue; }
      break;
    }
    return { text: texts.join('\n') };
  }

  async function http(req) {
    const u = new URL(req.url);
    if (u.protocol !== 'https:' || !HOSTS.includes(u.hostname)) throw new Error(`Adres ${u.hostname} nie jest na liście obsługiwanych baz.`);
    const headers = { 'User-Agent': `Rodowod/${VERSION} (Android; +https://github.com/z0z6/rodowod)`, 'Accept-Language': 'pl,en;q=0.7', ...(req.headers || {}) };
    const opts = { url: req.url, method: req.method === 'POST' ? 'POST' : 'GET', headers, responseType: 'text', connectTimeout: 30000, readTimeout: 90000 };
    if (opts.method === 'POST' && req.form) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
      opts.data = Object.fromEntries(Object.entries(req.form).map(([k, v]) => [k, String(v == null ? '' : v)]));
    }
    try {
      const r = await HTTP.request(opts);
      return { status: r.status, text: typeof r.data === 'string' ? r.data : JSON.stringify(r.data) };
    } catch (e) { throw new Error(`Brak połączenia z ${u.hostname} (${e.message || e}).`); }
  }

  async function writeShare(name, payload, isBase64) {
    const r = await FS.writeFile({ path: 'eksport/' + name, directory: 'CACHE', data: payload, recursive: true, ...(isBase64 ? {} : { encoding: 'utf8' }) });
    try { await SHARE.share({ title: name, url: r.uri, dialogTitle: 'Zapisz lub wyślij plik' }); } catch (_) { /* anulowano */ }
    return { path: name };
  }

  const unsupported = async () => { throw new Error('Na telefonie konta AI i modele lokalne nie działają – połącz Claude kluczem API (Ustawienia → AI).'); };
  window.api = {
    info: async () => ({ version: VERSION, platform: 'android', dataDir: 'pamięć aplikacji na urządzeniu', portable: false, today: new Date().toISOString(), mobile: true }),
    windowControl: async () => false,
    getSettings: async () => { await load(); return { settings: data.settings, hasApiKey: !!(await getKey()), claudePath: null }; },
    setSettings: async (patch) => {
      await load();
      data.settings = deepMerge(data.settings, patch);
      if (patch && patch.search && Array.isArray(patch.search.regions)) data.settings.search.regions = patch.search.regions;
      if (patch && patch.search && Array.isArray(patch.search.types)) data.settings.search.types = patch.search.types;
      data.settings.ai.provider = 'api';
      await save();
      return data.settings;
    },
    getData: async () => { await load(); const { settings, ...rest } = data; return JSON.parse(JSON.stringify(rest)); },
    setData: async (patch) => { await load(); for (const k of ['persons', 'rootId', 'history', 'saved', 'transcripts', 'assistant']) if (patch && k in patch) data[k] = patch[k]; await save(); return true; },
    cacheGet: async (name) => { try { const r = await FS.readFile({ path: 'pamiec/' + name + '.json', directory: DATA, encoding: 'utf8' }); return JSON.parse(r.data); } catch (_) { return null; } },
    cacheSet: async (name, value) => { await FS.writeFile({ path: 'pamiec/' + name + '.json', directory: DATA, encoding: 'utf8', data: JSON.stringify(value), recursive: true }); return true; },
    http,
    aiRun: async (req) => { await load(); const t0 = Date.now(); const r = await anthropic({ ...req, webSearch: !!req.webSearch && data.settings.ai.useWebSearch }); return { text: r.text, provider: 'Klucz API Claude', ms: Date.now() - t0 }; },
    setAiMode: async () => { await load(); return data.settings; },
    setApiKey: async (k) => { if (k && k.trim()) await PREF.set({ key: 'anthropic_api_key', value: k.trim() }); else await PREF.remove({ key: 'anthropic_api_key' }); return !!(await getKey()); },
    testAi: async () => { await load(); const r = await anthropic({ system: 'Jesteś testem połączenia.', prompt: 'Odpowiedz dokładnie tekstem: {"ok":true}' }); return 'Połączenie działa: ' + r.text.trim().slice(0, 40); },
    accountStatus: async (id) => ({ id, installed: false, loggedIn: false, unsupported: true }),
    accountInstall: unsupported, accountLogin: unsupported, accountCode: unsupported, accountCancel: async () => true,
    accountLogout: async (id) => ({ id, installed: false, loggedIn: false, unsupported: true }), accountPlan: unsupported, accountBrowse: async () => null,
    localStatus: async () => ({ installed: false, running: false, models: [], unsupported: true }),
    localStart: unsupported, localInstall: unsupported, localPull: unsupported, localCancelPull: async () => true, localBrowse: async () => null,
    localRecommended: async () => [],
    saveFile: async ({ name, text, base64 }) => writeShare(name, base64 != null ? base64 : text, base64 != null),
    showFile: async () => true,
    openExternal: async (u) => {
      if (!/^https:\/\//.test(u)) return false;
      try { await BROWSER.open({ url: u }); } catch (_) { window.open(u, '_system'); }
      return true;
    },
    on: () => () => {}
  };
})();
