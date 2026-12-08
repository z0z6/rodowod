'use strict';
// Trwały magazyn danych w plikach JSON (zapis atomowy): ustawienia, drzewo, historia, zapisane wpisy.
// Duże dane pomocnicze (np. lista zindeksowanych ksiąg Geneteki) – osobne pliki w podfolderze „pamięć”.
const fs = require('fs');
const path = require('path');

const DEFAULT_SETTINGS = {
  ai: {
    // 'none' | 'local' (Ollama) | 'codex' (ChatGPT) | 'gemini' (Google) | 'claude-code' (Claude) | 'api' (klucz API Claude)
    provider: 'none',
    order: ['claude-code', 'codex', 'gemini'], // kolejność kont przy przełączaniu po wyczerpaniu limitu
    fallback: true,
    connected: {},
    consent: {},
    paths: {},
    plans: {},
    detected: {},
    paidModels: true,
    model: 'sonnet',
    codexModel: '',
    geminiModel: '',
    apiModel: 'claude-sonnet-5-5',
    claudePath: '',
    useWebSearch: true,
    // zadanie → dostawca ('auto' = wybrany sposób pracy); skany mają osobny wybór, bo wymagają rozumienia obrazu
    tasks: { assistant: 'auto', variants: 'auto', research: 'auto', scan: 'auto' },
    local: { url: 'http://127.0.0.1:11434', model: '', visionModel: '' },
    bench: {} // wyniki Testu trafności: klucz modelu → { score, refScore, secs, at }
  },
  search: {
    regions: [], // puste = wszystkie regiony Geneteki
    types: ['B', 'M', 'D'],
    sources: { geneteka: true, poznan: true, basia: true, des: true },
    maxPages: 2,
    poznanThreshold: 80,
    basiaSimilarity: 90,
    exact: false,
    autoVariants: true
  },
  ui: { theme: 'system', skin: 'classic' },
  kresyApplicant: { name: '', address: '', city: '' }
};

const DEFAULT_DATA = {
  version: 1,
  settings: DEFAULT_SETTINGS,
  persons: {},
  rootId: null,
  history: [],
  saved: {},
  transcripts: [],
  assistant: null
};

function deepMerge(base, extra) {
  if (Array.isArray(base)) return Array.isArray(extra) ? extra : base;
  if (base && typeof base === 'object') {
    const out = { ...base };
    if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
      for (const k of Object.keys(extra)) out[k] = k in base ? deepMerge(base[k], extra[k]) : extra[k];
    }
    return out;
  }
  return extra === undefined ? base : extra;
}

function writeAtomic(file, text) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

class Store {
  constructor(dir) {
    this.dir = dir;
    fs.mkdirSync(path.join(dir, 'pamięć'), { recursive: true });
    this.file = path.join(dir, 'rodowod-dane.json');
    this.data = this._load();
  }

  _load() {
    try {
      return deepMerge(DEFAULT_DATA, JSON.parse(fs.readFileSync(this.file, 'utf8')));
    } catch (e) {
      if (fs.existsSync(this.file)) { try { fs.copyFileSync(this.file, this.file + '.uszkodzony-' + Date.now()); } catch (_) { /* ignore */ } }
      return JSON.parse(JSON.stringify(DEFAULT_DATA));
    }
  }

  save() {
    // kopia zapasowa raz dziennie
    try {
      const bak = path.join(this.dir, `rodowod-kopia-${new Date().toISOString().slice(0, 10)}.json`);
      if (fs.existsSync(this.file) && !fs.existsSync(bak)) {
        fs.copyFileSync(this.file, bak);
        const old = fs.readdirSync(this.dir).filter((f) => /^rodowod-kopia-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort();
        for (const f of old.slice(0, -7)) fs.unlinkSync(path.join(this.dir, f));
      }
    } catch (_) { /* kopia nieobowiązkowa */ }
    writeAtomic(this.file, JSON.stringify(this.data, null, 1));
  }

  get settings() { return this.data.settings; }

  updateSettings(patch) {
    this.data.settings = deepMerge(this.data.settings, patch);
    if (patch && patch.search && Array.isArray(patch.search.regions)) this.data.settings.search.regions = patch.search.regions;
    if (patch && patch.search && Array.isArray(patch.search.types)) this.data.settings.search.types = patch.search.types;
    this.save();
    return this.data.settings;
  }

  // Dane użytkownika (bez ustawień): persons, rootId, history, saved, transcripts, assistant
  getData() {
    const { settings, ...rest } = this.data;
    return rest;
  }

  setData(patch) {
    for (const k of ['persons', 'rootId', 'history', 'saved', 'transcripts', 'assistant']) if (patch && k in patch) this.data[k] = patch[k];
    this.save();
    return true;
  }

  cacheFile(name) { return path.join(this.dir, 'pamięć', String(name).replace(/[^a-z0-9_-]/gi, '_') + '.json'); }
  cacheGet(name) { try { return JSON.parse(fs.readFileSync(this.cacheFile(name), 'utf8')); } catch (_) { return null; } }
  cacheSet(name, value) { writeAtomic(this.cacheFile(name), JSON.stringify(value)); return true; }
}

module.exports = { Store, DEFAULT_SETTINGS, deepMerge };
