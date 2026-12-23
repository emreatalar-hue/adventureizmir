'use strict';
// Güvenlik sekmesindeki hastane listesi (emHTML → hospPick), haritadaki "H" işaretleri (hospOK) ve
// "Hastaneler · CSV" aynı sınıflandırmayı (hospKind/hospIn) kullanır. Eski listede (1bac9d4) görünen gerçek
// genel hastaneler yeni listeden düşmez.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const s = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const line = p => { const i = s.indexOf(p); assert.ok(i >= 0, p); return s.slice(i, s.indexOf('\n', i)); };
const grab = n => { const i = s.indexOf('function ' + n + '('); assert.ok(i >= 0, n); let d = 0; const j = s.indexOf('{', i); for (let k = j; k < s.length; k++) { if (s[k] === '{') d++; else if (s[k] === '}') { d--; if (!d) return s.slice(i, k + 1); } } };
const D = (() => { const i = s.indexOf('<script>window.D='), j = s.indexOf('</script>', i); const c = { window: {} }; vm.createContext(c); vm.runInContext(s.slice(i + 8, j), c); return c.window.D; })();
D.hosp = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/data/osm.json'), 'utf8')).hosp;
const F = new Function('D', [line('const kmD='), 'const GSC=new WeakMap();' + grab('geoSample'), grab('along'), line('const hospNm='), line('const hospAs='), line('const HL='), line('const HOSPV='), line('const HOSPP='),line('const HOSPU='),line('const HOSPG='),line('const HOSPAD='), line('const hospLo='), grab('hospUz'), line('const HOSPK='), line('const hospIn='), line('const hospRank='),line('const HOSPE='), line('const HOSPEX='), 'return {kmD,along,hospNm,hospAs,HOSPAD,hospKind,hospUz,hospIn,hospPick}'].join('\n'))(D);
const { along, hospNm, hospAs, HOSPAD, hospKind, hospUz, hospIn, hospPick } = F;
const K = n => F.hospKind([0, 0, n, '', '']);

// 1bac9d4'teki liste: uzmanlık süzgeci (Göztepe/Gözde/Saruhanlı'yı da yanlışlıkla eliyordu), dilim başına km'si en küçük kayıt.
const OLDRE = /çocuk|diş|ağız|göz|fizik|ruh|kadın doğum|psikiyatri|onkoloji|estetik|kardiyoloji|hayvan|veteriner/i;
function oldPick(geo) {
  const H = along(geo, D.hosp.filter(h => !OLDRE.test(h[2])), 20).sort((a, b) => (b.x[3] === 'yes') - (a.x[3] === 'yes') || a.off - b.off).filter(h => h.off <= 12);
  const out = [], seen = new Set(); H.sort((a, b) => a.km - b.km).forEach(x => { const b = Math.floor(x.km / 60); if (out.length < 8 && !seen.has(b)) { seen.add(b); out.push(x); } }); return out;
}
const nm = x => hospNm(x.x[2]).toLocaleLowerCase('tr'), bk = x => Math.floor(x.km / 60);

