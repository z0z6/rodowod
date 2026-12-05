'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, nativeTheme, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

const { Store } = require('./store');
const { ClaudeAccount } = require('./claude-account');
const { ClaudeCodeProvider, ApiProvider, findClaude } = require('./ai/providers');
const sources = require('../renderer/lib/sources');

app.setName('Rodowód');
app.commandLine.appendSwitch('lang', 'pl');
if (process.platform === 'win32') app.setAppUserModelId('pl.z0z6.rodowod');

// Wersja portable (Windows): dane obok pliku .exe
const portableDir = process.env.PORTABLE_EXECUTABLE_DIR;
const dataDir = process.env.RODOWOD_DATA_DIR || (portableDir ? path.join(portableDir, 'Rodowód - dane') : path.join(app.getPath('userData'), 'dane'));
const USER_AGENT = `Rodowod/${app.getVersion()} (+https://github.com/z0z6/rodowod; aplikacja genealogiczna)`;

if (!app.requestSingleInstanceLock()) app.quit();

let win = null;
let store, account;

const secretsFile = () => path.join(dataDir, 'klucz.bin');
function getApiKey() {
  try {
    const raw = fs.readFileSync(secretsFile());
    if (raw.slice(0, 4).toString() === 'b64:') return Buffer.from(raw.slice(4).toString(), 'base64').toString('utf8');
    return safeStorage.decryptString(raw);
  } catch (_) { return null; }
}
function setApiKey(key) {
  if (!key) { try { fs.unlinkSync(secretsFile()); } catch (_) { /* brak */ } return; }
  if (safeStorage.isEncryptionAvailable()) fs.writeFileSync(secretsFile(), safeStorage.encryptString(key));
  else fs.writeFileSync(secretsFile(), 'b64:' + Buffer.from(key, 'utf8').toString('base64'));
}
function getProvider() {
  const s = store.settings;
  return s.ai.provider === 'api' ? new ApiProvider(s, getApiKey) : new ClaudeCodeProvider(s);
}

function emit(channel, payload) { if (win && !win.isDestroyed()) win.webContents.send(channel, payload); }
function iconPath() { return path.join(__dirname, '..', 'assets', 'icon.png'); }

function createWindow() {
  const isMac = process.platform === 'darwin';
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 980, minHeight: 640, show: false,
    frame: isMac, titleBarStyle: isMac ? 'hiddenInset' : undefined,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1e1e1e' : '#f5f5f7',
    icon: iconPath(),
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: true }
  });
  win.setMenuBarVisibility(false);
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  if (process.env.RODOWOD_SHOTS) {
    win.webContents.on('console-message', (...a) => { const e = a[0]; console.log('[renderer]', e && e.message ? e.message : a.slice(1).join(' ')); });
    win.webContents.once('did-finish-load', () => devScreenshots(process.env.RODOWOD_SHOTS));
  }
  win.on('maximize', () => emit('window:state', { maximized: true }));
  win.on('unmaximize', () => emit('window:state', { maximized: false }));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  // okno nie łączy się z internetem – wszystkie zapytania idą przez proces główny
  win.webContents.session.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^(https?|wss?):/i.test(d.url) }));
}

// Tryb deweloperski: zrzuty ekranu (RODOWOD_SHOTS=katalog, RODOWOD_STEPS="nazwa=<JS>,…")
async function devScreenshots(dir) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  fs.mkdirSync(dir, { recursive: true });
  if (process.env.RODOWOD_SIZE) { const [w, hh] = process.env.RODOWOD_SIZE.split('x').map(Number); win.setMinimumSize(320, 480); win.setSize(w, hh); }
  const steps = (process.env.RODOWOD_STEPS || 'start').split(',');
  await wait(1500);
  for (const step of steps) {
    const [name, js, ms] = step.split('=');
    if (js) await win.webContents.executeJavaScript(decodeURIComponent(js)).catch((e) => console.error(e));
    await wait(Number(ms) || 1000);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(dir, name + '.png'), img.toPNG());
  }
  app.quit();
}

// ───────────────────── zapytania do baz genealogicznych ─────────────────────
const ALLOWED_HOSTS = new Set(sources.HOSTS);
const SAFE_HEADERS = new Set(['referer', 'x-requested-with', 'accept']);

function mockResponse(req) {
  // Tryb testowy (RODOWOD_MOCK=katalog z próbkami) – bez łączenia z internetem.
  const dir = process.env.RODOWOD_MOCK;
  const u = new URL(req.url);
  let f = null;
  if (u.hostname.startsWith('geneteka')) {
    if (u.pathname.includes('rejestry')) f = 'gt_registers_trimmed.html';
    else f = { B: 'gt_b_krakow_mariacki_kowalski_p1.json', S: 'gt_m_krakow_mariacki_kowalski.json', D: 'gt_d_krakow_mariacki_kowalski_exact.json' }[u.searchParams.get('bdm')];
    if (u.searchParams.get('w') && !['06mp', '15wp'].includes(u.searchParams.get('w'))) f = 'gt_b_krakow_mariacki_none.json';
  } else if (u.hostname.startsWith('poznan')) f = req.method === 'POST' ? 'pp_kowalski_jan_1850_1855.html' : 'pp_form_name_groups.html';
  else if (u.hostname.includes('basia')) f = 'basia_jan_kowalski_usc_births_1880_1885.html';
  return new Promise((r) => setTimeout(() => r({ status: 200, text: fs.readFileSync(path.join(dir, f), 'utf8') }), 300));
}

