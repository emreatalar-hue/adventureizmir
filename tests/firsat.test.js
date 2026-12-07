'use strict';
// Ekipman fırsatları: mağaza kartı ayrıştırıcıları, fiyat okuma ve süzme
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const F = require('../updater/firsat');

test('Türkçe fiyat yazımları sayıya çevrilir', () => {
  assert.strictEqual(F.num('35.440'), 35440);
  assert.strictEqual(F.num('25.350,00 TL'), 25350);
  assert.strictEqual(F.num('1.234.567,89'), 1234567.89);
  assert.strictEqual(F.num('3970'), 3970);
  assert.strictEqual(F.num('1,5'), 1.5);
  assert.ok(Number.isNaN(F.num('')));
});

test('HTML karakterleri çözülür', () => {
  assert.strictEqual(F.dec('Kask&#x131; Gri K&#x131;rm&#x131;z&#x131; &amp; Siyah'), 'Kaskı Gri Kırmızı & Siyah');
});

test('T-Soft klasik kart (Motomax)', () => {
  const h = `<div class="product-item" data-product-id="17134"><img data-src="https://witcdn.ornek.com/a-K.jpg"><a id="product-title-1" href="/just1-kask" class="product-title">Just1 J-STR Kask</a>
  <span class="product-price-not-discounted">6.230</span> TL <span class="product-price">3.970</span> TL</div>
  <div class="product-item" data-product-id="17135"><a href="/indirimsiz" class="product-title">İndirimsiz Ürün</a><span class="product-price-not-discounted">1.000</span><span class="product-price">1.000</span></div>`;
  const a = F.P.tsoft(h);
  assert.strictEqual(a.length, 2);
  assert.deepStrictEqual(a[0], { id: '17134', u: '/just1-kask', n: 'Just1 J-STR Kask', was: 6230, now: 3970, img: 'https://witcdn.ornek.com/a-K.jpg' });
});

test('T-Soft yeni tema kart (DRD)', () => {
  const h = `<div data-toggle="product" data-id="6129"><a href="/spidi-roar" class="w-full" data-toggle="product-url" title="x"><img data-src="https://drd.ornek.com/s.jpg"></a>
  <span data-toggle="product-title">SPIDI Roar Deri Ceket</span><span data-toggle="price-not-discounted-vat">48.499</span> TL <span data-toggle="price-sell-vat">29.997</span> TL</div>`;
  const a = F.P.tsoft(h);
  assert.deepStrictEqual(a[0], { id: '6129', u: '/spidi-roar', n: 'SPIDI Roar Deri Ceket', was: 48499, now: 29997, img: 'https://drd.ornek.com/s.jpg' });
});

test('Ticimax kart (Mototaş)', () => {
  const h = `<div class="ItemOrj col-lg-4"><a class="detailLink" data-id="27083" href='/dainese-carve'><img data-src="https://static.ticimax.cloud/x.jpeg"></a>
  <div class="productName detailUrl" data-id="27083"><a title="t" href='/dainese-carve'>Dainese Carve Master 3   </a></div>
  <div class="discountPrice"><span class="discountPriceSpan">
      31.342 TL </span></div><div class="regularPrice"><span class="regularPriceSpan"> 45.190 TL </span></div></div>
  <div class="ItemOrjHrz col-lg-12"> {{> productItemV2 }} </div>`;
  const a = F.P.tici(h);
  assert.strictEqual(a.length, 1);
  assert.deepStrictEqual(a[0], { id: '27083', u: '/dainese-carve', n: 'Dainese Carve Master 3', now: 31342, was: 45190, img: 'https://static.ticimax.cloud/x.jpeg' });
});

test('nopCommerce kart (Motoruma)', () => {
  const h = `<div class="product-wrap" data-productid="29301"><img alt="r" src="https://www.motoruma.com/images/thumbs/a_450.webp"/>
  <h4 class="product-name">
     <a href="/rst-adventure-x">RST Adventure-X Montu Siyah</a>
  </h4><div class="product-price"><del class="old-price">25.350,00 TL</del><ins class="new-price">20.280,00 TL</ins></div></div>
  <div class="product-wrap" data-productid="29611"><h4 class="product-name"><a href="/furygan">Furygan K&#x131;rm&#x131;z&#x131;</a></h4><ins class="new-price">17.752,00 TL</ins></div>`;
  const a = F.P.nop(h);
  assert.strictEqual(a.length, 2);
  assert.deepStrictEqual(a[0], { id: '29301', u: '/rst-adventure-x', n: 'RST Adventure-X Montu Siyah', now: 20280, was: 25350, img: 'https://www.motoruma.com/images/thumbs/a_450.webp' });
  assert.ok(Number.isNaN(a[1].was));
});