test('hospKind: türler', () => {
  for (const n of ['Göztepe Prof. Dr. Süleyman Yalçın Şehir Hastanesi', 'Medical Park Göztepe', 'Aksu Özel Göztepe Hastanesi', 'Özel Gözde İzmir Hastanesi', 'Gözde Hastanesi Kuşadası', 'Söke Fehime Faik Kocagöz Devlet Hastanesi', 'Saruhanlı Devlet Hastanesi', 'Ruhi Tingiz Devlet Hastanesi', 'Refik Saime Koyuncu Kadınhanı Devlet Hastanesi', 'Medicana İnternational İzmir Hastanesi', 'Acıbadem Eskişehir Hastanesi', 'İzmir Bayraklı Entegre Sağlık Kampüsü', 'Eskişehir Osmangazi Üniversitesi Tıp Fakültesi Hastanesi', 'Acil Girişi', 'Organ Nakli ve Diyaliz Hastanesi', 'Aile Hastanesi'])
    assert.strictEqual(K(n), 'genel', n);
  for (const n of ['Ege Üniversitesi Çocuk Hastanesi', 'Behçet Uz Çocuk Hastanesi', 'Karşıyaka Göz Hastanesi', 'Dünyagöz Hastanesi', 'Dünya Göz', 'Veni Vidi Göz', 'Kuzey Göz Hastalıkları Merkezi', 'Bornova Ağız ve Diş Sağlığı Merkezi (Çınarlı)', 'Diş Hekimi Anıl Aslan', 'Fizik Tedavi ve Rehabilitasyon Hastanesi', 'Manisa Ruh Sağlığı ve Hastalıkları Hastanesi', 'Psikiyatri Kliniği', 'Çınarlı Kadın Doğum Hastanesi', 'Zübeyde Hanım Doğumevi', 'Onkoloji Hastanesi', 'Özel ECM Köroğlu Plastik Estetik ve Rekonstrüktif Cerrahi Me', 'İstanbul Üniversitesi Kardiyoloji enistitusu', 'SÜLEYMANİYE KADIN DOĞUM VE ÇOCUK HASTANESİ'])
    assert.strictEqual(K(n), 'uzman', n);
  for (const n of ['Yazır Aile Sağlığı Merkezi', 'Fatih ASM', 'Erdoğan Şahinoğlu A. S. M', 'Maltepe 4 Nolu Aile Hekimliği', 'Edremit Narlı Sağlık Evi', 'Bozburun sağlık ocağı', 'Yukarı Yenice Sağlıkocağı', 'Orçun Eczanesi', 'Özel Derman Diyaliz Merkezi', 'Atatürk Devlet Hastanesi Hemodiyaliz Ünitesi', 'Akhisar Mustafa Kirazoğlu Devlet Hastahanesi Eski Bina', 'Atatürk Devlet Hastanesi Ek Hizmet Binası'])
    assert.strictEqual(K(n), 'degil', n);
  for (const n of ['SAGLIK OCAGI', 'Özel Oksijen Sağlık Kabini', 'Enez Çok Programlı Anadolu Lisesi', 'Fatsa İlçe Sağlık Müdürlüğü', 'Özel İzmir Ege Laboratuarı', 'Trakyum Optik', 'İstanbullu OSGB', 'Bergama Toplum Sağlığı Merkezi', 'Kadıköy Verem Savaş Dispanseri', '112 Acil Anadolu Komuta Kontrol Merkezi', 'Uzman Klinik Psikolog Zümrüt Çetin', 'Vize 3 No\'lu Acil Sağlık Hizmetleri İstasyonu', 'Alpha Hair Central', 'Tuzla Termal Tesisleri'])
    assert.strictEqual(K(n), 'degil', n);
  for (const n of ['Dunya Goz Hastanesi', 'Dunyagoz Hastanesi', 'Goznuru Goz Hastanesi', 'Dent Halikarnas', 'NGY Med Dental Clinic', 'Eye Surgery Antalya', 'AMATEM', 'Bağcılar Meydan TRSM', 'İstanbul Tüpbebek', 'Kadin Dogum ve Cocuk Hastanesi', 'Agiz ve Dis Sagligi Merkezi', 'Ruh Sagligi Hastanesi'])
    assert.strictEqual(K(n), 'uzman', n);
  for (const n of ['Saydam Tıp Merkezi ve Cerrahi Birimi', 'Manisa Şehir Hastanesi', 'Medicana', 'Acıbadem', 'Delice Devlet Hastanesi ve 112 Acil Yardım Merkezi'])
    assert.strictEqual(K(n), 'genel', n);
  assert.strictEqual(K('Bilinmeyen Yer'), 'belirsiz');
  const KA = (n, a) => hospKind([0, 0, n, a, '']);
  for (const [n, a] of [['İskenderun Devlet Hastanesi İnşaat Alanı', ''], ['Keşan Devlet Hastanesi Baştabipliği', ''], ['Foça Devlet Hastanesi Yenifoça Semt Polikliniği', 'no'], ['Tepecik Eğitim ve Araştırma Hastanesi Bornova Ek Binası', 'no'], ['İzmir Atatürk Eğitim ve Araştırma Hastanesi Hatay Hizmet Bin', 'yes'], ['Akçakoca Eski Devlet Hastanesi', 'yes'], ['75. Yıl Milas Eski Devlet Hastanesi', 'yes'], ['Başkent Üniversitesi Hastanesi Psiko-Sosyal Rehabilitasyon M', ''], ['Diş Hekimliği Fakültesi', '']])
    assert.strictEqual(KA(n, a), 'degil', n);
  for (const [n, a] of [['Ento KBB Tıp Merkezi', 'no'], ['Özel EntoKBB Cerrahi Tıp Merkezi', ''], ['Dr. Suat Seren Göğüs Hastalıkları Hastanesi', ''], ['Medicana Böbrek Nakil Merkezi', ''], ['İstanbul Meslek Hastalıkları Hastanesi', ''], ['Kalp ve Aritmi Hastanesi', ''], ['Yavuz Selim Kemik Hastalıkları ve Rehabilitasyon Hastanesi', ''], ['Lösev Losante Hastanesi', ''], ['Diş Hekimliği Fakültesi Hastanesi', '']])
    assert.strictEqual(KA(n, a), 'uzman', n);
  assert.strictEqual(hospUz([0, 0, 'Diş Hekimliği Fakültesi Hastanesi', '']), 'Ağız ve Diş Sağlığı');
  assert.strictEqual(hospUz([0, 0, 'Medicana Böbrek Nakil Merkezi', '']), 'Nakil Merkezi');
  assert.strictEqual(KA('Manisa Şehzadeler Semt Polikliniği', 'yes'), 'genel');
  assert.strictEqual(KA('Manisa Şehzadeler Semt Polikliniği', 'no'), 'degil');
  // acil servisli büyük göğüs kalp damar hastanesi uzman olarak listeye girer
  assert.ok(hospIn([0, 0, 'Mehmet Akif Ersoy Göğüs Kalp Ve Damar Cerrahisi Eğitim Ve Ar', 'yes', '']));
  for (const n of ['Petcode Hayvan Hastanesi', 'Resul Ülkümen Veteriner Kliniği']) assert.strictEqual(K(n), 'vet', n);
  assert.strictEqual(hospUz([0, 0, 'Ege Üniversitesi Çocuk Hastanesi']), 'Çocuk Hastanesi');
});

