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
  setAiMode: (mode) => call('ai:mode', mode),
  setApiKey: (k) => call('apikey:set', k),
  testAi: (id) => call('ai:test', id),
  accountStatus: (id) => call('account:status', id),
  accountInstall: (id) => call('account:install', id),
  accountLogin: (id, mode) => call('account:login', id, mode),
  accountCode: (id, code) => call('account:code', id, code),
  accountCancel: (id) => call('account:cancel', id),
  accountLogout: (id) => call('account:logout', id),
  accountPlan: (id, value) => call('account:plan', id, value),
  accountBrowse: (id) => call('account:browse', id),
  localStatus: () => call('local:status'),
  localStart: () => call('local:start'),
  localInstall: () => call('local:install'),
  localPull: (model) => call('local:pull', model),
  localCancelPull: () => call('local:cancelPull'),
  localBrowse: () => call('local:browse'),
  localRecommended: () => call('local:recommended'),
  saveFile: (opts) => call('file:save', opts),
  showFile: (p) => call('shell:showFile', p),
  openExternal: (u) => call('shell:openExternal', u),
  on: (channel, fn) => {
    const allowed = ['window:state', 'account:log', 'account:login', 'local:log', 'local:pull'];
    if (!allowed.includes(channel)) return () => {};
    const h = (_e, payload) => fn(payload);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  }
});
