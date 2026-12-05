'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const call = async (channel, ...args) => {
  const r = await ipcRenderer.invoke(channel, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};

// Ten sam interfejs `window.api` udostępnia platform-android.js na telefonie.
contextBridge.exposeInMainWorld('api', {
  info: () => call('app:info'),
  windowControl: (a) => call('window:control', a),
  getSettings: () => call('settings:get'),
  setSettings: (patch) => call('settings:set', patch),
  getData: () => call('data:get'),
  setData: (patch) => call('data:set', patch),
  cacheGet: (name) => call('cache:get', name),
  cacheSet: (name, value) => call('cache:set', name, value),
  http: (req) => call('http:request', req),
  aiRun: (req) => call('ai:run', req),
  setApiKey: (k) => call('apikey:set', k),
  testAi: () => call('ai:test'),
  claudeStatus: () => call('claude:status'),
  claudeInstall: () => call('claude:install'),
  claudeLogin: () => call('claude:login'),
  claudeCode: (code) => call('claude:code', code),
  claudeCancel: () => call('claude:cancel'),
  claudeLogout: () => call('claude:logout'),
  browseClaude: () => call('ai:browseClaude'),
  saveFile: (opts) => call('file:save', opts),
  showFile: (p) => call('shell:showFile', p),
  openExternal: (u) => call('shell:openExternal', u),
  on: (channel, fn) => {
    const allowed = ['window:state', 'claude:log', 'claude:login'];
    if (!allowed.includes(channel)) return () => {};
    const h = (_e, payload) => fn(payload);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  }
});
