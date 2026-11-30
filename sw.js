// はるにれの丘：一度開いたら、電波が弱くても遊べるように（B1。0.9.64、0.9.65 で直した）
// build.js が版の数字を入れて dist/sw.js にする（版が変わるたびに、この文が変わり、新しい仕組みに入れかわる）
// ・ゲームのページ（index.html）と本当のお知らせ（news.json）は、いつも新しい版を先に読む。
//   読めない時と、WAIT をすぎても届かない時だけ、しまっておいた写しを出す（届いたら、次のために写しを新しくする）
// ・字体（fonts/）とアイコンは、しまっておいた写しを先に使う。字体は、版が変わっても消さない置き場（FONT_CACHE）に
// ・three.js は、0.9.99 の次から、ページの中に入っている（2026-11-30、レビュー M9）。字体も、同じ所の fonts/ から（Google Fonts へは問い合わせない）
const VER = '0.9.100';
const CACHE = 'harunire-' + VER;
const PAGE = new URL('./', self.location).href;
const CORE = ['manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png'];
const FONT_CACHE = 'harunire-fonts-1'; // 字体の中身を変えた時は、数を1つ進める（前の置き場は、activate で消える）
const WAIT = 4000;
const FONT_DIR = new URL('fonts/', self.location).pathname;

async function keepOne(c, url) {
  try { const r = await fetch(url, { cache: 'reload', mode: 'cors' }); if (r.ok) { await c.put(url, r); return; } } catch (e) { /* 次の手で */ }
  try { const r = await fetch(url, { cache: 'reload', mode: 'no-cors' }); if (r.ok || r.type === 'opaque') await c.put(url, r); } catch (e) { /* 開いた時に、しまう */ }
}
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    // ページだけは必ず。しまえなければ、前の仕組みのまま（前の写しを消さない）
    const page = await fetch(PAGE, { cache: 'reload', credentials: 'same-origin' });
    if (!page.ok) throw new Error('page ' + page.status);
    await c.put(PAGE, page);
    await Promise.all(CORE.map((u) => keepOne(c, new URL(u, self.location).href)));
    await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('harunire-') && k !== CACHE && k !== FONT_CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
// 新しい版を先に。WAIT をすぎたら写しを出す。ネットの返事は、届いたらすぐページへ渡し、写しは裏でしまう
// （0.9.65：しまい終わるまで渡さない作りだと、iPhone の WebKit で止まり、画面の頭の字体の CSS を待って真っ白になることがあった）
function fresh(e, url, key) {
  const net = fetch(url, { cache: 'no-cache', credentials: 'same-origin' });
  // 写しのための複製は、ページが読みはじめる前に（この then が、下の race より先に呼ばれる）
  e.waitUntil(net.then((r) => { if (r && r.ok) { const cp = r.clone(); return caches.open(CACHE).then((c) => c.put(key, cp)); } }).catch(() => {}));
  const timer = new Promise((ok) => setTimeout(() => ok(null), WAIT));
  return Promise.race([net.catch(() => null), timer]).then((r) => r || caches.match(key).then((old) => old || net));
}
// 写しを先に。ない時はネットから読んで、すぐ渡す（写しは裏でしまう。同じ所の小さなファイルと字体の CSS は、裏で新しくする）
function kept(e, req, quiet) {
  return caches.match(req, { ignoreVary: true }).then((hit) => {
    if (hit && quiet) return hit;
    const net = fetch(req);
    e.waitUntil(net.then((r) => { if (r && (r.ok || r.type === 'opaque')) { const cp = r.clone(); return caches.open(CACHE).then((c) => c.put(req, cp)); } }).catch(() => {}));
    return hit || net;
  });
}
// 字体：写しを先に。なければネットから読んで渡し、字体の置き場にしまう（同じ字体は変わらないので、裏で読み直さない）
function font(e, req) {
  return caches.open(FONT_CACHE).then((c) => c.match(req).then((hit) => {
    if (hit) return hit;
    const net = fetch(req);
    e.waitUntil(net.then((r) => { if (r && r.ok) return c.put(req, r.clone()); }).catch(() => {}));
    return net;
  }));
}
self.addEventListener('fetch', (e) => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url), same = url.origin === self.location.origin;
  let p = null;
  if (req.mode === 'navigate' || (same && (url.href === PAGE || url.pathname.endsWith('/index.html')))) p = fresh(e, req.url, PAGE);
  else if (same && url.pathname.endsWith('/news.json')) p = fresh(e, req.url, url.origin + url.pathname);
  else if (same && url.pathname.startsWith(FONT_DIR)) p = font(e, req);
  else if (same) p = kept(e, req, false);
  if (!p) return;
  // どこかでつまずいても、ふつうにネットから読む（仕組みのせいで開けない、ということがないように）
  e.respondWith(p.then((r) => r || fetch(req)).catch(() => fetch(req)));
});
