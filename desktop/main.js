// D’Orchestra for Windows (1.23): the same app as the web version, in its own window, plus what a web page can't do:
// it finds the music on every drive of the PC by itself, plays the files straight from disk, and has a browser
// (Google search, downloads into Music\D’Orchestra that join the library at once).
'use strict';
const { app, BrowserWindow, BaseWindow, WebContentsView, protocol, ipcMain, dialog, session, shell, Menu, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { Readable } = require('stream');

const WEB = path.join(__dirname, 'web');
const AUDIO = /\.(mp3|m4a|aac|flac|ogg|oga|opus|wav|wma|aiff?|alac|mka|webm|amr)$/i;
const PIC = /\.(jpe?g|png|webp)$/i;
const SKIP = new Set(['windows', 'program files', 'program files (x86)', 'programdata', '$recycle.bin', 'system volume information',
  'appdata', 'node_modules', 'recovery', 'perflogs', 'msocache', '$windows.~bt', '$windows.~ws', 'windowsapps', 'config.msi',
  'intel', 'amd', 'nvidia', 'drivers', 'temp', 'tmp', 'cache', 'caches', 'proc', 'sys', 'dev', 'snap', 'lost+found']);
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg',
  '.opus': 'audio/ogg', '.wav': 'audio/wav', '.wma': 'audio/x-ms-wma', '.webm': 'audio/webm', '.mka': 'audio/x-matroska', '.aif': 'audio/aiff', '.aiff': 'audio/aiff', '.amr': 'audio/amr' };

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);

if (!app.requestSingleInstanceLock()) { app.quit(); }
let win = null, browserWin = null, pendingOpen = [];
const opened = new Set();   // songs opened from File Explorer ("Open with"): playable even outside the scanned places

// ---------------------------------------------------------------- folders (what "All music on this PC" covers, plus added folders)
const cfgFile = () => path.join(app.getPath('userData'), 'folders.json');
function cfg() { try { return JSON.parse(fs.readFileSync(cfgFile(), 'utf8')); } catch (e) { return { pcOff: false, folders: [] }; } }
function saveCfg(c) { try { fs.mkdirSync(path.dirname(cfgFile()), { recursive: true }); fs.writeFileSync(cfgFile(), JSON.stringify(c)); } catch (e) {} }
function downloadsDir() { return path.join(app.getPath('music'), 'D’Orchestra'); }
function pcRoots() {
  if (process.platform === 'win32') {
    const out = [];
    for (let c = 67; c <= 90; c++) { const d = String.fromCharCode(c) + ':\\'; try { if (fs.existsSync(d)) out.push(d); } catch (e) {} }
    return out;
  }
  return [os.homedir()];
}
function rootsFor(id) {
  const c = cfg();
  if (id === 'pc') return pcRoots();
  const f = (c.folders || []).find(x => x.id === id); return f ? [f.path] : [];
}
/** every place songs may come from: used to refuse files outside them */
function allowed(p) {
  const n = path.resolve(p).toLowerCase(), c = cfg();
  if (opened.has(n)) return true;
  const roots = (c.pcOff ? [] : pcRoots()).concat((c.folders || []).map(f => f.path), [downloadsDir()]);
  return roots.some(r => n.startsWith(path.resolve(r).toLowerCase()));
}
function disp(p) { return p.replace(/\\/g, '/').replace(/\/$/, ''); }

ipcMain.on('dm:getFolders', e => {
  const c = cfg(), out = [];
  if (!c.pcOff) out.push({ id: 'pc', name: 'All music on this PC', ok: true, dev: true });
  (c.folders || []).forEach(f => out.push({ id: f.id, name: f.name, ok: fs.existsSync(f.path) }));
  e.returnValue = JSON.stringify(out);
});
ipcMain.handle('dm:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose a music folder', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const c = cfg(); c.folders = c.folders || [];
  const p = r.filePaths[0]; let f = c.folders.find(x => x.path === p);
  if (!f) { f = { id: 'f' + Date.now().toString(36), name: path.basename(p) || p, path: p }; c.folders.push(f); }
  saveCfg(c); return { id: f.id, name: f.name };
});
ipcMain.on('dm:removeFolder', (e, id) => {
  const c = cfg();
  if (id === 'pc') c.pcOff = true; else c.folders = (c.folders || []).filter(f => f.id !== id);
  saveCfg(c);
});

