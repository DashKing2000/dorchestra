/* D’Orchestra service worker: works offline after the first visit */
const CACHE='dmusic-202612180816';
const ASSETS=['./','index.html','manifest.webmanifest','vendor/jsmediatags.min.js','vendor/lame.min.js','vendor/chromaprint.js','icons/apple-touch-icon.png','icons/favicon-32.png','icons/favicon-64.png','icons/dorch-96.png','icons/dorch-192.png'];
self.addEventListener('install',function(e){ e.waitUntil(caches.open(CACHE).then(function(c){ return c.addAll(ASSETS); }).then(function(){ return self.skipWaiting(); })); });
self.addEventListener('activate',function(e){ e.waitUntil(caches.keys().then(function(ks){ return Promise.all(ks.filter(function(k){ return k!==CACHE; }).map(function(k){ return caches.delete(k); })); }).then(function(){ return self.clients.claim(); })); });
self.addEventListener('fetch',function(e){
  var r=e.request; if(r.method!=='GET') return;
  var u=new URL(r.url); if(u.origin!==location.origin) return;
  if(u.pathname.indexOf(new URL('download/',self.registration.scope).pathname)===0) return;   /* the download page and the APK: straight from the site, never kept as the app */
  if(r.mode==='navigate'){   /* network first so updates arrive, cache when offline */
    e.respondWith(fetch(r).then(function(res){ var cp=res.clone(); caches.open(CACHE).then(function(c){ c.put('index.html',cp); }); return res; }).catch(function(){ return caches.match('index.html'); }));
    return;
  }
  e.respondWith(caches.match(r,{ignoreSearch:true}).then(function(hit){ return hit || fetch(r).then(function(res){ var cp=res.clone(); caches.open(CACHE).then(function(c){ c.put(r,cp); }); return res; }); }));
});
