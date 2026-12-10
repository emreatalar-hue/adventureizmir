/* Adventure İzmir hizmet çalışanı: yalnız telefon bildirimleri (Web Push). Sayfaları önbelleğe almaz. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { body: e.data ? e.data.text() : '' }; }
  const url = typeof d.url === 'string' ? d.url : '/';
  e.waitUntil(self.registration.showNotification(d.title || 'Adventure İzmir', {
    body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag, icon: '/img/x/logo.png', lang: 'tr', data: { url }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const raw = (e.notification.data && e.notification.data.url) || '/';
  const target = new URL(raw, self.location.origin);
  const own = target.origin === self.location.origin;
  e.waitUntil((async () => {
    if (own) {
      const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // açık sayfa varsa ona odaklanılır ve adres iletilir (sayfa yeniden yüklenmez); yoksa yeni pencere açılır
      for (const c of all) if (new URL(c.url).origin === self.location.origin) {
        try {
          await c.focus();
          // sayfa onay vermezse (eski sürüm açıksa) adres doğrudan açılır
          const ok = await new Promise(res => { const ch = new MessageChannel(); const to = setTimeout(() => res(false), 1500); ch.port1.onmessage = () => { clearTimeout(to); res(true); }; c.postMessage({ nbgo: target.href }, [ch.port2]); });
          if (!ok && 'navigate' in c) await c.navigate(target.href);
          return;
        } catch (x) { /* sıradaki pencere ya da yeni pencere */ }
      }
    }
    return self.clients.openWindow(target.href);
  })());
});
// tarayıcı aboneliği yenilerse yeni adres sunucuya bildirilir (oturum çerezi aynı sitede gider)
self.addEventListener('pushsubscriptionchange', e => {
  const old = e.oldSubscription;
  e.waitUntil((async () => {
    const s = e.newSubscription || (old && old.options ? await self.registration.pushManager.subscribe(old.options) : null);
    if (!s) return;
    await fetch('/api/push/abone', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Adv': '1' }, body: JSON.stringify({ sub: s.toJSON(), eski: old ? old.endpoint : undefined }) });
  })().catch(() => {}));
});
