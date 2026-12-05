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
  window.advAuth = {
    me: function () { return meP; },
    start: function (email) { return api('POST', '/api/auth/start', { email: email }); },
    verify: function (email, code, name) { return api('POST', '/api/auth/verify', { email: email, code: code, name: name || undefined }); },
    rename: function (name) { return api('POST', '/api/me', { name: name }); },
    logout: function () { return api('POST', '/api/auth/logout'); }
  };
})();
