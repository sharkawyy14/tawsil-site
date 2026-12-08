/* توصيل — كاش التطبيق (ملفات الواجهة بس) + تحديث النسخة. زوّد الرقم مع كل إصدار. */
const V = 'tawsil-v87';
const SHELL = ['./', './index.html', './app.js', './backend.js', './config.js', './style.css', './manifest.webmanifest', './icon-192.png', './icon-512.png', './fonts/cairo-arabic.woff2', './fonts/cairo-latin.woff2'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== V).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

/* مسموح بالكاش لملفات الواجهة بس — أي حاجة تانية (بيانات، تسجيل دخول، تخزين) بتعدي على النت */
const SHELL_NAMES = ['', 'index.html', 'app.js', 'backend.js', 'config.js', 'style.css', 'manifest.webmanifest', 'version.json', 'icon-192.png', 'icon-512.png', 'cairo-arabic.woff2', 'cairo-latin.woff2', 'sw.js'];

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const name = url.pathname.split('/').pop() || '';
  if (!SHELL_NAMES.includes(name)) return;
  if (name === 'version.json') return;
  /* الأول الشبكة (أو ملفات التطبيق المحدَّثة جوه التطبيق)، والكاش للطوارئ بس —
     عشان أي تحديث يوصل من أول فتحة، ما نفضلش نعرض نسخة قديمة من الكاش. */
  e.respondWith((async () => {
    const cache = await caches.open(V);
    try {
      const res = await fetch(req, { cache: 'no-store' });
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      const fallback = await cache.match('./index.html');
      if (fallback) return fallback;
      throw err;
    }
  })());
});
