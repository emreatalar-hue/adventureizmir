// Türkiye sınırı denetimi (sunucu): sayfadaki inTR / gmRaw / gmNames mantığının karşılığı.
// Onay bekleyen yurt dışı üye turlarını süzmek (api/index.js) ve duyurmamak (api/push.js) için kullanılır.
// public/data/tr.json bir kez okunur; bellekte yalnız ülke sınırları ve yer adları tutulur.
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const TRADA = [[27.45, 40.55, 27.75, 40.68], [27.45, 40.44, 27.66, 40.55], [25.95, 39.78, 26.1, 39.86], [26.58, 39.28, 26.74, 39.38], [29.03, 40.83, 29.14, 40.89], [27.35, 36.65, 27.85, 36.8], [44.4, 39.4, 44.65, 39.6], [26.83, 38.2, 26.92, 38.27]];
const ringIn = (r, x, y) => { let ins = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins; } return ins; };
const bb = r => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const p of r) { if (p[0] < a) a = p[0]; if (p[1] < b) b = p[1]; if (p[0] > c) c = p[0]; if (p[1] > d) d = p[1]; } return [a, b, c, d]; };
const nk = x => String(x).toLocaleLowerCase('tr').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const dec = s => { try { return decodeURIComponent(s); } catch (e) { return s; } };

