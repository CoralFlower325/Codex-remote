const { contextBridge, ipcRenderer } = require('electron');
const invoke = (name, ...args) => ipcRenderer.invoke(`manager:${name}`, ...args);
contextBridge.exposeInMainWorld('manager', {
  get: () => invoke('get'),
  refresh: () => invoke('refresh'),
  dismiss: () => invoke('dismiss'),
  choose: () => invoke('choose'),
  detect: () => invoke('detect'),
  select: (directory) => invoke('select', directory),
  action: (action) => invoke('action', action),
  open: () => invoke('open'),
  check: () => invoke('check'),
  update: () => invoke('update'),
  recover: () => invoke('recover'),
  diagnose: () => invoke('diagnose'),
  automatic: (value) => invoke('automatic', value),
  repair: (target) => invoke('repair', target),
  logs: (kind) => invoke('logs', kind),
  security: (request) => invoke('security', request),
  folder: () => invoke('folder'),
  login: (value) => invoke('login', value),
  quit: () => invoke('quit'),
  subscribe: (listener) => {
    const handler = (_event, state) => listener(state);
    ipcRenderer.on('manager:state', handler);
    return () => ipcRenderer.removeListener('manager:state', handler);
  }
});