test('olumlu işareti olmayan her kayıt HOSPAD tablosunda karara bağlanmış', () => {
  const und = D.hosp.filter(h => hospKind(h) === 'belirsiz' && !HOSPAD[hospAs(hospNm(h[2]))]).map(h => h[2]);
  assert.deepStrictEqual(und, []);
  assert.ok(D.hosp.length >= 1928);
  D.hosp.filter(h => hospKind(h) === 'belirsiz').forEach(h => assert.ok(!hospIn(h), h[2]));
});

test('hospKind kayıt başına önbellekte', () => {
  assert.match(line('const HOSPK='), /new WeakMap\(\)/);
  const h = [0, 0, 'Ege Üniversitesi Hastanesi', 'yes', ''];
  assert.strictEqual(hospKind(h), 'genel'); h[2] = 'Orçun Eczanesi'; assert.strictEqual(hospKind(h), 'genel', 'aynı kayıt için önbellek');
});

test('poliklinik düştüğü dilim boş kalmaz (yk02 120–180 km)', () => {
  const r = D.routes.find(r => r.id === 'yk02');
  const N = hospPick(r.geo).filter(x => bk(x) === 2);
  assert.ok(N.length && N.every(x => hospKind(x.x) === 'genel' && x.off <= 20), JSON.stringify(N.map(x => x.x[2])));
  assert.ok(!N.some(x => /Güzelbahçe Poli/.test(x.x[2])));
});

// Planlayıcı İzmir→Antalya rotasının ilk ~75 km'si (tarayıcıda üretilen PL.res.geo'dan, 2026-12-23)
const PL_IZM_ANT = [[27.143,38.423],[27.156,38.423],[27.173,38.426],[27.19,38.425],[27.207,38.425],[27.222,38.431],[27.234,38.43],[27.238,38.417],[27.232,38.405],[27.23,38.392],[27.23,38.378],[27.231,38.365],[27.234,38.351],[27.235,38.338],[27.237,38.325],[27.23,38.312],[27.224,38.3],[27.226,38.286],[27.223,38.273],[27.222,38.26],[27.229,38.248],[27.238,38.236],[27.249,38.226],[27.262,38.218],[27.277,38.21],[27.291,38.202],[27.305,38.194],[27.311,38.182],[27.315,38.169],[27.321,38.156],[27.329,38.145],[27.338,38.133],[27.346,38.121],[27.353,38.109],[27.366,38.1],[27.381,38.093],[27.395,38.086],[27.406,38.076],[27.416,38.065],[27.426,38.054],[27.429,38.04],[27.435,38.029],[27.45,38.021],[27.465,38.016],[27.482,38.014],[27.494,38.005],[27.504,37.994],[27.502,37.98],[27.504,37.967],[27.518,37.96],[27.522,37.947],[27.525,37.934]];
test('planlayıcı İzmir→Antalya: ilk satır Atatürk EAH asıl kaydı (Hatay Hizmet Binası değil)', () => {
  const N = hospPick(PL_IZM_ANT);
  assert.strictEqual(hospNm(N[0].x[2]), 'İzmir Atatürk Eğitim ve Araştırma Hastanesi');
  assert.ok(!N.some(x => /Hizmet Bin/.test(x.x[2])));
});

