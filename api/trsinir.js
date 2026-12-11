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
// ayrıştırıcı sürümü: kurallar değişince artırılır; S.gmt'deki eski sürüm kayıtları açılışta yeniden hesaplanır (api/index.js gmtSync)
const PARSER_V = 4;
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
  // virgülden sonraki her parça yalnız tanınan il/ilçe/yer adı (ör. "Bergama/İzmir"), 5 haneli posta kodu ya da Türkiye olabilir;
  // başka bir şey varsa ("Karaburun, Albania", "Kemer, Greece") durak okunamayan sayılır
  const ULKE = new Set(['turkiye', 'turkey', 'turkiye cumhuriyeti']);
  // posta kodu yalnız Türkiye aralığında (01000–81999)
  const okTail = part => String(part).split('/').every(raw => { const r = raw.replace(/(^|\s)(0[1-9]|[1-7]\d|8[01])\d{3}(?=\s|$)/g, ' '), k = nk(r); if (!k) return !/\p{L}|\d/u.test(r); return N.has(k) || ULKE.has(k); });
  // önce NFKC; sonra durak yalnız Türk Latin harfleri, rakam, boşluk ve . - ' / ( ) + , içerebilir. Başka alfabe, sembol, emoji,
  // bölge göstergesi ya da kontrol/biçim karakteri varsa okunamayan (nk'nin sessizce düşüreceği hiçbir şey kabul edilmez)
  const IZIN = /^[A-Za-zÇĞİÖŞÜçğıöşüÂâÎîÛû0-9 .\-'\/()+,]*$/;
  const byName = seg => {
    const s = String(seg).replace(/\+/g, ' ').normalize('NFKC'); if (!IZIN.test(s)) return null;
    const parts = s.split(','), w = nk(parts[0]); if (!w) return null;
    if (!parts.slice(1).every(okTail)) return null;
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
    if (g) return g.v === PARSER_V && Array.isArray(g.p) && g.p.length ? g.p : null;   // eski sürüm kayıt güncellenene dek okunamayan
    let u = String(u0 || ''); if (S.gmc && Object.hasOwn(S.gmc, u)) u = S.gmc[u]; else { try { const h = new URL(u).href; if (S.gmc && Object.hasOwn(S.gmc, h)) u = S.gmc[h]; } catch (e) { /* */ } }
    // Yalnız Google Haritalar adresi ayrıştırılır (gmcoz ile aynı dar liste); çözülmemiş kısa bağlantı ya da başka adres okunamayan sayılır.
    // Koordinat ve adlar YALNIZ yol (pathname) bölümlerinden okunur: /maps/dir/ durakları, @ harita merkezi, data= parçası.
    // Sorgu (?…) ve # okunmaz; tek istisna Google'ın resmi api=1 parametreleri (origin, destination, waypoints, query), kesin biçimde.
    let U; try { U = new URL(u); } catch (e) { return null; }
    if (U.protocol !== 'https:' || U.username || U.password || U.port || !/^(www\.|maps\.)?google\.com(\.tr)?$/.test(U.hostname.toLowerCase())) return null;
    // VARSAYILAN RED: yalnız bilinen biçimler (dir, place, search, @) kesin kurallarla okunur; geri kalan her şey okunamayan sayılır
    // (tur gizlenir, yönetici "✓ Onayla" ile açar).
    const segs = U.pathname.split('/').slice(1).map(x => dec(x.replace(/\+/g, ' ')));
    if (segs[0] !== 'maps') return null;
    const out = [], COORD = /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/;
    // durak: koordinat ya da tanınan tam ad; tanınmayan ad varsa (data koordinatı olsa bile) karar verilemez
    const stop = x => { const c = COORD.exec(x); if (c) return [+c[2], +c[1]]; return byName(x); };
    let kind = segs[1] || '', rest;
    if (kind.startsWith('@')) { kind = '@'; rest = segs.slice(1); } else if (['dir', 'place', 'search'].includes(kind)) rest = segs.slice(2); else return null;
    // yol: önce ad/durak bölümleri, sonra en çok bir @ ve en çok bir data= (bu sırayla); onlardan sonra başka bölüm olamaz
    let at = null, dataSeg = '', phase = 0; const body = [];
    for (const x of rest) {
      if (!x) continue;
      if (x[0] === '@') { const c = /^@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)(,\d+(\.\d+)?[zma])*$/.exec(x); if (!c || phase > 0) return null; at = [+c[2], +c[1]]; phase = 1; continue; }
      if (x.startsWith('data=')) { if (phase > 1) return null; dataSeg = x; phase = 2; continue; }
      if (phase > 0) return null; body.push(x);
    }
    // data içindeki yer kimliği (!1s) tek başına engel değil; karar !3d!4d / !1d!2d koordinatlarına göre verilir (Emre'nin kararı, 2026-12-11)
    // sorgu: yalnız resmi api=1 biçimi okunur; izinli parametreler dışında ya da tekrarlanan parametre varsa okunamayan
    const keys = [...U.searchParams.keys()], api = U.searchParams.has('api');
    if (api) {
      const OK = new Set(['api', 'origin', 'destination', 'waypoints', 'travelmode', 'query']);
      if (keys.some(k => !OK.has(k)) || new Set(keys).size !== keys.length || U.searchParams.get('api') !== '1' || body.length || at || dataSeg) return null;
    }
    const P = k => U.searchParams.get(k);
    if (kind === 'dir') {
      if (api) {   // /maps/dir/?api=1&origin=…&destination=…&waypoints=a|b
        if (!P('destination') || keys.includes('query')) return null;
        for (const x of [P('origin'), P('destination'), ...String(P('waypoints') || '').split('|')].filter(x => x !== null && x !== '')) { const p = stop(x); if (!p) return null; out.push(p); }
      } else { if (!body.length) return null; for (const x of body) { const p = stop(x); if (!p) return null; out.push(p); } }
    } else if (kind === 'search') {
      if (api) { if (!P('query') || keys.some(k => k !== 'api' && k !== 'query')) return null; const p = stop(P('query')); if (!p) return null; out.push(p); }
      else { if (body.length !== 1) return null; const p = stop(body[0]); if (!p) return null; out.push(p); }
    } else if (kind === 'place') {
      // yer adı tam eşleşmeyle tanınmalı ve @/data koordinatları da Türkiye içi olmalı
      if (api || body.length !== 1) return null; const p = stop(body[0]); if (!p) return null; out.push(p);
    } else if (api || !at) return null;   // /maps/@enlem,boylam
    let m;
    for (m of dataSeg.matchAll(/!1d(-?\d+\.\d+)!2d(-?\d+\.\d+)/g)) out.push([+m[1], +m[2]]);
    for (m of dataSeg.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)) out.push([+m[2], +m[1]]);
    if (at && kind !== 'dir') out.push(at);   // harita merkezi: yer, arama ve @ bağlantılarında
    return out.length ? out.slice(0, 200) : null;
  }
  // Türkiye dışına çıkıyor ya da okunamıyor mu (onay ayrıca denetlenir)
  function disOrUnknown(S, u) { const P = tourPts(S, u); return !P || P.some(p => inTR(p) === false); }
  const api = { inTR, tourPts, disOrUnknown, gk, V: PARSER_V, ready: !!R };
  cache.set(file, api); return api;
}

module.exports = { createTr };
