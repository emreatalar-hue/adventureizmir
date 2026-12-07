// Ekipman fırsatları: anlaşmalı olmayan, herkese açık mağaza sayfalarından en az %10 indirimli ürünleri toplar.
// Her mağazanın kendi liste sayfalarını (marka/kategori) sırayla gezer, ürün kartındaki eski ve yeni fiyatı okur.
// Sonuç DATA_DIR/firsat.json'a yazılır; /api/firsat yalnızca onaylı üyelere döner.
// Elle çalıştırma:  node updater/firsat.js   (DATA_DIR ortam değişkenine yazar)
'use strict';
const fsp = require('node:fs/promises');
const path = require('node:path');

const UA = 'Mozilla/5.0 (compatible; AdventureIzmirBot/1.0; +https://adventureizmir.com)';
const MIN_PCT = 10;

// kind: tsoft (T-Soft: Motomax, DRD), tici (Ticimax), nop (nopCommerce), idea (IdeaSoft: ARS Motor), auto (altyapıyı kendisi bulur)
const SHOPS = [
  { k: 'mototas', ad: 'Mototaş', base: 'https://www.mototas.com.tr', kind: 'tici' },
  { k: 'motomax', ad: 'Motomax', base: 'https://www.motomax.com.tr', kind: 'tsoft' },
  { k: 'motoruma', ad: 'Motoruma', base: 'https://www.motoruma.com', kind: 'nop' },
  { k: 'drd', ad: 'DRD Motorbikes', base: 'https://drdmotorbikes.com', kind: 'tsoft' },
  { k: 'arsmotor', ad: 'ARS Motor', base: 'https://www.arsmotor.com', kind: 'idea' },
];