test('Oksijen Sağlık Kabini listelerden çıktı', () => {
  for (const id of ['yk08', 'yk09', 'yk11', 'yk12', 'b37', 'b43', 'e14']) {
    const r = D.routes.find(r => r.id === id); assert.ok(r, id);
    assert.ok(!hospPick(r.geo).some(x => /oksijen/i.test(x.x[2])), id);
  }
});

test('hospIn: genel her zaman, uzman yalnız acil servisle; değil/vet hiç', () => {
  assert.ok(hospIn([0, 0, 'Saruhanlı Devlet Hastanesi', '', '']));
  assert.ok(hospIn([0, 0, 'Ege Üniversitesi Çocuk Hastanesi', 'yes', '']));
  assert.ok(!hospIn([0, 0, 'Karşıyaka Göz Hastanesi', '', '']));
  assert.ok(!hospIn([0, 0, 'sağlık ocağı', 'yes', '']));
  assert.ok(!hospIn([0, 0, 'Resul Ülkümen Veteriner Kliniği', 'yes', '']));
});

test('liste, harita ve CSV aynı süzgeci kullanır', () => {
  assert.match(line('const hospOK='), /filter\(hospIn\)/);
  assert.match(line("if(k==='acil')saveData("), /filter\(hospIn\)/);
  assert.match(grab('emHTML'), /hospPick\(geo,Math\.max\(8,Math\.floor\(gk\/60\)\+1\),key==='pl'\)/);
  assert.strictEqual(line('const HOSPE=').indexOf('HOSPE=/çocuk|diş|ağız|göz|fizik|ruh|kadın doğum|psikiyatri|onkoloji|estetik|kardiyoloji|hayvan|veteriner/i'), 6, 'eski seçim kuralı kodda yeniden kurulmuş olmalı');
  assert.ok(!/HOSPS/.test(s), 'eski uzmanlık süzgeci kalmamalı');
  assert.ok(!/HOSPE\.test/.test(line('const hospIn=')), 'eski süzgeç listeye girişi belirlememeli');
});

test('82 rotada eski listeye göre gerileme yok', () => {
  assert.ok(D.routes.length >= 82);
  const bad = [];
  for (const r of D.routes) {
    const O = oldPick(r.geo), N = hospPick(r.geo);
    // her kayıt listeye girmeye uygun; dilim başına en çok iki, km sırasıyla
    N.forEach(x => assert.ok(hospIn(x.x), r.id + ' ' + x.x[2]));
    for (let i = 1; i < N.length; i++) assert.ok(N[i - 1].km <= N[i].km, r.id + ' sıra');
    const per = {}; N.forEach(x => { per[bk(x)] = (per[bk(x)] || 0) + 1; }); Object.values(per).forEach(c => assert.ok(c <= 2, r.id + ' dilim başına en çok iki'));
    const nb = new Set(N.map(x => nm(x) + '|' + bk(x)));
    for (const o of O) {
      if (N.every(x => bk(x) !== bk(o))) bad.push([r.id, 'boş dilim', bk(o)]);
      if (nb.has(nm(o) + '|' + bk(o))) continue;
      const k = hospKind(o.x);
      // istisna yok: eski listedeki her genel hastane aynı dilimde yeni listede de bulunur
      if (k === 'degil' || k === 'vet' || (k === 'uzman' && o.x[3] !== 'yes')) continue;
      bad.push([r.id, hospNm(o.x[2]), Math.round(o.km), o.x[3] || '-', k]);
    }
  }
  assert.deepStrictEqual(bad, []);
});