// ---------------------------------------------------------------- 1.23.1: tag edits saved into the song file itself
// the page builds the new ID3 tag; here it replaces the old one at the start of the MP3 (written to a temporary file, then swapped in)
ipcMain.handle('dm:writeTag', async (e, file, b64, oldLen) => {
  try {
    file = String(file);
    if (!/\.mp3$/i.test(file) || !allowed(file) || !fs.existsSync(file)) return { ok: false, err: 'refused' };
    const tag = Buffer.from(String(b64), 'base64'), old = await fs.promises.readFile(file);
    const n = Math.max(0, Math.min(old.length, parseInt(oldLen, 10) || 0));
    if (n > 0 && !(old[0] === 0x49 && old[1] === 0x44 && old[2] === 0x33)) return { ok: false, err: 'no-tag' };
    const out = Buffer.concat([tag, old.subarray(n)]), tmp = file + '.dorchestra-tmp';
    await fs.promises.writeFile(tmp, out);
    let tries = 0;
    for (;;) { try { await fs.promises.rename(tmp, file); break; } catch (err) { if (++tries > 10) { try { fs.unlinkSync(tmp); } catch (x) {} return { ok: false, err: 'busy' }; } await new Promise(r => setTimeout(r, 300)); } }
    return { ok: true, size: out.length };
  } catch (err) { return { ok: false, err: String(err && err.code || err) }; }
});

// ---------------------------------------------------------------- 1.24: tags for FLAC, M4A and OGG too
// the page sends what to put in place of bytes [at, at+len) of the file; size is what the page saw the file's size to be
ipcMain.handle('dm:writeTagAt', async (e, file, b64, at, len, size) => {
  try {
    file = String(file);
    if (!/\.(mp3|flac|m4a|m4b|mp4|alac|ogg|oga|opus)$/i.test(file) || !allowed(file) || !fs.existsSync(file)) return { ok: false, err: 'refused' };
    const data = Buffer.from(String(b64), 'base64'), old = await fs.promises.readFile(file);
    at = Math.max(0, parseInt(at, 10) || 0); len = Math.max(0, parseInt(len, 10) || 0); size = parseInt(size, 10) || 0;
    if (size > 0 && size !== old.length) return { ok: false, err: 'changed' };
    if (at + len > old.length) return { ok: false, err: 'range' };
    const out = Buffer.concat([old.subarray(0, at), data, old.subarray(at + len)]), tmp = file + '.dorchestra-tmp';
    await fs.promises.writeFile(tmp, out);
    let tries = 0;
    for (;;) { try { await fs.promises.rename(tmp, file); break; } catch (err) { if (++tries > 10) { try { fs.unlinkSync(tmp); } catch (x) {} return { ok: false, err: 'busy' }; } await new Promise(r => setTimeout(r, 300)); } }
    return { ok: true, size: out.length };
  } catch (err) { return { ok: false, err: String(err && err.code || err) }; }
});

// ---------------------------------------------------------------- 1.24.1: lyrics translation (Google Translate's web endpoint only)
ipcMain.handle('dm:trGet', async (e, url) => {
  try {
    const u = new URL(String(url));
    if (u.protocol !== 'https:' || u.hostname !== 'translate.googleapis.com' || u.pathname !== '/translate_a/single') return { status: 0, body: 'refused' };
    const r = await net.fetch(u.toString());
    return { status: r.status, body: await r.text() };
  } catch (err) { return { status: 0, body: String(err) }; }
});

