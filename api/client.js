/* Adventure İzmir üyelik istemcisi: sitenin claude.ai sürümündeki window.claude.use('db' | 'user')
   arayüzünü bu sunucunun /api uçlarıyla sağlar. Sunucu bu betiği index.html'in <head> kısmına ekler. */
(function () {
  'use strict';
  if (window.claude) return;
  window.__ADVSRV = true;
  var H = { 'Content-Type': 'application/json', 'X-Adv': '1' };
  function api(m, u, b) {
    return fetch(u, { method: m, headers: H, credentials: 'same-origin', cache: 'no-store', body: b === undefined ? undefined : JSON.stringify(b) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || ('HTTP ' + r.status)); e.status = r.status; e.body = j; throw e; } return j; }); });
  }
  var ME = { uid: null };
  var meP = api('GET', '/api/me').then(function (j) { ME = j; return j; }).catch(function () { return ME; });
  var clone = function (v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); };
  var subs = new Set();
  function qsnap(docs) { return { docs: docs.map(function (d) { return { id: d.id, exists: true, data: function () { return clone(d.data); } }; }), size: docs.length, empty: !docs.length, metadata: { fromCache: false } }; }
  function dsnap(id, d) { return { id: id, exists: !!d, data: function () { return d ? clone(d.data) : undefined; }, metadata: { fromCache: false } }; }
  function refresh(s) {
    if (s.busy) { s.again = true; return; }
    s.busy = true;
    var p = s.kind === 'c' ? api('GET', '/api/db/' + s.c).then(function (j) { if (subs.has(s)) s.f(qsnap(j.docs || [])); })
      : api('GET', '/api/db/' + s.c + '/' + s.id).then(function (j) { if (subs.has(s)) s.f(dsnap(s.id, j.doc)); });
    p.catch(function (e) { if (subs.has(s) && s.e) s.e(e); }).then(function () { s.busy = false; if (s.again) { s.again = false; refresh(s); } });
  }
  function sub(s) { subs.add(s); refresh(s); return function () { subs.delete(s); }; }
  function docRef(p) {
    var a = String(p).split('/'), c = a[0], id = a[1], u = '/api/db/' + c + '/' + encodeURIComponent(id);
    return {
      id: id,
      set: function (v) { return api('PUT', u, v).then(function () {}); },
      update: function (v) { return api('PATCH', u, v).then(function () {}); },
      delete: function () { return api('DELETE', u).then(function () {}); },
      get: function () { return api('GET', u).then(function (j) { return dsnap(id, j.doc); }); },
      onSnapshot: function (f, e) { return sub({ kind: 'd', c: c, id: id, f: f, e: e }); }
    };
  }
  var db = {
    collection: function (c) { return { onSnapshot: function (f, e) { return sub({ kind: 'c', c: c, f: f, e: e }); }, doc: function (id) { return docRef(c + '/' + id); } }; },
    doc: docRef
  };
  // canlı güncellemeler
  var es = null, wasDown = false;
  function stream() {
    try { es = new EventSource('/api/events'); } catch (e) { return; }
    es.onmessage = function (ev) {
      var m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      var all = m.c === 'onay' || m.c === 'pub';           // onay değişince görünür belgeler değişebilir
      subs.forEach(function (s) { if (all || (s.c === m.c && (s.kind === 'c' || !m.id || s.id === m.id))) refresh(s); });
    };
    es.onerror = function () { wasDown = true; };
    es.onopen = function () { if (wasDown) { wasDown = false; subs.forEach(refresh); } };
  }
  stream();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) subs.forEach(refresh); });

  var user = {
    id: function () { return meP.then(function (m) { return m.uid || null; }); },
    can: function () { return meP.then(function (m) { return !!m.uid; }); },
    canEdit: function () { return meP.then(function (m) { return !!m.owner; }); },
    isOwner: function () { return meP.then(function (m) { return !!m.owner; }); },
    me: function () { return meP.then(function (m) { return m.uid ? { id: m.uid, name: m.name, email: m.email } : null; }); },
    profiles: function (ids) { return api('POST', '/api/profiles', { ids: ids }).then(function (j) { return j.profiles || {}; }); }
  };
  window.claude = { use: function (n) { return Promise.resolve(n === 'db' ? db : n === 'user' ? user : null); } };
  /* giriş kodu için işlem kanıtı: küçük, hızlı SHA-256 (yalnızca kısa ASCII metin) */
  var K256 = new Int32Array([0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2]);
  var Wb = new Int32Array(64), MB = new Int32Array(16);
  function blk() { /* MB'deki tek bloğun SHA-256 özetinin ilk 32 biti */
    var i, a = 0x6a09e667, b = 0xbb67ae85 | 0, c = 0x3c6ef372, d = 0xa54ff53a | 0, e = 0x510e527f, f = 0x9b05688c | 0, g = 0x1f83d9ab, h = 0x5be0cd19, t1, t2, x, y;
    for (i = 0; i < 64; i++) {
      if (i < 16) Wb[i] = MB[i]; else { x = Wb[i - 15]; y = Wb[i - 2]; Wb[i] = (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + Wb[i - 7] + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10)) + Wb[i - 16] | 0; }
      t1 = h + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K256[i] + Wb[i] | 0;
      t2 = (((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c)) | 0;
      h = g; g = f; f = e; e = d + t1 | 0; d = c; c = b; b = a; a = t1 + t2 | 0;
    }
    return 0x6a09e667 + a | 0;
  }
  var TPL = new Int32Array(16), DG = new Int32Array(12);
  function fill(plen, n) { /* MB = önek + n (ondalık) + dolgu */
    var k = 0, i, L, q = n; do { DG[k++] = 48 + q % 10; q = (q / 10) | 0; } while (q > 0);
    MB.set(TPL); L = plen;
    for (i = k - 1; i >= 0; i--, L++) MB[L >> 2] |= DG[i] << (24 - (L & 3) * 8);
    MB[L >> 2] |= 0x80 << (24 - (L & 3) * 8); MB[15] = L * 8;
  }
  function sha0(str) { /* sınama için: metnin özetinin ilk 32 biti (≤55 bayt) */
    var i, j = str.lastIndexOf(':') + 1; TPL.fill(0); for (i = 0; i < j; i++) TPL[i >> 2] |= (str.charCodeAt(i) & 255) << (24 - (i & 3) * 8);
    fill(j, +str.slice(j)); return blk();
  }
  function solve(c, d) { /* d ≤ 32; c kısa (≤ 40 karakter) */
    var p = c + ':', i; TPL.fill(0); for (i = 0; i < p.length; i++) TPL[i >> 2] |= (p.charCodeAt(i) & 255) << (24 - (i & 3) * 8);
    return new Promise(function (ok) { var n = 0, mask = d >= 32 ? -1 : ~(-1 >>> d), pl = p.length;
      (function step() { var end = n + 50000; for (; n < end; n++) { fill(pl, n); if ((blk() & mask) === 0) return ok(String(n)); } setTimeout(step, 0); })(); });
  }
  function withPow(url, body, tries) {
    return api('GET', '/api/auth/challenge').then(function (ch) { return solve(ch.c, ch.d).then(function (n) {
      var b = {}; for (var k in body) b[k] = body[k]; b.pow = { c: ch.c, d: ch.d, s: ch.s, n: n }; return api('POST', url, b); }); })
      .catch(function (e) { if (e && (e.status === 428 || e.status === 503) && (tries || 0) < 2) return new Promise(function (r) { setTimeout(r, e.status === 503 ? 1500 : 0); }).then(function () { return withPow(url, body, (tries || 0) + 1); }); throw e; });
  }
  function startCode(email, hp) { return withPow('/api/auth/start', { email: email, hp: hp || undefined }, 0); }
  window.advAuth = {
    me: function () { return meP; },
    start: function (email, web) { return startCode(email, web); },
    login: function (email, pw) { return withPow('/api/auth/login', { email: email, pw: pw }, 0); },
    setPassword: function (pw, cur) { return api('POST', '/api/auth/password', { pw: pw, cur: cur || undefined }); },
    logoutAll: function () { return api('POST', '/api/auth/logout', { all: true }); },
    verify: function (email, code, name) { return api('POST', '/api/auth/verify', { email: email, code: code, name: name || undefined }); },
    rename: function (name) { return api('POST', '/api/me', { name: name }); },
    logout: function () { return api('POST', '/api/auth/logout'); }
  };
})();