test('kontrolün bulduğu örnekler listede', () => {
  const has = (id, n, cnt = 1) => { const r = D.routes.find(r => r.id === id); assert.ok(r, id); const c = hospPick(r.geo).filter(x => hospNm(x.x[2]) === n).length; assert.ok(c >= cnt, `${id}: ${n} ${c}/${cnt}`); };
  const yk02 = D.routes.find(r => r.id === 'yk02');
  has('yk02', 'Urla Devlet Hastanesi', oldPick(yk02.geo).filter(x => x.x[2] === 'Urla Devlet Hastanesi').length);
  has('b31', 'Özel Can Hastanesi'); has('yz03', 'Kemalpaşa Devlet Hastanesi'); has('a50', 'Ege Üniversitesi Hastanesi');
  for (const id of ['yd01', 'yd02', 'yk09']) has(id, 'Tınaztepe Hastanesi');
  has('yk05', 'Central Hospital'); has('yk07', 'Urla Devlet Hastanesi');
});

test('ilk dilimde genel hastane uzmanın önünde; uzman yalnız dilimde genel yoksa', () => {
  for (const r of D.routes) {
    const N = hospPick(r.geo), L = along(r.geo, D.hosp.filter(hospIn), 20).filter(x => x.off <= 12);
    const first = N.filter(x => bk(x) === 0);
    if (L.some(x => bk(x) === 0 && hospKind(x.x) === 'genel')) assert.ok(first.length && first.every(x => hospKind(x.x) === 'genel'), r.id + ' ilk dilim');
    N.forEach(x => { if (hospKind(x.x) === 'uzman') assert.ok(!L.some(y => bk(y) === bk(x) && hospKind(y.x) === 'genel'), r.id + ' ' + x.x[2]); });
    assert.ok(!N.some(x => /Ege Üniversitesi Çocuk/.test(x.x[2])) || !L.some(y => hospKind(y.x) === 'genel' && bk(y) === 0), r.id + ' Ege Çocuk');
  }
  // acil servisli genel varken dilimin ilk seçimi acil servisli genel olur
  for (const r of D.routes) {
    const N = hospPick(r.geo), L = along(r.geo, D.hosp.filter(hospIn), 20).filter(x => x.off <= 12);
    const bs = [...new Set(N.map(bk))];
    for (const b of bs) if (L.some(x => bk(x) === b && hospKind(x.x) === 'genel' && x.x[3] === 'yes')) assert.ok(N.some(x => bk(x) === b && hospKind(x.x) === 'genel' && x.x[3] === 'yes'), r.id + ' dilim ' + b);
  }
});

test('satırda uzman türü görünür', () => {
  const e = grab('emHTML');
  assert.match(e, /hospKind\(s\.x\)==='uzman'\?hospUz\(s\.x\)/);
});

// Dilim sayısı rotanın uzunluğundan (emHTML: en az 8); uzun turlarda liste 480 km'de kesilmez.
const gkm = g => { let k = 0; for (let i = 1; i < g.length; i++) k += F.kmD(g[i - 1], g[i]); return k; };
const NK = g => Math.max(8, Math.floor(gkm(g) / 60) + 1);
test('her kulüp rotasında yola 12 km içinde genel hastanesi olan her 60 km dilimi listede', () => {
  assert.strictEqual(D.routes.length, 82);
  for (const r of D.routes) {
    const N = hospPick(r.geo, NK(r.geo)), L = along(r.geo, D.hosp.filter(hospIn), 20).filter(x => x.off <= 12 && hospKind(x.x) === 'genel');
    const bs = new Set(N.map(bk));
    for (const b of new Set(L.map(bk))) assert.ok(bs.has(b), r.id + ' dilim ' + b + ' (' + b * 60 + '–' + (b + 1) * 60 + ' km) boş');
  }
  const y = D.routes.find(r => r.id === 'yu01'); assert.ok(hospPick(y.geo, NK(y.geo)).some(x => x.km > 780), 'yu01 son dilimler');
});

test('480 km\'ye kadar olan rotalarda liste 8 dilimlik eski sonuçla aynı', () => {
  for (const r of D.routes) if (gkm(r.geo) < 480) assert.deepStrictEqual(hospPick(r.geo, NK(r.geo)), hospPick(r.geo, 8), r.id);
});

test('planlayıcı: bütün rota, dilim başına tek satır', () => {
  const g = PL_IZM_ANT, N = hospPick(g, NK(g), true);
  const per = {}; N.forEach(x => { per[bk(x)] = (per[bk(x)] || 0) + 1; }); Object.values(per).forEach(c => assert.strictEqual(c, 1));
  const L = along(g, D.hosp.filter(hospIn), 20).filter(x => x.off <= 12 && hospKind(x.x) === 'genel');
  for (const b of new Set(L.map(bk))) assert.ok(N.some(x => bk(x) === b), 'planlayıcı dilim ' + b);
});