// ---------------------------------------------------------------- 1.24: sync with the phone over Wi-Fi (local network addresses only)
ipcMain.handle('dm:syncRequest', async (e, method, url, body) => {
  try {
    const u = new URL(String(url));
    const h = u.hostname;
    if (u.protocol !== 'http:' || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|127\.)/.test(h) || u.pathname !== '/dorchestra-sync') return { status: 0, body: 'refused' };
    const http = require('http');
    return await new Promise(res => {
      const data = method === 'POST' ? Buffer.from(String(body || ''), 'utf8') : null;
      const rq = http.request({ hostname: h, port: u.port || 80, path: u.pathname + u.search, method: method === 'POST' ? 'POST' : 'GET', timeout: 15000,
        headers: data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {} }, r => {
        const chunks = []; let n = 0;
        r.on('data', c => { n += c.length; if (n > 60 * 1024 * 1024) { rq.destroy(); res({ status: 0, body: 'too big' }); } else chunks.push(c); });
        r.on('end', () => res({ status: r.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      });
      rq.on('timeout', () => { rq.destroy(); res({ status: 0, body: 'timeout' }); });
      rq.on('error', err => res({ status: 0, body: String(err && err.code || err) }));
      if (data) rq.write(data); rq.end();
    });
  } catch (err) { return { status: 0, body: String(err) }; }
});

// ---------------------------------------------------------------- scanning: walk the drives, report songs in batches
const scans = new Map();
ipcMain.on('dm:scan', async (e, id) => {
  const wc = e.sender, token = {}; scans.set(id, token);
  const roots = rootsFor(id); if (id === 'pc') { const d = downloadsDir(); if (!roots.some(r => d.toLowerCase().startsWith(r.toLowerCase()))) roots.push(d); }
  let batch = [], seen = new Set();
  const flush = done => { if (wc.isDestroyed()) return; wc.send('dm:scanBatch', id, JSON.stringify(batch), !!done); batch = []; };
  async function walk(dir, depth) {
    if (depth > 24 || scans.get(id) !== token) return;
    let ents; try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (err) { return; }
    for (const d of ents) {
      const full = path.join(dir, d.name);
      if (d.isDirectory()) {
        const low = d.name.toLowerCase();
        // OneDrive folders are left out of the automatic scan: reading online-only files there would download them (add the folder by hand to include it)
        if (SKIP.has(low) || d.name.startsWith('.') || d.name.startsWith('$') || (id === 'pc' && low.startsWith('onedrive'))) continue;
        await walk(full, depth + 1);
      } else if (d.isFile() && AUDIO.test(d.name)) {
        let st; try { st = await fs.promises.stat(full); } catch (err) { continue; }
        if (st.size < 40 * 1024) continue;                     // system sounds and tiny clips
        const key = full.toLowerCase(); if (seen.has(key)) continue; seen.add(key);
        batch.push({ n: d.name, s: st.size, p: disp(dir), d: full, m: Math.round(st.mtimeMs) });
        if (batch.length >= 300) flush(false);
      }
    }
  }
  for (const r of roots) { try { if (fs.existsSync(r)) await walk(r, 0); } catch (err) {} }
  flush(true);
});

// ---------------------------------------------------------------- the browser window
function openBrowser(url) {
  url = url || 'https://www.google.com/';
  if (browserWin && !browserWin.isDestroyed()) { browserWin.page.webContents.loadURL(url); browserWin.show(); browserWin.focus(); return; }
  const bw = new BaseWindow({ width: 1200, height: 820, title: 'D’Orchestra browser', icon: path.join(__dirname, 'build', 'icon.png'), backgroundColor: '#121212', autoHideMenuBar: true });
  const bar = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'browser-preload.js'), contextIsolation: true, sandbox: true } });
  const page = new WebContentsView({ webPreferences: { partition: 'persist:browser', contextIsolation: true, sandbox: true } });
  bw.contentView.addChildView(bar); bw.contentView.addChildView(page);
  bw.page = page; bw.bar = bar; browserWin = bw;
  const BAR_H = 52;
  const lay = () => { const b = bw.getContentBounds(); bar.setBounds({ x: 0, y: 0, width: b.width, height: BAR_H }); page.setBounds({ x: 0, y: BAR_H, width: b.width, height: Math.max(0, b.height - BAR_H) }); };
  bw.on('resize', lay); lay();
  bar.webContents.loadFile(path.join(__dirname, 'browser.html'));
  const wc = page.webContents;
  const tell = () => { if (bar.webContents.isDestroyed() || wc.isDestroyed()) return; bar.webContents.send('br:state', { url: wc.getURL(), title: wc.getTitle(), back: wc.navigationHistory.canGoBack(), fwd: wc.navigationHistory.canGoForward(), loading: wc.isLoading() }); };
  ['did-start-loading', 'did-stop-loading', 'did-navigate', 'did-navigate-in-page', 'page-title-updated'].forEach(ev => wc.on(ev, tell));
  wc.setWindowOpenHandler(({ url: u }) => { if (/^https?:/i.test(u)) wc.loadURL(u); else shell.openExternal(u).catch(() => {}); return { action: 'deny' }; });
  wc.loadURL(url);
  bw.on('closed', () => { browserWin = null; });
}
ipcMain.on('dm:openBrowser', (e, url) => openBrowser(String(url || '')));
ipcMain.on('br:go', (e, u) => { if (browserWin) browserWin.page.webContents.loadURL(u); });
ipcMain.on('br:nav', (e, what) => {
  if (!browserWin) return; const wc = browserWin.page.webContents;
  if (what === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  else if (what === 'fwd' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  else if (what === 'reload') wc.isLoading() ? wc.stop() : wc.reload();
  else if (what === 'folder') { fs.mkdirSync(downloadsDir(), { recursive: true }); shell.openPath(downloadsDir()); }
});

function setupDownloads() {
  const ses = session.fromPartition('persist:browser');
  ses.on('will-download', (e, item) => {
    const dir = downloadsDir(); fs.mkdirSync(dir, { recursive: true });
    let name = item.getFilename().replace(/[\\/:*?"<>|]/g, '_') || 'download', p = path.join(dir, name), i = 1;
    while (fs.existsSync(p)) { const ext = path.extname(name); p = path.join(dir, path.basename(name, ext) + ' (' + (i++) + ')' + ext); }
    item.setSavePath(p);
    const say = (txt) => { if (browserWin && !browserWin.bar.webContents.isDestroyed()) browserWin.bar.webContents.send('br:note', txt); };
    say('Downloading ' + path.basename(p) + '…');
    item.on('done', (ev, st) => {
      if (st === 'completed') {
        say(AUDIO.test(p) ? 'Downloaded ' + path.basename(p) + ' — it’s in your library now' : 'Downloaded ' + path.basename(p) + ' to Music\\D’Orchestra');
        if (AUDIO.test(p) && win && !win.isDestroyed()) win.webContents.send('dm:libChanged');
      } else say('The download of ' + path.basename(p) + ' did not finish');
    });
  });
}

// ---------------------------------------------------------------- app:// : the app's own files, and song files by path
function fileResponse(p, req) {
  const st = fs.statSync(p), size = st.size, type = TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream';
  const head = req.method === 'HEAD', range = req.headers.get('range');
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (m && size > 0) {
    let start = m[1] === '' ? Math.max(0, size - parseInt(m[2] || '0', 10)) : parseInt(m[1], 10);
    let end = m[1] !== '' && m[2] !== '' ? Math.min(size - 1, parseInt(m[2], 10)) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
    const body = head ? null : Readable.toWeb(fs.createReadStream(p, { start, end }));
    return new Response(body, { status: 206, headers: { 'Content-Type': type, 'Content-Length': String(end - start + 1), 'Content-Range': `bytes ${start}-${end}/${size}`, 'Accept-Ranges': 'bytes' } });
  }
  const body = head ? null : Readable.toWeb(fs.createReadStream(p));
  return new Response(body, { status: 200, headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' } });
}
function handleApp(req) {
  const u = new URL(req.url);
  let pth = decodeURIComponent(u.pathname);
  if (pth.startsWith('/saf/')) {                       // /saf/<folder id>/<encoded full path of the song>
    const rest = u.pathname.slice(5), slash = rest.indexOf('/');
    const file = decodeURIComponent(rest.slice(slash + 1));
    if (!(AUDIO.test(file) || PIC.test(file)) || !allowed(file) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
    return fileResponse(file, req);
  }
  if (pth === '/' || pth === '') pth = '/index.html';
  const p = path.normalize(path.join(WEB, pth));
  if (!p.startsWith(WEB) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) return new Response('Not found', { status: 404 });
  return fileResponse(p, req);
}

// ---------------------------------------------------------------- the main window
function songArgs(argv) { return (argv || []).filter(a => AUDIO.test(a) && fs.existsSync(a)); }
function sendOpen(files) {
  if (!files.length) return;
  if (!win || win.webContents.isLoading()) { pendingOpen.push(...files); return; }
  files.forEach(f => opened.add(path.resolve(f).toLowerCase()));
  win.webContents.send('dm:openFiles', JSON.stringify(files.map(f => { const st = fs.statSync(f); return { n: path.basename(f), s: st.size, p: disp(path.dirname(f)), d: f, m: Math.round(st.mtimeMs) }; })));
}
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 420, minHeight: 520, title: 'D’Orchestra', backgroundColor: '#000000', show: false,
    icon: path.join(__dirname, 'build', 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false }
  });
  win.once('ready-to-show', () => win.show());
  win.on('minimize', () => { if (!win.webContents.isDestroyed()) win.webContents.send('dm:minimized'); });
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    // 1.23.1: the mini player is a small window that stays on top (the page fills it in)
    if (frameName === 'dmpip' && (url === 'about:blank' || url === '')) {
      return { action: 'allow', overrideBrowserWindowOptions: { width: 380, height: 170, minWidth: 300, minHeight: 140, alwaysOnTop: true, title: 'D’Orchestra',
        autoHideMenuBar: true, backgroundColor: '#121212', maximizable: false, fullscreenable: false, icon: path.join(__dirname, 'build', 'icon.png'),
        webPreferences: { sandbox: true, contextIsolation: true } } };
    }
    if (/^https?:\/\/(www\.)?google\.[a-z.]+\//i.test(url)) { openBrowser(url); return { action: 'deny' }; }
    if (/^https?:/i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) { e.preventDefault(); if (/^https?:/i.test(url)) shell.openExternal(url).catch(() => {}); } });
  win.webContents.on('did-finish-load', () => { const l = pendingOpen; pendingOpen = []; setTimeout(() => sendOpen(l), 2500); });
  if (process.env.DM_UA) win.webContents.setUserAgent(process.env.DM_UA);   // tests only
  win.loadURL('app://dorchestra/index.html');
  win.on('closed', () => { win = null; if (browserWin && !browserWin.isDestroyed()) browserWin.close(); });
}

// tests only (DM_TEST=1): lets the automated test count windows, minimise, and start a download in the browser
if (process.env.DM_TEST) {
  ipcMain.handle('dm:test', (e, what, arg) => {
    if (what === 'windows') return BaseWindow.getAllWindows().length;
    if (what === 'minimize') { win.minimize(); setTimeout(() => { if (!win.isMinimized()) win.emit('minimize'); }, 300); return true; }   // no window manager under a virtual screen
    if (what === 'download') { session.fromPartition('persist:browser').downloadURL(arg); return true; }
    return null;
  });
}
app.on('second-instance', (e, argv) => {
  if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
  sendOpen(songArgs(argv));
});
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', req => { try { return handleApp(req); } catch (e) { return new Response('Error', { status: 500 }); } });
  setupDownloads();
  pendingOpen = songArgs(process.argv.slice(1));
  createWindow();
});
app.on('window-all-closed', () => app.quit());