async function httpRequest(req) {
  if (!req || typeof req.url !== 'string') throw new Error('Niepoprawne zapytanie.');
  const u = new URL(req.url);
  if (u.protocol !== 'https:' || !ALLOWED_HOSTS.has(u.hostname)) throw new Error(`Adres ${u.hostname} nie jest na liście obsługiwanych baz.`);
  if (process.env.RODOWOD_MOCK) return mockResponse(req);
  const headers = { 'User-Agent': USER_AGENT, 'Accept-Language': 'pl,en;q=0.7' };
  for (const [k, v] of Object.entries(req.headers || {})) if (SAFE_HEADERS.has(k.toLowerCase())) headers[k] = String(v);
  let body;
  const method = req.method === 'POST' ? 'POST' : 'GET';
  if (method === 'POST' && req.form) {
    body = new URLSearchParams(Object.entries(req.form).map(([k, v]) => [k, String(v == null ? '' : v)])).toString();
    headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
  }
  let res;
  try {
    res = await fetch(u, { method, headers, body, redirect: 'follow', signal: AbortSignal.timeout(90000) });
  } catch (e) {
    throw new Error(`Brak połączenia z ${u.hostname} (${e.cause && e.cause.code ? e.cause.code : e.name === 'TimeoutError' ? 'przekroczono czas' : e.message}).`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const ctype = res.headers.get('content-type') || '';
  let cs = (/charset=([\w-]+)/i.exec(ctype) || [])[1];
  if (!cs) cs = (/<meta[^>]+charset=["']?([\w-]+)/i.exec(buf.slice(0, 3000).toString('latin1')) || [])[1] || 'utf-8';
  let text;
  try { text = new TextDecoder(cs.toLowerCase()).decode(buf); } catch (_) { text = buf.toString('utf8'); }
  return { status: res.status, text };
}

// ─────────────────────────── IPC ───────────────────────────
function handle(channel, fn) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try { return { ok: true, data: await fn(...args) }; } catch (err) { return { ok: false, error: err.message || String(err) }; }
  });
}

function registerIpc() {
  handle('app:info', () => ({ version: app.getVersion(), platform: process.platform, dataDir, portable: !!portableDir, today: new Date().toISOString(), mobile: false }));
  handle('window:control', (action) => {
    if (!win) return false;
    if (action === 'close') { win.close(); return false; }
    if (action === 'minimize') { win.minimize(); return win.isMaximized(); }
    if (action === 'maximize') { const target = !win.isMaximized(); if (target) win.maximize(); else win.unmaximize(); return target; }
    return win.isMaximized();
  });

  handle('settings:get', () => ({ settings: store.settings, hasApiKey: !!getApiKey(), claudePath: findClaude(store.settings.ai.claudePath) }));
  handle('settings:set', (patch) => {
    const s = store.updateSettings(patch);
    if (patch && patch.ui && patch.ui.theme) nativeTheme.themeSource = patch.ui.theme;
    return s;
  });
  handle('data:get', () => store.getData());
  handle('data:set', (patch) => store.setData(patch));
  handle('cache:get', (name) => store.cacheGet(name));
  handle('cache:set', (name, value) => store.cacheSet(name, value));

  handle('http:request', (req) => httpRequest(req));

  handle('apikey:set', (key) => { setApiKey((key || '').trim()); return !!getApiKey(); });
  handle('ai:test', () => getProvider().test());
  handle('ai:run', async (req) => {
    const r = await getProvider().run({ system: String(req.system || ''), prompt: String(req.prompt || ''), images: req.images || [], webSearch: !!req.webSearch && store.settings.ai.useWebSearch, maxTokens: 12000 });
    return { text: r.text };
  });
  handle('claude:status', () => account.status());
  handle('claude:install', () => account.install());
  handle('claude:login', () => { store.updateSettings({ ai: { provider: 'claude-code' } }); return account.startLogin(); });
  handle('claude:code', (code) => account.submitCode(code));
  handle('claude:cancel', () => { account.cancelLogin(); return true; });
  handle('claude:logout', () => account.logout());
  handle('ai:browseClaude', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Wskaż program Claude Code', properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    store.updateSettings({ ai: { claudePath: r.filePaths[0] } });
    return r.filePaths[0];
  });

  handle('file:save', async ({ name, text, base64, filters }) => {
    const r = await dialog.showSaveDialog(win, { title: 'Zapisz plik', defaultPath: path.join(app.getPath('documents'), name), filters: filters || [] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, base64 != null ? Buffer.from(base64, 'base64') : String(text), base64 != null ? undefined : 'utf8');
    return { path: r.filePath };
  });
  handle('shell:showFile', (p) => shell.showItemInFolder(p));
  handle('shell:openExternal', (url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return true; });
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

app.whenReady().then(() => {
  store = new Store(dataDir);
  nativeTheme.themeSource = store.settings.ui.theme || 'system';
  account = new ClaudeAccount({ getSettings: () => store.settings, emit });
  registerIpc();
  createWindow();
});

app.on('before-quit', () => { if (account) account.cancelLogin(); });
app.on('window-all-closed', () => app.quit());