test('kategori tahmini', () => {
  assert.strictEqual(F.katOf('Cardo Packtalk Edge Kask İnterkomu'), 'İnterkom');
  assert.strictEqual(F.katOf('HJC i71 Kapalı Kask'), 'Kask');
  assert.strictEqual(F.katOf('Givi montaj kiti'), 'Diğer');
  assert.strictEqual(F.katOf('TCX Gore-Tex Bot'), 'Bot');
});

test('mağaza sayfaları: yalnızca %10 ve üstü, eski liste korunur', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advf-'));
  const pages = {
    'https://a.test/': '<a href="/kask">Kask</a><a href="/sepet">Sepet</a><a href="/urun-12345">ürün</a><meta name="generator" content="nopCommerce">',
    'https://a.test/kask?pagenumber=1': '<div data-productid="1"><h4 class="product-name"><a href="/k1">Kask A</a></h4><del class="old-price">1.000,00</del><ins class="new-price">850,00</ins></div>'
      + '<div data-productid="2"><h4 class="product-name"><a href="/k2">Kask B</a></h4><del class="old-price">1.000,00</del><ins class="new-price">950,00</ins></div>'
      + '<div data-productid="3"><h4 class="product-name"><a href="/k3">Kask C</a></h4><ins class="new-price">500,00</ins></div>',
  };
  const real = global.fetch; const asked = [];
  global.fetch = async (u) => { asked.push(String(u)); const t = pages[String(u)]; return { ok: t !== undefined, status: t === undefined ? 404 : 200, headers: { get: () => null }, text: async () => t, json: async () => JSON.parse(t) }; };
  try {
    const shops = [{ k: 'a', ad: 'A Mağaza', base: 'https://a.test', kind: 'nop' }, { k: 'b', ad: 'B', base: 'https://b.test', kind: 'auto' }];
    await F.run({ dataDir: dir, shops });
    let j = JSON.parse(fs.readFileSync(path.join(dir, 'firsat.json'), 'utf8'));
    assert.strictEqual(j.items.length, 1, '%5 indirim ve indirimsiz ürün listeye girmez');
    assert.deepStrictEqual(j.items[0].slice(0, 7), [0, 'Kask A', 'https://a.test/k1', 850, 1000, 15, 'Kask']);
    assert.strictEqual(j.shops[0].ok, true); assert.strictEqual(j.shops[1].ok, false);
    assert.ok(!asked.some(u => /sepet|urun-12345/.test(u)), 'sepet ve ürün sayfaları gezilmez');
    // başka alan adına giden adres istenmez (SSRF koruması)
    const n = asked.length;
    pages['https://a.test/'] += '<a href="https://evil.test/kask">x</a>';

    // ertesi gün A okunamazsa önceki kayıtları tarihiyle kalır
    delete pages['https://a.test/'];
    await F.run({ dataDir: dir, shops });
    j = JSON.parse(fs.readFileSync(path.join(dir, 'firsat.json'), 'utf8'));
    assert.strictEqual(j.shops[0].ok, false); assert.ok(j.shops[0].eski); assert.strictEqual(j.items.length, 1);
  } finally { global.fetch = real; }
});

test('tarayıcı yalnızca mağazanın kendi alan adına gider', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advg-'));
  const real = global.fetch; const asked = [];
  global.fetch = async (u) => { asked.push(String(u));
    const t = String(u) === 'https://c.test/' ? '<meta content="T-Soft"><a href="/x">x</a>' : String(u) === 'https://c.test/xml/sitemap/brand.xml' ? '<loc>https://c.test//evil.test/a</loc><loc>https://evil.test/b</loc><loc>https://c.test/marka</loc>' : '';
    return { ok: true, status: 200, headers: { get: () => null }, text: async () => t };
  };
  try {
    await F.run({ dataDir: dir, shops: [{ k: 'c', ad: 'C', base: 'https://c.test', kind: 'tsoft' }] });
    assert.ok(asked.length > 0);
    assert.ok(asked.every(u => new URL(u).host === 'c.test'), asked.join(' '));
  } finally { global.fetch = real; }
});

test('IdeaSoft kart (ARS Motor)', () => {
  const h = `<div class="showcase-container" id="sc"><div class="showcase ars-product-card"><img loading="lazy" src="//www.arsmotor.com/idea/a.jpg?revision=1">
  <a data-product-id="80639"></a><div class="showcase-title"> <a href="/urun/hjc-y10" title="t">HJC Y10 KASK</a> </div>
  <span class="showcase-price-old">7.930,00 ₺</span><div class="showcase-price-new">6.344,00 ₺</div></div>`;
  assert.deepStrictEqual(F.P.idea(h), [{ id: '80639', u: '/urun/hjc-y10', n: 'HJC Y10 KASK', was: 7930, now: 6344, img: 'https://www.arsmotor.com/idea/a.jpg?revision=1' }]);
});
