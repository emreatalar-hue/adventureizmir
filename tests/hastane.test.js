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
const F = new Function('D', [line('const kmD='), 'const GSC=new WeakMap();' + grab('geoSample'), grab('along'), line('const hospNm='), line('const hospAs='), line('const HL='), line('const HOSPV='), line('const HOSPU='),line('const HOSPG='),line('const HOSPAD='), line('const hospLo='), grab('hospUz'), grab('hospKind'), line('const hospIn='), line('const hospRank='),line('const HOSPE='), grab('hospPick'), 'return {along,hospNm,hospAs,HOSPAD,hospKind,hospUz,hospIn,hospPick}'].join('\n'))(D);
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
  for (const n of ['Göztepe Prof. Dr. Süleyman Yalçın Şehir Hastanesi', 'Medical Park Göztepe', 'Aksu Özel Göztepe Hastanesi', 'Özel Gözde İzmir Hastanesi', 'Gözde Hastanesi Kuşadası', 'Söke Fehime Faik Kocagöz Devlet Hastanesi', 'Saruhanlı Devlet Hastanesi', 'Ruhi Tingiz Devlet Hastanesi', 'Refik Saime Koyuncu Kadınhanı Devlet Hastanesi', 'Medicana İnternational İzmir Hastanesi', 'Acıbadem Eskişehir Hastanesi', 'İzmir Bayraklı Entegre Sağlık Kampüsü', 'Eskişehir Osmangazi Üniversitesi Tıp Fakültesi Hastanesi', 'Acil Girişi', 'Organ Nakli ve Diyaliz Hastanesi', 'Aile Hastanesi', 'Urla Devlet Hastanesi Güzelbahçe Polikliniği'])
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
  for (const n of ['Petcode Hayvan Hastanesi', 'Resul Ülkümen Veteriner Kliniği']) assert.strictEqual(K(n), 'vet', n);
  assert.strictEqual(hospUz([0, 0, 'Ege Üniversitesi Çocuk Hastanesi']), 'Çocuk Hastanesi');
});

test('olumlu işareti olmayan her kayıt HOSPAD tablosunda karara bağlanmış', () => {
  const und = D.hosp.filter(h => hospKind(h) === 'belirsiz' && !HOSPAD[hospAs(hospNm(h[2]))]).map(h => h[2]);
  assert.deepStrictEqual(und, []);
  assert.ok(D.hosp.length >= 1928);
  D.hosp.filter(h => hospKind(h) === 'belirsiz').forEach(h => assert.ok(!hospIn(h), h[2]));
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
  assert.match(grab('emHTML'), /hospPick\(geo,8\)/);
  assert.strictEqual(line('const HOSPE=').indexOf('HOSPE=/çocuk|diş|ağız|göz|fizik|ruh|kadın doğum|psikiyatri|onkoloji|estetik|kardiyoloji|hayvan|veteriner/i'), 6, 'eski seçim kuralı kodda yeniden kurulmuş olmalı');
  assert.ok(!/HOSPS/.test(s), 'eski uzmanlık süzgeci kalmamalı');
  assert.ok(!/HOSPE\.test/.test(line('const hospIn=')), 'eski süzgeç listeye girişi belirlememeli');
});

test('76 rotada eski listeye göre gerileme yok', () => {
  assert.ok(D.routes.length >= 76);
  const bad = [];
  for (const r of D.routes) {
    const O = oldPick(r.geo), N = hospPick(r.geo);
    // her kayıt listeye girmeye uygun; dilim başına en çok iki, km sırasıyla
    N.forEach(x => assert.ok(hospIn(x.x), r.id + ' ' + x.x[2]));
    for (let i = 1; i < N.length; i++) assert.ok(N[i - 1].km <= N[i].km, r.id + ' sıra');
    const per = {}; N.forEach(x => { per[bk(x)] = (per[bk(x)] || 0) + 1; }); Object.values(per).forEach(c => assert.ok(c <= 2, r.id + ' dilim başına en çok iki'));
    const nb = new Set(N.map(x => nm(x) + '|' + bk(x)));
    for (const o of O) {
      if (N.every(x => bk(x) !== bk(o)) && hospIn(o.x)) bad.push([r.id, 'boş dilim', bk(o)]);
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