// ---------- yardımcılar ----------
function num(s) {
  s = String(s || '').replace(/[^\d.,]/g, '');
  if (!s) return NaN;
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/[.,](?=\d{3}(\D|$))/g, '').replace(',', '.');
  return +s;
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function dec(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(c) && c >= 0 && c <= 0x10FFFF ? String.fromCodePoint(c) : m; }
    return Object.hasOwn(ENT, e.toLowerCase()) ? ENT[e.toLowerCase()] : m;
  }).replace(/\s+/g, ' ').trim();
}
const IMG = /(?:data-src|src)="(https?:[^"]+?\.(?:jpe?g|png|webp)(?:\?[^"]*)?)"/i;

// ---------- ürün kartı ayrıştırıcıları (her biri: html → [{id,u,n,now,was,img}]) ----------
const P = {
  // T-Soft, klasik tema (Motomax)
  tsoft1(html) {
    const out = [];
    for (const c of html.split(/data-product-id="/).slice(1)) {
      const id = (c.match(/^(\d+)/) || [])[1];
      const t = c.match(/href="([^"]+)"[^>]*class="product-title"[^>]*>\s*([^<]+?)\s*</) || c.match(/class="product-title"[^>]*href="([^"]+)"[^>]*>\s*([^<]+?)\s*</);
      if (!id || !t) continue;
      out.push({ id, u: t[1], n: t[2], was: num((c.match(/product-price-not-discounted"[^>]*>\s*([\d.,]+)/) || [])[1]), now: num((c.match(/class="product-price"[^>]*>\s*([\d.,]+)/) || [])[1]), img: (c.match(IMG) || [])[1] });
    }
    return out;
  },
  // T-Soft, yeni tema (DRD)
  tsoft2(html) {
    const out = [];
    for (const c of html.split(/data-toggle="product" data-id="/).slice(1)) {
      const id = (c.match(/^(\d+)/) || [])[1];
      const u = (c.match(/href="([^"]+)"[^>]*data-toggle="product-url"/) || [])[1];
      const n = (c.match(/data-toggle="product-title">\s*([^<]+?)\s*</) || [])[1];
      if (!id || !u || !n) continue;
      out.push({ id, u, n, was: num((c.match(/price-not-discounted-vat">\s*([\d.,]+)/) || [])[1]), now: num((c.match(/price-sell-vat">\s*([\d.,]+)/) || [])[1]), img: (c.match(IMG) || [])[1] });
    }
    return out;
  },
  // Ticimax (Mototaş)
  tici(html) {
    const out = [];
    for (const c of html.split('<div class="ItemOrj col').slice(1)) {
      const id = (c.match(/data-id="(\d+)"/) || [])[1];
      const m = c.match(/class="productName[^"]*"[^>]*>\s*<a[^>]*href=['"]([^'"]+)['"][^>]*>\s*([^<]+?)\s*<\/a>/);
      if (!id || !m) continue;
      out.push({ id, u: m[1], n: m[2], now: num((c.match(/discountPriceSpan"[^>]*>\s*([\d.,]+)/) || [])[1]), was: num((c.match(/regularPriceSpan"[^>]*>\s*([\d.,]+)/) || [])[1]), img: (c.match(IMG) || [])[1] });
    }
    return out;
  },
  // nopCommerce (Motoruma)
  nop(html) {
    const out = [];
    for (const c of html.split('data-productid="').slice(1)) {
      const id = (c.match(/^(\d+)/) || [])[1];
      const m = c.match(/class="product-name"[^>]*>\s*<a href="([^"]+)"[^>]*>\s*([^<]+?)\s*<\/a>/);
      if (!id || !m) continue;
      out.push({ id, u: m[1], n: m[2], now: num((c.match(/class="(?:new-price|price actual-price)"[^>]*>\s*([\d.,]+)/) || [])[1]), was: num((c.match(/class="(?:old-price|price old-price)"[^>]*>\s*([\d.,]+)/) || [])[1]), img: (c.match(IMG) || [])[1] });
    }
    return out;
  },
};
// IdeaSoft (ARS Motor)
P.idea = html => {
  const out = [];
  for (const c of html.split(/<div class="showcase(?:\s[^"]*)?">/).slice(1)) {
    const id = (c.match(/data-product-id="(\d+)"/) || [])[1];
    const m = c.match(/class="showcase-title"[^>]*>\s*<a href="([^"]+)"[^>]*>\s*([^<]+?)\s*<\/a>/);
    if (!id || !m) continue;
    const im = (c.match(/<img[^>]*\ssrc="((?:https?:)?\/\/[^"]+?\.(?:jpe?g|png|webp)(?:\?[^"]*)?)"/i) || [])[1];
    out.push({ id, u: m[1], n: m[2], was: num((c.match(/class="showcase-price-old"[^>]*>\s*([\d.,]+)/) || [])[1]), now: num((c.match(/class="showcase-price-new"[^>]*>\s*([\d.,]+)/) || [])[1]), img: im && im.startsWith('//') ? 'https:' + im : im });
  }
  return out;
};
P.tsoft = html => { const a = P.tsoft1(html); return a.length ? a : P.tsoft2(html); };

// ---------- ağ ----------
const MAX_BYTES = 6e6;
const hostOf = u => new URL(u).host.replace(/^www\./, '');
function makeGet(base, log, budget) {
  const H = hostOf(base);
  // Yalnızca mağazanın kendi alan adına, https ile gidilir; başka yere yönlendirme izlenmez
  return async function get(u, type = 'text') {
    let url; try { url = new URL(u, base); } catch (e) { return null; }
    if (url.protocol !== 'https:' || url.host.replace(/^www\./, '') !== H) return null;
    for (let t = 0; t < 3; t++) {
      const left = budget.until - Date.now();
      if (budget.req <= 0) throw new Error('istek sınırı');
      if (left <= 0) throw new Error('süre sınırı');
      budget.req--;
      try {
        const r = await fetch(url.href, { redirect: 'manual', headers: { 'User-Agent': UA, Accept: type === 'json' ? 'application/json' : 'text/html,application/xhtml+xml,application/xml' }, signal: AbortSignal.timeout(Math.min(45000, left)) });
        if (r.status >= 300 && r.status < 400) {          // aynı alan adına yönlendirmeyse bir kez izle
          const loc = r.headers.get('location'); let to = null; try { to = loc && new URL(loc, url); } catch (e) { /* bozuk */ }
          if (!to || to.protocol !== 'https:' || to.host.replace(/^www\./, '') !== H || to.href === url.href) return null;
          url = to; continue;
        }
        if (r.status === 404) return null;
        if (r.status === 429 || r.status >= 500) { await sleep(3000 * (t + 1)); continue; }
        if (!r.ok) return null;
        if (+r.headers.get('content-length') > MAX_BYTES) return null;
        const txt = await r.text(); if (txt.length > MAX_BYTES) return null;
        return type === 'json' ? JSON.parse(txt) : txt;
      } catch (e) { if (t === 2 || Date.now() >= budget.until) throw e; await sleep(2000 * (t + 1)); }
    }
    return null;
  };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function pool(items, k, fn) { const q = [...items]; await Promise.all(Array.from({ length: k }, async () => { while (q.length) await fn(q.shift()); })); }
const sameHost = base => u => { try { const x = new URL(u); return x.protocol === 'https:' && x.host.replace(/^www\./, '') === hostOf(base) && /^\/[^/]/.test(x.pathname); } catch (e) { return false; } };
const locs = xml => [...String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map(m => m[1]);
function homeLinks(html, base) {
  const host = new URL(base).host.replace(/^www\./, '');
  const out = new Set();
  for (const m of String(html).matchAll(/href=["']([^"'#?]+)["']/g)) {
    let h = m[1];
    try { const u = new URL(h, base); if (u.host.replace(/^www\./, '') !== host) continue; h = u.pathname; } catch (e) { continue; }
    if (!/^\/[A-Za-z0-9-]+$/.test(h)) continue;                       // tek seviye sayfa
    if (/-\d{4,}$/.test(h)) continue;                                  // ürün sayfası
    if (/yardim|para-puan|siparis|hesab|uye|sepet|iletisim|hakkimizda|kvkk|sozlesme|gizlilik|blog|haber|magaza|contact|login|register|cart|wishlist|search|sitemap|news|kampanya-kosul|sss/i.test(h)) continue;
    out.add(h);
  }
  return [...out];
}

// Liste sayfalarını sayfa sayfa gezer. pageUrl(path,p) → adres; parse(html) → ürünler
async function crawlLists(paths, pageUrl, parse, get, all, { k = 3, maxPages = 60 } = {}) {
  await pool(paths, k, async pth => {
    let prev = '';
    for (let p = 1; p <= maxPages; p++) {
      let h; try { h = await get(pageUrl(pth, p)); } catch (e) { if (/sınır/.test(e.message)) return; break; }
      if (!h) break;
      const a = parse(h); const sig = a.map(x => x.id).join();
      if (!a.length || sig === prev) break;
      prev = sig;
      for (const x of a) if (!all.has(x.id)) all.set(x.id, x);
      await sleep(150);
    }
  });
}

// ---------- mağaza başına toplama ----------
async function collect(shop, get, log) {
  const all = new Map();
  let kind = shop.kind;
  const home = await get('/');
  if (!home) throw new Error('ana sayfa açılmadı');
  if (kind === 'auto') {
    if (/tsoftapps|tsoftstatic|T-Soft/i.test(home)) kind = 'tsoft';
    else if (/ticimax/i.test(home)) kind = 'tici';
    else if (/ideasoft|\/idea\/[a-z]{2}\/\d+\/myassets/i.test(home)) kind = 'idea';
    else if (/nopCommerce/i.test(home)) kind = 'nop';
    else if (/cdn\.shopify|Shopify\.shop/i.test(home)) kind = 'shopify';
    else if (/wp-content|woocommerce/i.test(home)) kind = 'woo';
    else throw new Error('altyapı tanınmadı');
  }
  if (kind === 'tsoft') {
    let L = [];
    try { L = locs(await get('/xml/sitemap/brand.xml')).filter(sameHost(shop.base)).map(u => new URL(u).pathname); } catch (e) { /* yok */ }
    if (L.length < 3) try { L = locs(await get('/xml/sitemap/category.xml')).filter(sameHost(shop.base)).map(u => new URL(u).pathname); } catch (e) { /* yok */ }
    if (!L.length) L = homeLinks(home, shop.base);
    await crawlLists(L, (pth, p) => `${pth}?pg=${p}`, P.tsoft, get, all);
  } else if (kind === 'tici') {
    await crawlLists(homeLinks(home, shop.base), (pth, p) => p > 1 ? `${pth}?sayfa=${p}` : pth, P.tici, get, all, { k: 2 });
  } else if (kind === 'nop') {
    await crawlLists(homeLinks(home, shop.base), (pth, p) => `${pth}?pagenumber=${p}`, P.nop, get, all);
  } else if (kind === 'idea') {
    // Marka sayfaları tüm ürünleri kapsar; sitemap dizininden bulunur
    let L = [];
    try {
      const idx = locs(await get('/sitemap.xml')).filter(sameHost(shop.base)).filter(u => /sitemap_brand/.test(u));
      for (const u of idx.slice(0, 5)) { const x = new URL(u); L.push(...locs(await get(x.pathname + x.search)).filter(sameHost(shop.base)).map(v => new URL(v).pathname)); }
    } catch (e) { /* yok */ }
    // önce indirim kategorisi: süre/istek sınırı dolsa bile indirimliler okunmuş olur
    await crawlLists([...new Set(['/kategori/indirimli-urunler', ...L])], (pth, p) => p > 1 ? `${pth}?tp=${p}` : pth, P.idea, get, all);
  } else if (kind === 'shopify') {
    for (let p = 1; p <= 40; p++) {
      const j = await get(`/products.json?limit=250&page=${p}`, 'json'); if (!j || !Array.isArray(j.products) || !j.products.length) break;
      for (const x of j.products) { const v = (x.variants || []).reduce((b, v) => { const w = num(v.compare_at_price), n = num(v.price); return w > n && (!b || (w - n) / w > (b.was - b.now) / b.was) ? { was: w, now: n } : b; }, null) || { now: num((x.variants || [])[0] && x.variants[0].price), was: NaN }; all.set(String(x.id), { id: String(x.id), u: '/products/' + x.handle, n: x.title, ...v, img: x.images && x.images[0] && x.images[0].src }); }
    }
  } else if (kind === 'woo') {
    for (let p = 1; p <= 40; p++) {
      const j = await get(`/wp-json/wc/store/v1/products?on_sale=true&per_page=100&page=${p}`, 'json'); if (!Array.isArray(j) || !j.length) break;
      for (const x of j) { const pr = x.prices || {}, d = 10 ** (pr.currency_minor_unit || 0); all.set(String(x.id), { id: String(x.id), u: x.permalink, n: x.name, now: +pr.sale_price / d, was: +pr.regular_price / d, img: x.images && x.images[0] && x.images[0].src }); }
    }
  }
  return { kind, list: [...all.values()] };
}

// Hata iletisini üyeye anlaşılır biçimde yaz
function why(e) {
  const c = String((e && e.cause && (e.cause.code || e.cause.message)) || (e && e.code) || '');
  const m = String((e && e.message) || e || '');
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/i.test(c + m)) return 'sitenin güvenlik sertifikası geçersiz';
  if (/ENOTFOUND|EAI_AGAIN/i.test(c)) return 'alan adı bulunamadı';
  if (/ECONNREFUSED|ECONNRESET|UND_ERR_SOCKET/i.test(c)) return 'site bağlantıyı kabul etmedi';
  if (/timeout|aborted/i.test(c + m)) return 'site zamanında yanıt vermedi';
  return m.slice(0, 120) || 'bilinmeyen hata';
}

// Ürün adından kaba kategori
const KAT = [['İnterkom', /interkom|intercom|cardo|\bsena\b|packtalk|freecom/i], ['Kask', /kask|helmet|vizör|visor|pinlock/i], ['Mont', /\bmont(?!aj)|ceket|jacket|yelek/i], ['Pantolon', /pantolon|pants|tulum|jean/i], ['Eldiven', /eldiven|glove/i], ['Bot', /\bbot\b|botu|çizme|ayakkabı|boot|shoe|sneaker/i], ['Koruma', /koruma|protekt|airbag|dizlik|sırtlık|göğüs/i], ['Yağmurluk', /yağmur|rain/i], ['Termal', /termal|içlik|balaklava|boyunluk|thermal/i], ['Çanta', /çanta|bag|valiz|topcase|heybe/i]];
const katOf = n => (KAT.find(([, r]) => r.test(n)) || ['Diğer'])[0];

async function run({ dataDir, log = () => {}, shops = SHOPS, perShopMin = 10 } = {}) {
  const t0 = Date.now();
  let prev = null; try { prev = JSON.parse(await fsp.readFile(path.join(dataDir, 'firsat.json'), 'utf8')); } catch (e) { /* ilk çalıştırma */ }
  const S = [], items = [];
  for (const [si, shop] of shops.entries()) {
    const budget = { req: 2500, until: Date.now() + perShopMin * 60e3 };
    const get = makeGet(shop.base, log, budget);
    const st = { k: shop.k, ad: shop.ad, url: shop.base, ok: false, n: 0, d: 0 };
    try {
      const { kind, list } = await collect(shop, get, log);
      st.kind = kind; st.n = list.length;
      const seen = new Set();
      for (const x of list) {
        const now = +x.now, was = +x.was;
        if (!(now > 0 && was > now && was < now * 20)) continue;
        const pct = Math.round((was - now) / was * 100);
        if (pct < MIN_PCT) continue;
        let u; try { const uu = new URL(dec(x.u), shop.base); if (uu.protocol !== 'https:' || uu.host.replace(/^www\./, '') !== hostOf(shop.base)) continue; u = uu.href; } catch (e) { continue; }
        if (seen.has(u)) continue; seen.add(u);
        const n = dec(x.n).slice(0, 140);
        let img = null; try { if (x.img) { const iu = new URL(dec(x.img), shop.base); if (iu.protocol === 'https:') img = iu.href; } } catch (e) { /* yok */ }
        items.push([si, n, u, Math.round(now), Math.round(was), pct, katOf(n), img]);
        st.d++;
      }
      st.ok = list.length > 0;
      if (!st.ok) st.err = 'ürün bulunamadı';
    } catch (e) { st.err = why(e); }
    // Mağaza bu sefer okunamadıysa önceki günün kayıtları korunur (tarihiyle)
    if (!st.ok && prev && Array.isArray(prev.shops)) {
      const pi = prev.shops.findIndex(s => s.k === shop.k);
      if (pi >= 0 && (prev.shops[pi].ok || prev.shops[pi].eski) && Array.isArray(prev.items)) {
        const old = prev.items.filter(it => it[0] === pi).map(it => [si, ...it.slice(1)]);
        items.push(...old); st.d = old.length; st.eski = prev.shops[pi].t || prev.t;
      }
    }
    st.t = st.ok ? new Date().toISOString() : st.eski || null;
    log(`[fırsat] ${shop.ad}: ${st.ok ? `${st.n} ürün, ${st.d} indirimli` : 'okunamadı: ' + st.err}`);
    S.push(st);
  }
  items.sort((a, b) => b[5] - a[5] || a[3] - b[3]);
  const out = { v: 1, t: new Date().toISOString(), min: MIN_PCT, shops: S, items };
  await fsp.mkdir(dataDir, { recursive: true });
  const f = path.join(dataDir, 'firsat.json'), tmp = f + '.tmp-' + process.pid;
  await fsp.writeFile(tmp, JSON.stringify(out)); await fsp.rename(tmp, f);
  return { shops: S.map(s => `${s.k}:${s.ok ? s.d : 'x'}`).join(' '), sn: Math.round((Date.now() - t0) / 1000) };
}

module.exports = { run, P, num, dec, homeLinks, katOf, SHOPS, MIN_PCT };

if (require.main === module) {
  const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'var'));
  run({ dataDir, log: (...a) => console.log(...a) }).then(s => console.log('bitti', s)).catch(e => { console.error(e); process.exit(1); });
}
