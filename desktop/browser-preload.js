const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('br', {
  go: u => ipcRenderer.send('br:go', String(u)),
  nav: w => ipcRenderer.send('br:nav', String(w)),
  onState: f => ipcRenderer.on('br:state', (e, s) => f(s)),
  onNote: f => ipcRenderer.on('br:note', (e, t) => f(t))
});
