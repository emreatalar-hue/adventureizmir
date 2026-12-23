'use strict';
// Akıcı haritalar (Emre'nin kararları, 2026-12-13 ve 2026-12-23): sürükleme, iki parmak, atalet, +/− ve tekerlek
// sürerken harita yeniden çizilmez (drawMap / plMap yok); hareket bitince bir kez çizilir. Konvoy hareket sırasında durur.
// index.html'deki pan/zoom bölümü küçük bir sahte ortamda çalıştırılır; dokunuşlar sahte olaylarla verilir.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');

function olaylar() {
  const h = {};
  return { h, addEventListener(t, f) { (h[t] = h[t] || []).push(f); }, removeEventListener(t, f) { h[t] = (h[t] || []).filter(x => x !== f); },
    fire(t, e) { (h[t] || []).slice().forEach(f => f(e)); } };
}
function kur() {
  const a = html.indexOf('/* ---------- pan / zoom ---------- */'), b = html.indexOf('/* ---------- convoy ---------- */', a);
  assert.ok(a > 0 && b > a, 'pan/zoom bölümü bulundu');
  let raf = [], rid = 0, now = 0, timers = [], tid = 0;
  const win = olaylar();
  const cls = () => { const s = new Set(); return { add: (...c) => c.forEach(x => s.add(x)), remove: (...c) => c.forEach(x => s.delete(x)), contains: c => s.has(c), toggle: (c, v) => (v ? s.add(c) : s.delete(c)) }; };
  const svg = { style: { transform: '' } };
  const el = Object.assign(olaylar(), {
    id: 'harita', classList: cls(), style: {}, querySelector: s => (s === 'svg' ? svg : null), querySelectorAll: () => [], appendChild: c => { el._ctl = c; },
    getBoundingClientRect: () => { el._rect = (el._rect || 0) + 1; return { left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300 }; },
    closest: () => null, setPointerCapture() {}, contains: () => true, isConnected: true
  });
  const buttons = [0, 1, 2].map(() => ({ onclick: null }));
  const ctx = {
    maps: new Map(), drawn: 0, Math, Map, Set, Array, Object, JSON, Number, String, MouseEvent: function () {},
    drawMap: (e, o) => { ctx.drawn++; ctx.foldT(e, o); svg.style.transform = ''; e.__D = { sc: 100, kx: 1, cx: 200, cy: 150, W: 400, H: 300, c: o.view.c.slice(), z: o.view.z }; },
    performance: { now: () => now }, requestAnimationFrame: f => { raf.push([++rid, f]); return rid; }, cancelAnimationFrame: id => { raf = raf.filter(x => x[0] !== id); },
    setTimeout: (f, ms) => { timers.push([++tid, now + ms, f]); return tid; }, clearTimeout: id => { timers = timers.filter(x => x[0] !== id); },
    matchMedia: () => ({ matches: false }), getComputedStyle: () => ({ cursor: 'grab' }), navigator: { platform: 'iPhone' },
    document: { createElement: () => ({ set innerHTML(v) {}, querySelectorAll: () => buttons, setAttribute() {}, classList: cls() }) },
    addEventListener: win.addEventListener, removeEventListener: win.removeEventListener, scrollX: 0, scrollY: 0, GR: undefined
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(html.slice(a, b) + '\n;this.foldT=foldT;this.mvEnd=mvEnd;this.panT=panT;this.animZoom=animZoom;this.enablePanZoom=enablePanZoom;this.mvBusy=mvBusy;', ctx);
  const o = { view: { z: 1, c: [27, 38.5] } };
  ctx.maps.set(el, o); el.__D = { sc: 100, kx: 1, cx: 200, cy: 150, W: 400, H: 300, c: [27, 38.5], z: 1 };
  const kare = (ms = 16) => { now += ms; const q = raf; raf = []; q.forEach(x => x[1](now)); };
  const zaman = ms => { const t = now + ms; for (;;) { const n = timers.filter(x => x[1] <= t).sort((p, q) => p[1] - q[1])[0]; if (!n) break; timers = timers.filter(x => x !== n); now = n[1]; n[2](); } now = t; };
  const pe = (t, id, x, y, extra = {}) => ({ type: t, pointerId: id, clientX: x, clientY: y, pointerType: 'touch', target: { closest: () => null, nodeType: 1 }, ...extra });
  return { ctx, el, svg, o, win, buttons, kare, zaman, pe, get now() { return now; }, set now(v) { now = v; } };
}

test('sürükleme ve atalet sırasında drawMap çağrılmaz, bitince bir kez çizilir', () => {
  const k = kur(); k.ctx.enablePanZoom(k.el); k.ctx.drawn = 0;
  k.el.fire('pointerdown', k.pe('pointerdown', 1, 100, 100));
  for (let i = 1; i <= 40; i++) { k.el.fire('pointermove', k.pe('pointermove', 1, 100 + i * 12, 100 + i * 5)); k.kare(); }
  assert.strictEqual(k.ctx.drawn, 0, 'kenardan çok uzağa kayınca da hareket sırasında çizim yok');
  assert.ok(k.svg.style.transform.includes('translate'), 'hareket CSS dönüşümüyle');
  assert.ok(k.el.classList.contains('mv'), 'hareket sınıfı hareket sırasında');
  assert.ok(k.el._rect <= 1, 'kutu ölçüsü hareket başında bir kez alınır');
  k.win.fire('pointerup', k.pe('pointerup', 1, 580, 300));
  for (let i = 0; i < 200 && k.ctx.drawn === 0; i++) k.kare();
  assert.strictEqual(k.ctx.drawn, 1, 'atalet bitince tek çizim');
  assert.ok(!k.el.classList.contains('mv'), 'hareket bitince will-change kalkar');
  assert.strictEqual(k.svg.style.transform, '');
});

test('iki parmak: olaylar karede bir uygulanır, sırasında çizim yok, bırakınca tek çizim', () => {
  const k = kur(); k.ctx.enablePanZoom(k.el); k.ctx.drawn = 0;
  k.el.fire('pointerdown', k.pe('pointerdown', 1, 150, 150)); k.el.fire('pointerdown', k.pe('pointerdown', 2, 250, 150));
  let applied = 0; const T0 = () => k.svg.style.transform;
  for (let i = 1; i <= 30; i++) { k.el.fire('pointermove', k.pe('pointermove', 1, 150 - i * 3, 150)); k.el.fire('pointermove', k.pe('pointermove', 2, 250 + i * 3, 150)); const t = T0(); k.kare(); if (T0() !== t) applied++; }
  assert.strictEqual(k.ctx.drawn, 0, 'yakınlaştırma 1,7 katı aşsa da hareket sırasında çizim yok');
  assert.ok(applied <= 30, 'karede en çok bir uygulama');
  assert.ok(/scale\((1\.[5-9]|2\.)/.test(T0()), 'iki parmak arası 100 → 280 px: ölçek ~2,8 (sınır içinde) ' + T0());
  assert.ok(k.el.classList.contains('mz'), 'ölçek değişince işaret/etiket katmanı gizli (büyümez)');
  k.win.fire('pointerup', k.pe('pointerup', 1, 60, 150)); k.win.fire('pointerup', k.pe('pointerup', 2, 340, 150));
  assert.strictEqual(k.ctx.drawn, 1, 'bırakınca tek çizim');
  assert.ok(k.o.view.z > 2.5 && k.o.view.z < 3, 'yakınlaşma görünüme katıldı: ' + k.o.view.z);
  assert.ok(!k.el.classList.contains('mz') && !k.el.classList.contains('mv'), 'bırakınca katman geri gelir');
});

test('dokunmatik: touchstart pasif, passive:false touchmove yalnız iki parmak sürerken pencerede', () => {
  const k = kur(); k.ctx.window.ontouchstart = null; k.ctx.ontouchstart = null; k.ctx.enablePanZoom(k.el);
  assert.ok((k.el.h.touchstart || []).length === 1, 'touchstart dinleyicisi var');
  assert.ok(!(k.el.h.touchmove || []).length, 'haritada kalıcı touchmove dinleyicisi yok');
  const a = html.indexOf('function enablePanZoom('), src = html.slice(a, html.indexOf('/* ---------- convoy', a));
  assert.ok(/el\.addEventListener\('touchstart',[\s\S]*?\},\{passive:true\}\);/.test(src), 'touchstart pasif');
  assert.ok(!/el\.addEventListener\('touch(start|move)'[^;]*passive:false/.test(src), 'haritada passive:false yok');
  assert.ok(/addEventListener\('touchmove',tmv,\{capture:true,passive:false\}\)/.test(src) && /removeEventListener\('touchmove',tmv,true\)/.test(src), 'pencere touchmove yalnız hareket sırasında');
});

test('art arda +/− basışları tek çizimde birleşir', () => {
  const k = kur(); k.ctx.enablePanZoom(k.el); k.ctx.drawn = 0;
  const [bi, bo] = k.buttons, ev = { stopPropagation() {} };
  bi.onclick(ev); for (let i = 0; i < 8; i++) k.kare(20);
  k.zaman(100); bi.onclick(ev); for (let i = 0; i < 6; i++) k.kare(20); bo.onclick(ev);
  for (let i = 0; i < 20; i++) k.kare(20);
  assert.strictEqual(k.ctx.drawn, 0, 'basışlar sürerken çizim yok');
  k.zaman(400);
  assert.strictEqual(k.ctx.drawn, 1, 'hepsi bitince tek çizim');
  assert.ok(Math.abs(k.o.view.z - 1.6) < 0.02, '1,6 × 1,6 ÷ 1,6 = 1,6: ' + k.o.view.z);
});

test('hareket sürerken gelen çizim isteği bekletilir (drawMap başındaki koşul) ve konvoy durur', () => {
  const d = html.indexOf('function drawMap(el,o){');
  assert.ok(/^function drawMap\(el,o\)\{\n[^\n]*if\(el\.__mv\)\{if\(mvBusy\(el\)\)\{el\.__dq=1;/.test(html.slice(d, d + 300)), 'drawMap hareket sırasında bekletir');
  const t = html.indexOf('function tick(now)');
  assert.ok(html.slice(t, t + 400).includes('if(el.__mv)return;'), 'konvoy hareket sırasında ilerlemez');
  const p = html.indexOf('function applyT(');
  assert.ok(!html.slice(p, html.indexOf('\n', p)).includes('drawMap'), 'applyT yarı yolda çizim yaptırmaz');
  const k = kur(); k.ctx.enablePanZoom(k.el);
  k.el.fire('pointerdown', k.pe('pointerdown', 1, 100, 100));
  for (let i = 1; i <= 5; i++) { k.el.fire('pointermove', k.pe('pointermove', 1, 100 + i * 10, 100)); k.kare(); }
  assert.ok(k.ctx.mvBusy(k.el), 'parmak basılıyken hareket sürüyor sayılır');
  k.win.fire('pointercancel', k.pe('pointercancel', 1, 150, 100));
  assert.ok(!k.ctx.mvBusy(k.el) && !k.el.__mv, 'iptal edilen dokunuşta hareket biter');
});

test('planlayıcı: hareket sırasında viewBox değişmez, plMap çağrılmaz; ölçü hareket başında alınır', () => {
  const a = html.indexOf('function plInitMap(){'), b = html.indexOf('function plMtList(', a);
  const src = html.slice(a, b);
  const mv = src.slice(src.indexOf("s.addEventListener('pointermove'"), src.indexOf("const fin=", src.indexOf("s.addEventListener('pointermove'")));
  assert.ok(!/viewBox|plMap\(|getScreenCTM|clientWidth/.test(mv), 'pointermove yalnız konumu saklar');
  const fr = src.slice(src.indexOf('const frame='), src.indexOf("s.addEventListener('pointerdown'"));
  assert.ok(!/viewBox|plMap\(|getScreenCTM|clientWidth/.test(fr), 'kare uygulaması viewBox ve ölçü okumaz');
  const p = html.indexOf('function plPanT('), q = html.indexOf('function plHalt(', p);
  assert.ok(p > 0 && !/plMap\(|setAttribute\('viewBox'/.test(html.slice(p, html.indexOf('function plFold(', p))), 'plPanT/plZoomT çizim yapmaz');
  assert.ok(html.slice(p, q).includes('function plMvEnd()'), 'hareket sonu tek çizim');
  const m = html.indexOf('function plMap(){');
  assert.ok(html.slice(m, m + 200).includes('if(plBusy()){PL._dq=1;return}'), 'plMap hareket sırasında bekletir');
});

test('işaret katmanı: mz sırasında extra simgeleri de gizlenir; hayalet katman yok', () => {
  const css = html.match(/\.fig\.pz\.mz>svg[^{]*\{visibility:hidden\}/);
  assert.ok(css, 'mz gizleme kuralı');
  for (const k of ['.mko', 'text', 'g[transform]', '.xmk']) assert.ok(css[0].includes(k), 'gizlenir: ' + k);
  const he = html.slice(html.indexOf('function heroExtra('), html.indexOf('function pzW('));
  assert.ok(/<path class="xmk"/.test(he), 'dağ simgesi işaretli');
  assert.ok(/<g transform="translate\(\$\{W-30\},70\)">/.test(he), 'pusula g[transform] ile gizlenir');
  const gr = html.indexOf('extra:({P})=>{let h=\'\';pp.forEach');
  assert.ok(gr > 0 && /<g transform="translate\(/.test(html.slice(gr, gr + 300)), 'grup turu durma halkası g[transform]');
  assert.ok(!/mapGhost|\.mgh\b|svg\.mgh|plGhost|plgh/.test(html), 'hayalet katman yok (mapGhost, .mgh, plGhost, .plgh)');
  assert.ok(!/animation:mzin/.test(html), 'bırakınca boyama uzatan belirme geçişi yok');
});

test('harita dokunma sürerken sayfadan kaldırılırsa pencere touchmove dinleyicisi bırakılır', () => {
  const k = kur(); k.ctx.ontouchstart = null; k.ctx.enablePanZoom(k.el);
  const t = (id, x, y) => ({ identifier: id, clientX: x, clientY: y });
  const two = [t(0, 150, 150), t(1, 250, 150)];
  k.el.fire('touchstart', { touches: [two[0]], changedTouches: [two[0]] });
  k.el.fire('touchstart', { touches: two, changedTouches: [two[1]] });
  assert.strictEqual((k.win.h.touchmove || []).length, 1, 'iki parmakta pencere touchmove eklendi');
  const mk = () => ({ touches: [t(0, 140, 150), t(1, 260, 150)], changedTouches: [], cancelable: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } });
  const e1 = mk(); k.win.fire('touchmove', e1); assert.ok(e1.defaultPrevented, 'bağlıyken engellenir');
  k.el.isConnected = false;
  const e2 = mk(); k.win.fire('touchmove', e2);
  assert.strictEqual(e2.defaultPrevented, false, 'kaldırılınca engellenmez');
  assert.strictEqual((k.win.h.touchmove || []).length, 0, 'pencere touchmove kaldırıldı');
  assert.strictEqual((k.win.h.touchend || []).length, 0, 'pencere touchend kaldırıldı');
  const e3 = mk(); k.win.fire('touchmove', e3); assert.strictEqual(e3.defaultPrevented, false, 'sonraki touchmove serbest');
  assert.ok(!k.ctx.mvBusy(k.el), 'hareket durumu sıfırlandı');
});

test('planlayıcı: ölçek değişince yazı ve simgeler gizlenir, bırakınca tek çizimle geri gelir', () => {
  const css = html.match(/\.plmap\.mz>svg[^{]*\{visibility:hidden\}/);
  assert.ok(css, 'planlayıcı mz kuralı');
  for (const k of ['g[transform]', 'text', '.plsel', '.gzm']) assert.ok(css[0].includes(k), 'gizlenir: ' + k);
  const a = html.indexOf('var PT=null,PG=null;'), b = html.indexOf('function plHalt(', a);
  assert.ok(a > 0 && b > a);
  const cls = () => { const s = new Set(); return { s, add: (...c) => c.forEach(x => s.add(x)), remove: (...c) => c.forEach(x => s.delete(x)), contains: c => s.has(c), toggle: (c, v) => (v ? s.add(c) : s.delete(c)) }; };
  const svg = { style: { transform: '' }, getBoundingClientRect: () => ({ left: 0, top: 0, width: 932, height: 430 }) }, box = { classList: cls() };
  let draws = 0, mzAtDraw = null;
  const ctx = { PL: {}, PV: { x: 0, y: 0, w: 932, h: 430 }, scrollX: 0, scrollY: 0, Math, $: q => (q === '#plSvg' ? svg : q === '.plmap' ? box : null),
    plMap: () => { draws++; mzAtDraw = svg.style.transform; } };
  vm.createContext(ctx);
  vm.runInContext(html.slice(a, b) + '\n;this.plPanT=plPanT;this.plZoomT=plZoomT;this.plMvEnd=plMvEnd;', ctx);
  ctx.plPanT(30, 10);
  assert.ok(box.classList.contains('mv') && !box.classList.contains('mz'), 'yalnız kaydırmada gizleme yok');
  ctx.plZoomT(1.1, 400, 200);
  assert.ok(!box.classList.contains('mz'), '%10 ölçekte gizleme yok');
  ctx.plZoomT(1.2, 400, 200);
  assert.ok(box.classList.contains('mz'), '%15 aşılınca gizlenir');
  assert.strictEqual(draws, 0, 'hareket sırasında çizim yok');
  ctx.plMvEnd();
  assert.strictEqual(draws, 1, 'bırakınca tek çizim');
  assert.ok(!box.classList.contains('mz') && !box.classList.contains('mv'), 'sınıflar kalktı');
  assert.strictEqual(svg.style.transform, '', 'dönüşüm temizlendi');
  assert.ok(Math.abs(ctx.PV.w - 932 / 1.32) < 0.5, 'görünüm katıldı: ' + ctx.PV.w);
});
