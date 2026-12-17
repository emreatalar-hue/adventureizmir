'use strict';
// Haritaya ekle (Emre'nin isteği, 2026-12-17): yerel seçim rota başına saklanır, başka rotayı etkilemez;
// grup turundan gelen seçimlerle çift kayıt olmadan birleşir; çıkarma yalnız ekleyen ya da turu açan içindir.
// index.html'deki işlevler küçük bir sahte ortamda çalıştırılır.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');

function kur({ srv = false, uid = 'u1' } = {}) {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const a = html.indexOf('/* ---------- haritaya ekle'), b = html.indexOf("document.addEventListener('click',e=>{const b=e.target.closest('.secb[data-sr]')", a);
  assert.ok(a > 0 && b > a, 'haritaya ekle bölümü bulundu');
  const POIS = {}; let seq = 0, saved = 0;
  const ctx = {
    store: {}, save: () => saved++, GR: { list: [], names: {} }, CL: { uid }, window: srv ? { __ADVSRV: 1 } : {},
    esc: s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    poiReg: o => { const k = 'p' + (seq++); POIS[k] = o; return k; }, maps: new Map(), routePois: () => [], poiMk: x => x, drawMap: () => {},
    document: { querySelectorAll: () => [], querySelector: () => null }, $: () => null, location: { hash: '' }, rs: { sel: null }, D: { routes: [] },
    toast: () => {}, grApi: async () => ({}), namesC: async () => ({}), meOk: () => true, setInterval: () => 0, Date, Math, JSON, Map, Set, Array, Object, String, Number, isFinite
  };
  vm.createContext(ctx);
  vm.runInContext(html.slice(a, b) + '\n;this.__x={secItem,secAll,secSt,secMks,secBtn,secWrap,secToggle,secK};', ctx);
  return { ...ctx.__x, ctx, POIS, get saved() { return saved; } };
}
const eq = (a, b, m) => assert.strictEqual(JSON.stringify(a), JSON.stringify(b), m);   // vm ortamındaki diziler için
const R = { id: 'b01', poi: [
  { n: 'Thyateira Antik Kenti', id: 'ChIJPekihgPSuRQR3xgaYSFivm0', r: 4.5, c: 671, ic: '🏛', cat: 'Antik kent', km: 92, off: 0.6, p: [27.8362, 38.9202] },
  { n: 'Akhisar Müzesi', id: 'ChIJ85i0fwTSuRQRArAfNFzWg9g', r: 4.3, c: 404, ic: '🖼', cat: 'Müze', km: 92, off: 0.5, p: [27.8372, 38.9204] },
  { n: 'Koordinatsız lokanta', id: 'ChIJxxxxxxxxxxxxxx', r: 4.5, c: 10, ic: '🍴' }] };

test('yerel seçim: rota başına saklanır, başka rotayı etkilemez, seçilmeyenler aynı kalır', async () => {
  const k = kur();
  assert.strictEqual(k.secItem(R.poi[2]), null, 'koordinatı olmayan yerde düğme yok');
  assert.strictEqual(k.secWrap('<a>x</a>', 'r-b01', k.secItem(R.poi[2])), '<a>x</a>', 'koordinatsız kart değişmez');
  const P2 = R.poi.slice(0, 2), once = k.secMks('r-b01', P2);
  eq(once.map(m => m.t), ['ico', 'ico'], 'seçim yokken iki yeşil işaret');
  assert.ok(once.every(m => m.key), 'yeşil işaretler dokunulabilir');
  const it = k.secItem(R.poi[1]);
  assert.match(k.secBtn('r-b01', it), /aria-pressed="false"[^>]*>📍 Haritaya ekle/);
  await k.secToggle('r-b01', it);
  eq(k.ctx.store.sec['r-b01'].map(s => s.k), ['g:ChIJ85i0fwTSuRQRArAfNFzWg9g']);
  assert.ok(k.saved > 0, 'kaydedildi');
  const sonra = k.secMks('r-b01', P2);
  eq(sonra.map(m => m.t), ['ico', 'sec'], 'seçilen belirgin işaret, en üstte');
  eq(sonra[0].p, once[0].p, 'seçilmeyen işaret aynı');
  assert.match(k.secBtn('r-b01', it), /aria-pressed="true"[^>]*>✓ Haritada · çıkar/);
  eq(k.secMks('r-d01', P2).map(m => m.t), ['ico', 'ico'], 'başka rota etkilenmez');
  eq(R.poi[1].p, [27.8372, 38.9204], 'rota verisi değişmez');
  await k.secToggle('r-b01', it);
  assert.ok(!k.ctx.store.sec['r-b01'], 'çıkarınca kayıt silinir');
  eq(k.secMks('r-b01', P2).map(m => m.t), ['ico', 'ico'], 'normale döner');
});

test('grup turu seçimi: yerel ile birleşir, çift kayıt yok, çıkarma yetkisi', () => {
  const k = kur({ srv: true, uid: 'u3' });
  const it = k.secItem(R.poi[0]);
  k.ctx.store.sec['r-b01'] = [{ k: it.k, n: it.n, ic: it.ic, p: it.p }];
  k.ctx.GR.list = [{ id: 'g1', by: 'u1', rid: 'b01', joined: true, end: null, sec: [{ k: it.k, n: it.n, ic: '🏛', p: it.p, by: 'u3' }, { k: 'c:27.1000,38.4000', n: 'Lokanta', ic: '🍴', p: [27.1, 38.4], by: 'u1' }] },
    { id: 'g2', by: 'u1', rid: 'b01', joined: false, end: null, sec: [{ k: 'c:27.2000,38.4000', n: 'Gizli', ic: '🍴', p: [27.2, 38.4], by: 'u1' }] }];
  const A = k.secAll('r-b01');
  assert.strictEqual(A.size, 2, 'katılmadığı tur sayılmaz, çift kayıt yok');
  assert.ok(A.get(it.k).loc && A.get(it.k).sh.length === 1);
  assert.strictEqual(k.secSt('r-b01', it.k).can, true, 'kendi eklediğini çıkarabilir');
  const st = k.secSt('r-b01', 'c:27.1000,38.4000'); assert.strictEqual(st.on, true); assert.strictEqual(st.can, false, 'başkasının eklediğini çıkaramaz');
  assert.match(k.secBtn('r-b01', { k: 'c:27.1000,38.4000', n: 'Lokanta', ic: '🍴', p: [27.1, 38.4] }), /disabled/);
  assert.strictEqual(k.secMks('r-b01', R.poi).filter(m => m.t === 'sec').length, 2, 'rota dışı eklenen yer de haritada');
  k.ctx.GR.list[0].end = Date.now();
  assert.strictEqual(k.secAll('r-b01').size, 1, 'tur bitince yalnız yerel seçim kalır');
  const k2 = kur({ srv: false, uid: 'u3' }); k2.ctx.GR.list = k.ctx.GR.list.map(g => ({ ...g, end: null }));
  assert.strictEqual(k2.secAll('r-b01').size, 0, "claude.ai kopyasında grup seçimi yok");
});
