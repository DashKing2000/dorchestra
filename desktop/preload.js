// The bridge between D’Orchestra's page and the Windows app (window.dmDesk). Only these calls exist.
const { contextBridge, ipcRenderer } = require('electron');
let scanCbs = {}, libCbs = [], minCbs = [], openCbs = [], pendingOpen = [];
ipcRenderer.on('dm:scanBatch', (e, id, json, done) => { const cb = scanCbs[id]; if (cb) { try { cb(json, done); } catch (x) {} if (done) delete scanCbs[id]; } });
ipcRenderer.on('dm:libChanged', () => libCbs.forEach(f => { try { f(); } catch (x) {} }));
ipcRenderer.on('dm:minimized', () => minCbs.forEach(f => { try { f(); } catch (x) {} }));
ipcRenderer.on('dm:openFiles', (e, json) => { if (openCbs.length) openCbs.forEach(f => { try { f(json); } catch (x) {} }); else pendingOpen.push(json); });
contextBridge.exposeInMainWorld('dmDesk', {
  isDesktop: true,
  version: '1.24.1',
  getFolders: () => ipcRenderer.sendSync('dm:getFolders'),
  pickFolder: () => ipcRenderer.invoke('dm:pickFolder'),
  removeFolder: id => ipcRenderer.send('dm:removeFolder', String(id)),
  scanFolder: (id, cb) => { scanCbs[String(id)] = cb; ipcRenderer.send('dm:scan', String(id)); },
  writeTag: (file, b64, oldLen) => ipcRenderer.invoke('dm:writeTag', String(file), String(b64), Number(oldLen) || 0),
  writeTagAt: (file, b64, at, len, size) => ipcRenderer.invoke('dm:writeTagAt', String(file), String(b64), Number(at) || 0, Number(len) || 0, Number(size) || 0),
  trGet: url => ipcRenderer.invoke('dm:trGet', String(url)),
  syncRequest: (method, url, body) => ipcRenderer.invoke('dm:syncRequest', String(method), String(url), String(body || '')),
  openBrowser: url => ipcRenderer.send('dm:openBrowser', String(url || '')),
  onLibChanged: f => { libCbs.push(f); },
  onMinimize: f => { minCbs.push(f); },
  _test: (w, a) => ipcRenderer.invoke('dm:test', w, a),
  onOpenFiles: f => { openCbs.push(f); const l = pendingOpen; pendingOpen = []; l.forEach(j => { try { f(j); } catch (x) {} }); }
});