const cache = new Map();
function createTr(file, log = console) {
  if (cache.has(file)) return cache.get(file);
  let R = null, FOR = [], N = new Map(), ILLER = new Set();
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const C = j && j.map && Array.isArray(j.map.C) ? j.map.C : [];
    const t = C.find(c => c[0] === 'Turkey');
    if (t) { R = t[1]; FOR = C.filter(c => c[0] !== 'Turkey').flatMap(c => c[1]).map(r => [bb(r), r]); }
    // yer adları: il ve yerler (tr.json) ile ilçeler (data/yer/*.json); yalnız tam ad eşleşmesi kullanılır
    const add = (nm, lon, lat) => { if (!isFinite(lon) || !isFinite(lat)) return; for (const k of new Set([nk(nm), nk(String(nm).split('(')[0])])) if (k && !N.has(k)) N.set(k, [lon, lat]); };
    (Array.isArray(j.n) ? j.n : []).forEach(x => add(x[0], +x[2], +x[1]));
    ILLER = new Set((Array.isArray(j.n) ? j.n : []).filter(x => x[3] === 'il').map(x => nk(x[0])));
    const yd = path.join(path.dirname(file), 'yer');
    for (const f of fs.existsSync(yd) ? fs.readdirSync(yd).filter(f => /^\d+\.json$/.test(f)) : []) {
      try { const y = JSON.parse(fs.readFileSync(path.join(yd, f), 'utf8')); for (const [ilce, L] of Object.entries((y && y.d) || {})) { const q = Array.isArray(L) && L.find(v => Array.isArray(v) && isFinite(+v[1]) && isFinite(+v[2])); if (q) add(ilce, +q[2], +q[1]); } } catch (e) { /* bu il atlanır */ }
    }
  } catch (e) { log.warn('[tr] sınır verisi okunamadı:', e && e.message); }
  const IN = new Map();
  // Türkiye içi mi: ülke sınırı içinde, bilinen adalardan birinde, sınıra 3 km'den yakın ya da başka ülkenin sınırında değil ve 8 km'den yakın
  function inTR(p) {
    const x = +p[0], y = +p[1]; if (!isFinite(x) || !isFinite(y)) return null;
    if (!R) return x >= 25.6 && x <= 44.9 && y >= 35.8 && y <= 42.2;   // sınır verisi yoksa kaba kutu
    const ck = x.toFixed(3) + ',' + y.toFixed(3); if (IN.has(ck)) return IN.get(ck);
    if (x >= 29.54 && x <= 29.62 && y >= 36.12 && y <= 36.17) { IN.set(ck, false); return false; }   // Meis
    let ins = R.some(r => ringIn(r, x, y)) || TRADA.some(b => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);
    if (!ins) {
      const cy = Math.cos(y * Math.PI / 180); let best = 1e9;
      for (const r of R) for (let i = 1; i < r.length; i++) { const a = r[i - 1], b = r[i], ax = (a[0] - x) * cy, ay = a[1] - y, dx = (b[0] - a[0]) * cy, dy = b[1] - a[1], L = dx * dx + dy * dy; const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0; const qx = ax + t * dx, qy = ay + t * dy, dd = qx * qx + qy * qy; if (dd < best) best = dd; }
      const km = Math.sqrt(best) * 111; if (km <= 3) ins = true; else if (km <= 8) ins = !FOR.some(([b, r]) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && ringIn(r, x, y));
    }
    if (IN.size > 5000) IN.clear(); IN.set(ck, ins); return ins;
  }
  // tam ad eşleşmesi (Türkçe harfler ve büyük/küçük harf normalize); kısmi eşleşme okunamayan sayılır (Kastellorizo≠Kaş, Musul≠Muş)
  const byName = seg => {
    const w = nk(String(seg).replace(/\+/g, ' ').split(',')[0]); if (!w) return null;
    if (N.has(w)) return N.get(w);
    // "Ödemiş İzmir" biçimi: sondaki il adı atılıp tam eşleşme denenir
    const ws = w.split(' '); for (let i = ws.length - 1; i > 0; i--) { const tail = ws.slice(i).join(' '), head = ws.slice(0, i).join(' '); if (ILLER.has(tail) && N.has(head)) return N.get(head); }
    return null;
  };
  // bağlantıdaki noktalar [boylam, enlem]; okunamayan bir durak varsa null (temkinli: tur gizlenir)
  const gk = u => { try { return new URL(String(u)).href; } catch (e) { return String(u || ''); } };
  function tourPts(S, u0) {
    // üye turlarında kullanılan kısa bağlantıların kalıcı çözümü (S.gmt, api/index.js); S.gmc önbelleğinden silinse de korunur
    const g = S.gmt && (Object.hasOwn(S.gmt, String(u0 || '')) ? S.gmt[String(u0 || '')] : Object.hasOwn(S.gmt, gk(u0)) ? S.gmt[gk(u0)] : null);
    if (g) return Array.isArray(g.p) && g.p.length ? g.p : null;
    let u = String(u0 || ''); if (S.gmc && Object.hasOwn(S.gmc, u)) u = S.gmc[u]; else { try { const h = new URL(u).href; if (S.gmc && Object.hasOwn(S.gmc, h)) u = S.gmc[h]; } catch (e) { /* */ } }
    // yalnız Google Haritalar adresi ayrıştırılır; çözülmemiş kısa bağlantı (maps.app.goo.gl, goo.gl, başka kısaltıcılar) ya da başka
    // bir adres okunamayan sayılır: bağlantıya eklenmiş sahte koordinat/ad (#, ?…) kararı etkilemesin
    let host = ''; try { host = new URL(u).hostname.toLowerCase(); } catch (e) { return null; }
    if (!/^(www\.|maps\.)?google\.[a-z]{2,3}(\.[a-z]{2})?$/.test(host)) return null;
    const d = dec(u), out = []; let m, data = 0;
    for (m of d.matchAll(/!1d(-?\d+\.\d+)!2d(-?\d+\.\d+)/g)) { out.push([+m[1], +m[2]]); data++; }
    for (m of d.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)) out.push([+m[2], +m[1]]);
    const dm = /\/maps\/dir\/([^?#]*)/.exec(u);
    if (dm) {
      let named = 0, lost = 0;
      for (const s0 of dm[1].split('/')) {
        const seg = dec(s0.replace(/\+/g, ' ')); if (!seg || seg[0] === '@' || seg.startsWith('data=')) break;
        const c = /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/.exec(seg); if (c) { out.push([+c[2], +c[1]]); continue; }
        named++; const p = byName(seg); if (p) out.push(p); else lost++;
      }
      // adı tanınmayan durak (ör. yurt dışı bir şehir) ve onu karşılayacak kadar data koordinatı yoksa karar verilemez
      if (lost && data < named) return null;
    }
    for (m of d.matchAll(/(@)?(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/g)) if (!m[1]) out.push([+m[3], +m[2]]);
    if (!out.length) for (m of d.matchAll(/@(-?\d{1,2}\.\d{3,}),(-?\d{1,3}\.\d{3,})/g)) out.push([+m[2], +m[1]]);   // yalnız harita merkezi varsa (yer bağlantısı)
    return out.length ? out.slice(0, 200) : null;
  }
  // Türkiye dışına çıkıyor ya da okunamıyor mu (onay ayrıca denetlenir)
  function disOrUnknown(S, u) { const P = tourPts(S, u); return !P || P.some(p => inTR(p) === false); }
  const api = { inTR, tourPts, disOrUnknown, gk, ready: !!R };
  cache.set(file, api); return api;
}

module.exports = { createTr };
