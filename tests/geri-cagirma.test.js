'use strict';
// Geri çağırma: motor eşleştirmesi (sitedeki ve sunucudaki hbEsles aynı), zil ve telefon bildirimi kuralları.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.PUSH_START_MS = '999999';
const { createPush, hbEsles, hbBikeList, CATS } = require('../api/push');

const SITE = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const PUSHJS = fs.readFileSync(path.join(__dirname, '../api/push.js'), 'utf8');
const H = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/data/haber.json'), 'utf8')).items;
const grab = (src, n) => { const i = src.indexOf('function ' + n + '('); if (i < 0) return null; let d = 0; const j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } } };
const ids = (u, L = H) => hbEsles(L, u).map(m => m.it.id);
const NC = 'honda-nc750x-stator-2026';

test('sitedeki ve sunucudaki eşleştirme işlevleri birebir aynı', () => {
  for (const n of ['hbEsles', 'hbBikeList']) { const a = grab(SITE, n), b = grab(PUSHJS, n); assert.ok(a && a.length > 100, n + ' index.html'); assert.strictEqual(b, a, n + ' iki yerde farklı'); }
  // sayfa hbMatch ile aynı işlevi kullanır
  assert.match(grab(SITE, 'hbMatch'), /hbEsles\(HB\.items,u\)/);
});

test('marka alanı boş: marka model yazısından tanınır', () => {
  assert.deepStrictEqual(ids({ marka: '', model: 'Honda NC750X', yil: '2025' }), [NC]);
  assert.deepStrictEqual(ids({ marka: '', model: 'honda nc 750x', yil: '2024' }), [NC]);
  assert.deepStrictEqual(ids({ marka: '', model: 'NC750X DCT', yil: '2026' }), [NC], 'marka adı yok; model yalnız Honda haberlerinde geçiyor');
  assert.deepStrictEqual(ids({ marka: 'Honda', model: 'Honda NC750X', yil: '2025' }), [NC], 'modelde marka geçse de eşleşir');
  assert.deepStrictEqual(ids({ marka: 'HONDA', model: 'NC 750 X', yil: '2025' }), [NC]);
  const m = hbEsles(H, { marka: '', model: 'Honda NC750X', yil: '2025' })[0]; assert.strictEqual(m.kesin, true);
});

test('marka tanınmazsa ya da model birden çok markada geçiyorsa eşleşme yok', () => {
  // yalnız model, iki markada aynı anahtar
  const L = [{ id: 'a', tur: 'geri', t: '2026-12-01', eslesme: [{ marka: 'Honda', model: ['x1'], yil: [2020, 2026] }] }, { id: 'b', tur: 'geri', t: '2026-12-01', eslesme: [{ marka: 'Yamaha', model: ['x1'], yil: [2020, 2026] }] }];
  assert.deepStrictEqual(ids({ marka: '', model: 'X1 2024' }, L), [], 'iki anlamlı');
  assert.deepStrictEqual(ids({ marka: '', model: 'Yamaha X1 2024' }, L), ['b']);
  assert.deepStrictEqual(ids({ marka: '', model: 'motorum var' }), []);
  assert.deepStrictEqual(ids({ marka: 'Bajaj', model: 'NC750X', yil: '2025' }), [], 'başka marka yazılmışsa Honda haberi çıkmaz');
});

test('yıl kuralı: aralık dışı eşleşmez, yıl yoksa kesin değil', () => {
  assert.deepStrictEqual(ids({ marka: 'Honda', model: 'NC750X', yil: '2022' }), []);
  const m = hbEsles(H, { marka: 'Honda', model: 'NC750X', yil: '' }); assert.deepStrictEqual(m.map(x => [x.it.id, x.kesin]), [[NC, false]]);
  // yıl yazının içinde
  assert.deepStrictEqual(hbEsles(H, { marka: '', model: 'Honda NC750X 2025' }).map(x => [x.it.id, x.kesin]), [[NC, true]]);
  assert.deepStrictEqual(ids({ marka: '', model: 'Honda NC750X 2021' }), []);
});

test('tur kaydındaki serbest metin (reg.bike) Hesabım boşken kullanılır', () => {
  const L = hbBikeList(null, 'honda nc 750 x dct'); assert.deepStrictEqual(L, [{ marka: '', model: 'honda nc 750 x dct', yil: '', reg: 1 }]);
  assert.deepStrictEqual(hbEsles(H, L[0]).map(x => [x.it.id, x.kesin]), [[NC, false]]);
  assert.deepStrictEqual(hbBikeList({ marka: 'Yamaha', model: 'MT-07', yil: '2020' }, 'honda nc750x').map(b => b.model), ['MT-07'], 'Hesabım doluysa reg kullanılmaz');
  assert.deepStrictEqual(hbBikeList({ marka: 'BMW', model: 'R 1250 GS', diger: [{ marka: 'Honda', model: 'NC750X', yil: '2025' }] }, '').length, 2, 'diğer motorlar');
  assert.deepStrictEqual(hbBikeList(null, '  '), []);
});

test('yanlış pozitif yok: kısa anahtarlar yalnız tam sözcük', () => {
  assert.deepStrictEqual(ids({ marka: 'Honda', model: 'CB750 Hornet', yil: '2024' }), []);
  assert.deepStrictEqual(ids({ marka: '', model: 'Honda CB750 Hornet 2024' }), []);
  assert.deepStrictEqual(ids({ marka: 'Yamaha', model: 'Tenere 700 World Raid', yil: '2023' }), [], 'Ténéré haberi 2025–2026');
  assert.deepStrictEqual(ids({ marka: 'Yamaha', model: 'Ténéré 700 World Raid', yil: '2025' }), ['yamaha-tenere700-sinyal-2026']);
  assert.deepStrictEqual(ids({ marka: 'Yamaha', model: 'XT7', yil: '2025' }), [], '"t7" sözcük içinde eşleşmez');
  assert.deepStrictEqual(ids({ marka: 'Yamaha', model: 'T7', yil: '2025' }), ['yamaha-tenere700-sinyal-2026']);
  assert.deepStrictEqual(ids({ marka: 'Honda', model: 'NC 7500', yil: '2025' }), [], '"nc 750" sayının parçası değil');
  assert.deepStrictEqual(ids({ marka: 'Harley', model: 'Sportster S', yil: '2022' }), ['harley-sportster-s-kafa-2026'], 'Harley = Harley-Davidson');
  assert.deepStrictEqual(ids({ marka: '', model: 'CF Moto 1000MT-X', yil: '2025' }), ['cfmoto-1000mtx-yakit-hortumu-2026']);
});

test('yazıda başka bir marka geçiyorsa o markanın haberi yoksa eşleşme yok (genel sözcükler marka tahminine yetmez)', () => {
  const L = ['Peugeot Django Heritage', 'Benelli Imperiale 400 Heritage', 'Peugeot Django', 'Benelli Imperiale', 'Kymco AK550', 'Suzuki V-Strom 800 Street', 'Aprilia Tuareg 660', 'Vespa GTS 300 Super', 'Royal Enfield Classic 350', 'Voge 525DSX', 'Zontes 350T', 'Bajaj Dominar', 'Keeway Superlight 200 Classic', 'Mondial Drift L 125 Street', 'CF Moto 800MT Touring', 'Hyosung GT250R Sport'];
  for (const m of L) {
    assert.deepStrictEqual(ids({ marka: '', model: m, yil: '2025' }), [], m + ' (marka boş)');
    assert.deepStrictEqual(ids({ marka: '', model: m + ' 2025' }), [], m + ' (yıl yazıda)');
    assert.deepStrictEqual(ids({ marka: '', model: m }), [], m + ' (yılsız)');
  }
  assert.deepStrictEqual(ids({ marka: 'Peugeot', model: 'Django Heritage', yil: '2025' }), [], 'marka alanında başka marka');
  // yazıda marka yoksa genel sözcükler (heritage, street glide, chief, sportster…) tahmine yetmez
  for (const m of ['Heritage Classic 2025', 'Street Glide 2026', 'Chief 2025', 'Sportster S 2022', 'Super Duke R 2022', 'Tiger Sport 2023', 'Shadow 2024']) assert.deepStrictEqual(ids({ marka: '', model: m }), [], m);
  // ayırt edici kod (rakam içeren, en az 4 karakter) tek markaya aitse yeter
  assert.deepStrictEqual(ids({ marka: '', model: 'K1600 GTL 2020' }), ['bmw-k1600-geri-vites-2026']);
  assert.deepStrictEqual(ids({ marka: '', model: 'R18 2022' }), [], '3 karakterlik kod tahmine yetmez');
  assert.deepStrictEqual(ids({ marka: 'BMW', model: 'R18', yil: '2022' }), ['bmw-r18-geri-vites-2026'], 'marka yazılınca kısa kod yeter');
});

test('model ekleri: anahtarın ardından kısa harf eki gelirse kesin değil; NC750X haberi NC750S/Integra kapsamaz', () => {
  const k = u => hbEsles(H, u).map(x => [x.it.id, x.kesin]);
  assert.deepStrictEqual(k({ marka: '', model: 'Honda CB 1000 R 2025' }), [], 'CB1000R haberin kapsamında değil (haric)');
  assert.deepStrictEqual(k({ marka: 'Honda', model: 'CB 1000 X', yil: '2025' }), [['honda-cb1000-hornet-yakit-2026', false]], 'bilinmeyen harf eki: kesin değil');
  assert.deepStrictEqual(k({ marka: 'Honda', model: 'CB1000R', yil: '2025' }), [], 'bitişik yazılmış başka model');
  assert.deepStrictEqual(k({ marka: 'Honda', model: 'CB1000 Hornet SP', yil: '2025' }), [['honda-cb1000-hornet-yakit-2026', true]]);
  assert.deepStrictEqual(k({ marka: '', model: 'Honda NC 750 S 2025' }), []);
  assert.deepStrictEqual(k({ marka: '', model: 'Honda NC 750 D Integra 2025' }), []);
  assert.deepStrictEqual(k({ marka: 'Honda', model: 'NC750S', yil: '2025' }), []);
  assert.deepStrictEqual(k({ marka: '', model: 'Honda NC 750 X 2025' }), [[NC, true]]);
  assert.deepStrictEqual(k({ marka: 'Ducati', model: 'Panigale V4 S', yil: '2025' }), [['ducati-v4-arka-fren-2026', true]], 'kapsamdaki V4 S anahtarı');
  assert.deepStrictEqual(k({ marka: 'Ducati', model: 'Panigale V4 R', yil: '2025' }), [], 'V4 R kapsam dışı');
  const nc = H.find(x => x.id === NC).eslesme[0].model; assert.ok(!nc.includes('nc750') && !nc.includes('nc 750'), 'haber.json: yalnız NC750X anahtarları');
});

test('kapsam dışı sürümler (haric) ve eşleşme nedeni', () => {
  const k = u => hbEsles(H, u).map(x => [x.it.id.replace(/-2026$/, ''), x.neden]);
  const no = (mk, md, y, m) => assert.deepStrictEqual(k({ marka: mk, model: md, yil: y }), [], m || (mk + ' ' + md));
  // Indian: TFT ekranlı sürümler kapsam dışı
  no('Indian', 'Chief Dark Horse', '2025'); no('Indian', 'Super Chief Limited', '2025'); no('Indian', 'Sport Chief', '2025'); no('Indian', 'Chief Vintage', '2025'); no('Indian', 'Chieftain', '2025');
  assert.deepStrictEqual(k({ marka: 'Indian', model: 'Chief Bobber', yil: '2025' }), [['indian-chief-abs-lambasi', 'kesin']]);
  // KTM: yalnız 1290/1390 Super Duke R ve Evo
  no('KTM', '990 Super Duke', '2025'); no('KTM', '990 Super Duke R', '2025'); no('KTM', '1290 Super Duke GT', '2022'); no('KTM', '890 Duke R', '2022');
  assert.deepStrictEqual(k({ marka: 'KTM', model: '1390 Super Duke R Evo', yil: '2025' }), [['ktm-direksiyon-amortisoru', 'kesin']]);
  assert.deepStrictEqual(k({ marka: 'KTM', model: '1290 Super Duke R', yil: '2021' }), [['ktm-direksiyon-amortisoru', 'kesin']]);
  // Yamaha: yalnız Y-AMT kesin; vites tipi yazmayan MT-09 / Tracer 9 GT+ "ek"; manuel ve SP eşleşmez
  assert.deepStrictEqual(k({ marka: '', model: 'MT-09 Y-AMT', yil: '2025' }), [['yamaha-yamt-vites-mili', 'kesin']], 'markasız Y-AMT');
  assert.deepStrictEqual(k({ marka: 'Yamaha', model: 'MT-09 YAMT', yil: '2024' }), [['yamaha-yamt-vites-mili', 'kesin']]);
  assert.deepStrictEqual(k({ marka: 'Yamaha', model: 'Tracer 9 GT+ Y-AMT', yil: '2025' }), [['yamaha-yamt-vites-mili', 'kesin']]);
  assert.deepStrictEqual(k({ marka: 'Yamaha', model: 'MT-09', yil: '2025' }), [['yamaha-yamt-vites-mili', 'ek']]);
  assert.deepStrictEqual(k({ marka: 'Yamaha', model: 'Tracer 9 GT+', yil: '2025' }), [['yamaha-yamt-vites-mili', 'ek']]);
  no('Yamaha', 'MT-09 manuel', '2025'); no('Yamaha', 'MT-09 SP', '2025'); no('Yamaha', 'Tracer 7 GT', '2025'); no('Yamaha', 'MT-09 Y-AMT', '2023', 'yıl dışı');
  // Ducati: SP2, R, Tricolore, Lamborghini kapsam dışı
  no('Ducati', 'Streetfighter V4 SP2', '2025'); no('Ducati', 'Panigale V4 R', '2025'); no('Ducati', 'Panigale V4 Tricolore', '2025'); no('Ducati', 'Streetfighter V4 Lamborghini', '2025'); no('Ducati', 'Panigale V4 SP', '2025');
  assert.deepStrictEqual(k({ marka: 'Ducati', model: 'Streetfighter V4 S', yil: '2026' }), [['ducati-v4-arka-fren', 'kesin']]);
  // Harley Touring: Road Glide 3 (trike) ve Street Glide Ultra kapsam dışı; Softail'de Low Rider S/ST
  no('Harley-Davidson', 'Road Glide 3', '2026'); no('Harley-Davidson', 'Street Glide Ultra', '2026'); no('Harley-Davidson', 'Tri Glide Ultra', '2026');
  assert.deepStrictEqual(k({ marka: 'Harley-Davidson', model: 'Road Glide Limited', yil: '2026' }), [['harley-touring-vites-sensoru', 'kesin']]);
  assert.deepStrictEqual(k({ marka: 'Harley-Davidson', model: 'CVO Street Glide ST', yil: '2026' }), [['harley-touring-vites-sensoru', 'kesin']]);
  // NHTSA 26V730 yalnız FLHX, FLHXL, FLHXLSE, FLHXSE, FLHXSTSE, FLTRX, FLTRXL, FLTRXP, FLTRXSTSE: CVO Road Glide (FLTRXSE) ve Street Glide 3 Limited (trike) kapsam dışı
  for (const u of [{ marka: '', model: 'Harley-Davidson CVO Road Glide 2026' }, { marka: 'Harley-Davidson', model: 'CVO Road Glide', yil: '2026' }, { marka: 'Harley', model: 'Road Glide CVO', yil: '2026' }, { marka: 'Harley-Davidson', model: 'FLTRXSE', yil: '2026' }, { marka: '', model: 'Harley-Davidson Street Glide 3 Limited 2026' }, { marka: 'Harley-Davidson', model: 'Street Glide 3 Limited', yil: '2026' }, { marka: 'Harley-Davidson', model: 'Road Glide 3', yil: '2026' }]) assert.deepStrictEqual(k(u), [], JSON.stringify(u) + ' kapsam dışı');
  for (const u of [{ marka: 'Harley-Davidson', model: 'CVO Road Glide ST', yil: '2026' }, { marka: '', model: 'Harley-Davidson CVO Road Glide ST 2026' }, { marka: 'Harley-Davidson', model: 'CVO Street Glide', yil: '2026' }, { marka: 'Harley-Davidson', model: 'CVO Street Glide Limited', yil: '2026' }, { marka: 'Harley-Davidson', model: 'FLTRXSTSE', yil: '2026' }, { marka: 'Harley-Davidson', model: 'Street Glide', yil: '2026' }, { marka: 'Harley-Davidson', model: 'Road Glide', yil: '2026' }, { marka: 'Harley-Davidson', model: 'Road Glide Police', yil: '2026' }]) assert.deepStrictEqual(k(u), [['harley-touring-vites-sensoru', 'kesin']], JSON.stringify(u) + ' kapsam içi');
  no('Harley-Davidson', 'CVO Road Glide ST', '2025', 'yalnız 2026');
  assert.deepStrictEqual(k({ marka: 'Harley-Davidson', model: 'Low Rider ST', yil: '2025' }), [['harley-softail-arka-fren', 'kesin']]);
  assert.deepStrictEqual(k({ marka: 'Harley-Davidson', model: 'Low Rider S', yil: '2026' }), [['harley-softail-arka-fren', 'kesin']]);
  no('Harley-Davidson', 'Fat Boy', '2025'); no('Harley-Davidson', 'Breakout', '2025');
  // BMW sol kumanda: F 900 GS Adventure kapsam dışı
  no('BMW', 'F 900 GS Adventure', '2026');
  assert.deepStrictEqual(k({ marka: 'BMW', model: 'F 900 GS', yil: '2026' }), [['bmw-sol-kumanda', 'kesin']]);
  // Honda Rebel ve Triumph: yıl aralıkları sürüme göre
  // NHTSA 26V146 (2023–2025 CMX300/CMX500/CL500) + 26V500: Rebel 300 2017–2026, Rebel 500 2017–2025
  for (const [md, y] of [['Rebel 500', '2024'], ['Rebel 300', '2024'], ['CMX500', '2024'], ['Rebel 500', '2017'], ['Rebel 300', '2026'], ['Rebel 500', '2025'], ['CL500', '2024']]) assert.deepStrictEqual(k({ marka: 'Honda', model: md, yil: y }), [['honda-rebel-gidon', 'kesin']], md + ' ' + y + ' kapsam içi');
  assert.deepStrictEqual(k({ marka: '', model: 'Honda Rebel 500 2024' }), [['honda-rebel-gidon', 'kesin']]);
  no('Honda', 'Rebel 500', '2026', 'Rebel 500 2026 kapsam dışı'); no('Honda', 'Rebel 300', '2016'); no('Honda', 'CL500', '2026');
  no('Triumph', 'Street Twin', '2023', 'Street Twin yalnız 2022'); no('Triumph', 'Bonneville Bobber', '2023');
  assert.deepStrictEqual(k({ marka: 'Triumph', model: 'Bonneville T120', yil: '2023' }), [['triumph-bonneville-alternator', 'kesin']]);
  // neden: yıl eksik
  assert.deepStrictEqual(k({ marka: '', model: 'honda nc 750 x dct' }), [['honda-nc750x-stator', 'yilYok']]);
  // haric alanı olmayan eski kayıtlar çalışmaya devam eder
  assert.deepStrictEqual(hbEsles([{ id: 'x', tur: 'geri', eslesme: [{ marka: 'Honda', model: ['nc750x'], yil: [2024, 2026] }] }], { marka: 'Honda', model: 'NC750X', yil: '2025' }).map(m => m.neden), ['kesin']);
  // haric kartta görünmez: hbCard yalnız bilinen alanları yazar
  assert.ok(!/haric/.test(grab(SITE, 'hbCard')), 'haber kartı haric alanını kullanmaz');
});

test('Türkçe ekler, bağlaçlar ve birden çok motor: kesme işaretli ek atılır, her motor ayrı değerlendirilir', () => {
  const k = (m, y = '') => hbEsles(H, { marka: '', model: m, yil: y }).map(x => [x.it.id, x.neden]);
  for (const m of ['Honda NC750X ve Yamaha MT-07', "Honda NC750X'im", "NC750X'im var", 'nc750x’im', 'nc750x‘in', 'NC750X´ye', 'Honda NC750X, Kawasaki Z900', 'Honda NC750X ile Yamaha MT-07', 'Honda NC750X / Yamaha MT-07', 'Honda NC750X + Yamaha MT-07', 'Honda NC750X ya da CB500X', 'Honda NC750X de var', 'benim motorum bir Honda NC750X']) {
    assert.deepStrictEqual(k(m), [[NC, 'yilYok']], m + ' (yılsız)');
    assert.deepStrictEqual(k(m, '2025'), [[NC, 'kesin']], m + ' (yıl alanda)');
  }
  for (const m of ['NC 750 X DCT 2024', "Honda NC750X'im 2024", 'Honda NC750X, 2024 model', '2024, Honda NC750X', 'Yamaha MT-07 ve Honda NC750X 2025', "NC750X 2024'lü"]) assert.deepStrictEqual(k(m), [[NC, 'kesin']], m);
  assert.deepStrictEqual(k('Yamaha Ténéré 700 2025 + Honda NC750X 2022'), [['yamaha-tenere700-sinyal-2026', 'kesin']], 'yıl kendi motorunun parçasında kalır');
  // Fury / Shadow: haberdeki kodun tek sözcük hâli
  const FS = 'honda-fury-shadow-yakit-pompasi-2026';
  assert.deepStrictEqual(k('Honda VT1300CX 2023'), [[FS, 'kesin']]);
  assert.deepStrictEqual(k('Honda VT750C 2024'), [[FS, 'kesin']]);
  assert.deepStrictEqual(k('VT1300CX Fury'), [[FS, 'yilYok']], 'ayırt edici kodla marka tahmini');
  // donanım sözcükleri (DCT, ABS) ek sayılmaz; listede olmayan kısa sözcük eşleşmeyi bozmaz, listedeki ek bozar
  assert.deepStrictEqual(hbEsles(H, { marka: 'Kawasaki', model: 'W230 ABS', yil: '2025' }).map(x => x.neden), ['kesin']);
  assert.deepStrictEqual(k('Honda CB 1000 X', '2025'), [['honda-cb1000-hornet-yakit-2026', 'ek']]);
  // yanlış olumlu yok
  for (const m of ['Honda NC750S ve NC700X', 'Yamaha MT-07 ve Honda CB650R', 'Ve', 've ile de', "Honda'm", 'Honda Rebel 1100 2024', 'Harley-Davidson Heritage 2022', 'Peugeot Django Heritage ve Benelli Imperiale', 'Honda NC750S, 2024', 'Honda NC 750 S ve Yamaha MT-07 2025']) assert.deepStrictEqual(k(m), [], m);
  for (const m of ['Heritage Classic 2025', 'Street Glide 2026', 'Shadow 2024']) assert.deepStrictEqual(k(m + ' ve Yamaha MT-07'), [], m + ' (markasız, bağlaçlı)');
  assert.deepStrictEqual(k('Harley-Davidson CVO Road Glide 2026 ve Honda NC750S'), [], 'CVO Road Glide kapsam dışı');
});

test('marka devralma, sürüm ekinin ayrı parçaya düşmesi, ortak yıl ve gösterilen motor adı', () => {
  const k = (m, y = '') => hbEsles(H, { marka: '', model: m, yil: y }).map(x => [x.it.id.replace(/-2026$/, ''), x.neden]);
  // markasız parça soldaki en yakın markalı parçanın markasını alır
  for (const [m, id] of [['BMW R 1250 RT ve R 18 2022', 'bmw-r18-geri-vites'], ['BMW R 1250 GS, R 18 2022', 'bmw-r18-geri-vites'], ['Triumph Tiger 900 ve Tiger Sport 660 2023', 'triumph-tiger-sport-canta'], ['Harley Sportster 883 ve Street Glide 2026', 'harley-touring-vites-sensoru'], ['Harley Davidson Fat Boy ve Heritage Classic 2025', 'harley-softail-arka-fren'], ['Indian Scout ve Chief 2025', 'indian-chief-abs-lambasi']]) assert.deepStrictEqual(k(m), [[id, 'kesin']], m);
  assert.deepStrictEqual(k('Honda NC750X ve Shadow 2024'), [['honda-nc750x-stator', 'yilYok'], ['honda-fury-shadow-yakit-pompasi', 'kesin']]);
  assert.deepStrictEqual(k('Yamaha MT-07 ve Heritage Classic'), [], 'Heritage Yamaha\'nın markasını alır, HD haberi gelmez');
  assert.deepStrictEqual(k('Heritage Classic 2025 ve Yamaha MT-07'), [], 'solda marka yok; genel sözcük tahmine yetmez');
  // "/" "," "+" ile ayrılmış, kendi markası/anahtarı/model kodu olmayan parça soldakine katılır (haric ikisine birlikte uygulanır)
  for (const m of ['Ducati Panigale V4 / R 2025', 'Harley Road Glide/3 2026', 'Harley Street Glide, Ultra 2026', 'Indian Chief, Dark Horse 2025']) assert.deepStrictEqual(k(m), [], m);
  assert.deepStrictEqual(k('Yamaha MT-09, Y-AMT, 2025'), [['yamaha-yamt-vites-mili', 'kesin']]);
  assert.deepStrictEqual(k('Tracer 9 GT + Y-AMT'), [['yamaha-yamt-vites-mili', 'yilYok']]);
  assert.deepStrictEqual(k('Ducati Panigale V4 ve R 2025'), [['ducati-v4-arka-fren', 'yilYok']], '"ve" her zaman ayırır');
  // yıl: "ikisi de 2025" bütün motorlara; birden çok yıldan biri kapsamdaysa kesin; Rebel 500 yılsız kalır
  assert.deepStrictEqual(k('Honda NC750X ve Yamaha MT-07 (ikisi de 2025 model)'), [['honda-nc750x-stator', 'kesin']]);
  assert.deepStrictEqual(k('Honda NC750X ve Yamaha MT-07, hepsi 2025'), [['honda-nc750x-stator', 'kesin']]);
  assert.deepStrictEqual(k('Honda NC750X ve Yamaha MT-07 (ikisi de 2021 model)'), [], 'ortak yıl kapsam dışı');
  assert.deepStrictEqual(k('Honda NC750X 2023 ve 2025'), [['honda-nc750x-stator', 'kesin']]);
  assert.deepStrictEqual(k('Honda NC750X 2021 ve 2022'), []);
  assert.deepStrictEqual(k('Honda Rebel 500 ve Rebel 1100 2026'), [['honda-rebel-gidon', 'yilYok']]);
  // gösterim: yalnız eşleşen parça, markasıyla
  const p = (m, mk = '', y = '') => hbEsles(H, { marka: mk, model: m, yil: y }).map(x => x.p);
  assert.deepStrictEqual(p('Honda NC750X ve Yamaha MT-07'), ['Honda NC750X']);
  assert.deepStrictEqual(p("NC750X'im var"), ['Honda NC750X']);
  assert.deepStrictEqual(p('Indian Scout ve Chief 2025'), ['Indian Chief 2025']);
  assert.deepStrictEqual(p('NC750X', 'Honda', '2025'), ['Honda NC750X (2025)']);
  assert.match(grab(SITE, 'hbNb'), /sub:\(m\.p\|\|hbBikeName\(b\)\)/);
  assert.match(grab(SITE, 'hbWarn'), /m\.p\|\|hbBikeName\(u\)/);
  assert.match(PUSHJS, /nm = \(m\.p \|\|/);
});

test('marka önceliği (tahmin, sonra soldan), kendi motoru sayılan parça, dolgu sözcükleri, ortak yıl gösterimi, tek şasi notu', () => {
  const k = (m, mk = '', y = '') => hbEsles(H, { marka: mk, model: m, yil: y }).map(x => [x.it.id.replace(/-2026$/, ''), x.neden]);
  // markasız parçada önce ayırt edici kod tahmini; tek marka çıkarsa o, yoksa soldaki marka
  for (const [m, id, n] of [['Yamaha MT-07 ve NC750X 2025', 'honda-nc750x-stator', 'kesin'], ['Suzuki V-Strom 650 ve NC750X 2024', 'honda-nc750x-stator', 'kesin'], ['Yamaha MT-07, NC750X 2025', 'honda-nc750x-stator', 'kesin'], ['Yamaha MT-07 2020, NC750X', 'honda-nc750x-stator', 'yilYok'], ['Harley Fat Boy ve Rebel 500 2024', 'honda-rebel-gidon', 'kesin'], ['Harley Fat Boy ve CMX500 2024', 'honda-rebel-gidon', 'kesin'], ['Kawasaki Versys 1000 ve Tracer 9 GT Y-AMT 2025', 'yamaha-yamt-vites-mili', 'kesin'], ['Honda Africa Twin ve MT-09 Y-AMT 2025', 'yamaha-yamt-vites-mili', 'kesin'], ['BMW R 1250 RT ve R 18 2022', 'bmw-r18-geri-vites', 'kesin']]) assert.deepStrictEqual(k(m), [[id, n]], m);
  assert.deepStrictEqual(k('Yamaha MT-07 ve Heritage Classic'), []);
  assert.deepStrictEqual(k('Honda CB650R ve MT-07 2024'), []);
  // Hesabım'daki marka her zaman önce gelir
  assert.deepStrictEqual(k('Rebel 500', 'Harley-Davidson', '2024'), []);
  // kendi motoru sayılan parça: harf+rakamlı ham sözcük, yıl olmayan 2–4 basamaklı sayı ya da haber verisinde geçmeyen sözcük
  for (const m of ['KTM 1290 Super Duke R, 390 Duke 2022', 'KTM 1290 Super Duke R, 890 Duke 2022', 'KTM 1290 Super Duke R / 890 Adventure 2022', 'KTM 1290 Super Duke R + 690 SMC R 2021', 'KTM 1290 Super Duke R ve 390 Duke 2022']) assert.deepStrictEqual(k(m), [['ktm-direksiyon-amortisoru', 'yilYok']], m);
  for (const m of ['KTM 1290 Super Duke R 2022, 390 Adventure', 'KTM 1290 Super Duke R 2022 / 790 Duke 2019']) assert.deepStrictEqual(k(m), [['ktm-direksiyon-amortisoru', 'kesin']], m);
  assert.deepStrictEqual(k('Honda CB1000 Hornet 2025 / CBR 1000 RR-R'), [['honda-cb1000-hornet-yakit', 'kesin']]);
  assert.deepStrictEqual(k('Honda CB1000 Hornet, CBR1000RR 2025'), [['honda-cb1000-hornet-yakit', 'yilYok']]);
  assert.deepStrictEqual(k('Ducati Panigale V4, Monster SP 2025'), [['ducati-v4-arka-fren', 'yilYok']]);
  assert.deepStrictEqual(k('Honda NC750X, MT-07 2020'), [['honda-nc750x-stator', 'yilYok']]);
  assert.deepStrictEqual(k('Honda NC750X 2025, MT-07 2020'), [['honda-nc750x-stator', 'kesin']]);
  // sürüm eki gibi parçalar yine soldakine katılır
  for (const m of ['Ducati Panigale V4 / R 2025', 'Harley Street Glide, Ultra 2026', 'Harley Road Glide/3 2026', 'Yamaha MT-09 / SP 2025', 'KTM 1290 Super Duke R / GT 2022', 'Honda CB1000 / R 2025', 'Triumph Bonneville T120, Bobber 2023']) assert.deepStrictEqual(k(m), [], m);
  assert.deepStrictEqual(k('Yamaha MT-09, Y-AMT 2025'), [['yamaha-yamt-vites-mili', 'kesin']]);
  assert.deepStrictEqual(k('Honda CB1000 Hornet, SP 2025'), [['honda-cb1000-hornet-yakit', 'kesin']]);
  // dolgu sözcükleri eşleşmeyi bozmaz ve gösterimde atılır
  const p = (m, mk = '', y = '') => hbEsles(H, { marka: mk, model: m, yil: y }).map(x => x.p);
  assert.deepStrictEqual(p('Eskiden Honda NC750X vardı, şimdi Yamaha MT-07'), ['Honda NC750X']);
  assert.deepStrictEqual(p('önceden NC750X vardı, artık MT-07'), ['Honda NC750X']);
  // "ikisi de 2025" ile kesinleşen motorun gösteriminde yıl görünür
  assert.deepStrictEqual(hbEsles(H, { marka: '', model: 'Honda NC750X ve Yamaha MT-07 (ikisi de 2025 model)' }).map(x => [x.neden, x.p]), [['kesin', 'Honda NC750X (2025)']]);
  // şasi numarası notu kutularda değil, en altta bir kez
  assert.ok(!/şasi numaranla/.test(grab(SITE, 'hbWarn1')), 'kutuda şasi notu yok');
  assert.match(grab(SITE, 'hbWarnNote'), /şasi numaranla/);
  assert.match(grab(SITE, 'hbAcct'), /\+hbWarnNote\(AM\)/);
  assert.match(grab(SITE, 'hbRender'), /\.join\(''\)\+hbWarnNote\(M\)/);
  // hbBikeList uzun yazıyı sözcük sınırında keser
  const L = hbBikeList({ marka: 'Honda', model: 'NC750X DCT Travel Edition ve Yamaha MT-07 Tracer', yil: '2025' }, '');
  assert.strictEqual(L[0].model, 'NC750X DCT Travel Edition ve Yamaha');
  assert.ok(L[0].model.length <= 40);
  assert.strictEqual(hbBikeList(null, 'x'.repeat(100))[0].model.length, 80, 'boşluksuz yazı yine kesilir');
});

test('sayfa: zil, Haberler ve Hesabım aynı eşleştirmeyi kullanır; haber bildirimi #git/haber açar', () => {
  assert.match(SITE, /function hbMyBikes\(\)\{return \(typeof CL!=='undefined'&&CL\.uid\)\?hbBikeList\(/);
  assert.match(grab(SITE, 'nbItems'), /hbNb\(today\)/);
  assert.match(grab(SITE, 'hbNb'), /it\.tur!=='geri'/);
  assert.match(grab(SITE, 'hbNb'), /'#git\/haber\/'/);
  assert.match(grab(SITE, 'nbDeep'), /k==='haber'/);
  // "Tümünü okundu say" geri çağırmayı panelden kaldırmaz (store.nbH'ye yazılmaz, yazılmışsa da gösterilir)
  assert.match(grab(SITE, 'nbHid'), /startsWith\('hb\|'\)/);
  assert.match(grab(SITE, 'nbPanelHTML'), /!nbHid\(x\.k\)\|\|!store\.nbH\.includes/);
  assert.match(SITE, /store\.nbH=\[\.\.\.new Set\(\[\.\.\.store\.nbH,\.\.\.NBL\.filter\(x=>!x\.uid&&nbHid\(x\.k\)\)/);
  assert.match(grab(SITE, 'hbAcct'), /hbBikeList\(/);
  assert.ok(/\['geri','⚠️ Geri çağırma'/.test(SITE), 'bildirim tercihlerinde seçenek');
  assert.ok(CATS.includes('geri'));
});

// ---------- telefon bildirimi ----------
const crypto = require('node:crypto');
function receiver() { const e = crypto.createECDH('prime256v1'); e.generateKeys(); const auth = crypto.randomBytes(16); return { e, auth, keys: { p256dh: e.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } }; }
function decrypt(rc, body) {
  const salt = body.subarray(0, 16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const shared = rc.e.computeSecret(asPub);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, rc.auth, Buffer.concat([Buffer.from('WebPush: info\0'), rc.e.getPublicKey(), asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  return JSON.parse(pt.subarray(0, -1).toString('utf8'));
}
const sent = []; const realFetch = global.fetch;
test.before(() => { global.fetch = async (u, o) => { sent.push({ u: String(u), o }); return new Response('', { status: 201 }); }; });
test.after(() => { global.fetch = realFetch; delete process.env.PUSH_QUIET; });
const wait = ms => new Promise(r => setTimeout(r, ms));

function mk({ users, uye = {}, reg = {}, pr = {}, items }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advhb-'));
  fs.mkdirSync(path.join(dir, 'data'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<html></html>');
  fs.writeFileSync(path.join(dir, 'data', 'haber.json'), JSON.stringify({ items }));
  const S = { users: {}, data: { uye: {}, reg: {} }, push: {} }, R = {};
  for (const u of users) {
    S.users[u] = { name: u }; R[u] = receiver();
    S.push[u] = { subs: [{ endpoint: 'https://fcm.googleapis.com/fcm/send/' + u, keys: R[u].keys }], pr: { uye: 1, tur: 1, foto: 1, kgm: 1, hava: 1, bul: 1, ...(pr[u] || {}) } };
  }
  for (const [u, d] of Object.entries(uye)) S.data.uye[u] = { data: d };
  for (const [u, d] of Object.entries(reg)) S.data.reg[u] = { data: d };
  const P = createPush({ S, save() {}, publicUrl: 'https://adventureizmir.com', levelOf: x => x.id === 'onaysiz' ? 1 : 2, indexFile: path.join(dir, 'index.html'), liveFile: path.join(dir, 'live.json'), log: { warn() {} } });
  const got = u => sent.filter(x => x.u.endsWith('/' + u)).map(x => decrypt(R[u], Buffer.from(x.o.body)));
  return { S, P, got };
}
const day = (off = 0) => new Date(Date.now() - off * 864e5).toLocaleDateString('sv', { timeZone: 'Europe/Istanbul' });
const it = (id, t, extra = {}) => ({ id, t, tur: 'geri', marka: 'Honda', baslik: 'Başlık ' + id, eslesme: [{ marka: 'Honda', model: ['nc750x', 'nc 750'], yil: [2024, 2026] }], ...extra });
// İstanbul saatiyle bugün öğlen / gece
const at = hm => Date.parse(day(0) + 'T' + hm + ':00+03:00');

test('push: 14 gün kuralı, bir kez, yalnız onaylı ve motoru eşleşen üye, tercih kapalıysa gitmez', async () => {
  process.env.PUSH_QUIET = 'on'; sent.length = 0;
  const items = [it('yeni', day(6), { surme: true, baslik: 'NC750X: stator soketi' }), it('eski', day(20)), it('bilgi', day(1), { tur: 'bilgi' })];
  const { S, P, got } = mk({ users: ['can', 'ali', 'kapali', 'onaysiz', 'bos'], items,
    uye: { ali: { marka: 'Yamaha', model: 'MT-07', yil: '2021' }, kapali: { marka: 'Honda', model: 'NC750X', yil: '2025' }, onaysiz: { marka: 'Honda', model: 'NC750X', yil: '2025' } },
    reg: { can: { bike: 'honda nc 750 x dct' } }, pr: { kapali: { geri: 0 } } });
  assert.strictEqual(P.checkHaber(at('12:00')), 1, 'yalnız Can, yalnız son 14 gündeki geri çağırma');
  assert.deepStrictEqual(Object.keys(S.hbs), ['yeni|can']);
  await wait(50);
  const m = got('can'); assert.strictEqual(m.length, 1);
  assert.deepStrictEqual(m[0], { title: '⚠ Geri çağırma: honda nc 750 x dct', body: 'NC750X: stator soketi · ⛔ Onarımdan önce sürmeyin uyarısı (ABD/Kanada) · Model yılın yazılı değil: motorun kapsamda olabilir, şasi numaranla yetkili servise sor.', url: '/#git/haber/yeni', tag: 'hb-yeni' });
  for (const u of ['ali', 'kapali', 'onaysiz', 'bos']) assert.strictEqual(got(u).length, 0, u + ' almaz');
  assert.strictEqual(P.checkHaber(at('12:05')), 0, 'ikinci kez gönderilmez');
  // tercih açılınca kapalı olan üye alır (kaydı olmayan tür açık sayılır)
  delete S.push.kapali.pr.geri; assert.strictEqual(P.checkHaber(at('12:10')), 1); assert.ok(S.hbs['yeni|kapali']);
  // aboneliği olmayan üye işaretlenmez (sonra abone olursa alır)
  S.data.uye.bos = { data: { marka: '', model: 'Honda NC750X 2025' } }; const subs = S.push.bos.subs; S.push.bos.subs = [];
  assert.strictEqual(P.checkHaber(at('12:15')), 0); assert.ok(!S.hbs['yeni|bos']);
  S.push.bos.subs = subs; await wait(10); sent.length = 0;
  assert.strictEqual(P.checkHaber(at('12:20')), 1); await wait(50);
  assert.strictEqual(got('bos')[0].title, '⚠ Geri çağırma: Honda NC750X 2025');
});

test('push: sürümü belirsiz (ek) eşleşme telefona gitmez, yalnız yıl eksik (yilYok) gider', async () => {
  process.env.PUSH_QUIET = 'off'; sent.length = 0;
  const items = [{ id: 'yamt', t: day(2), tur: 'geri', marka: 'Yamaha', baslik: 'Y-AMT', eslesme: [{ marka: 'Yamaha', model: ['mt 09 y amt'], yil: [2024, 2026] }, { marka: 'Yamaha', model: ['mt 09'], yil: [2024, 2026], ek: true }] }];
  const { S, P, got } = mk({ users: ['manuel', 'yamt', 'yilsiz'], items,
    uye: { manuel: { marka: 'Yamaha', model: 'MT-09', yil: '2025' }, yamt: { marka: 'Yamaha', model: 'MT-09 Y-AMT', yil: '2025' } }, reg: { yilsiz: { bike: 'Yamaha MT-09 Y-AMT' } } });
  assert.strictEqual(P.checkHaber(), 2);
  assert.deepStrictEqual(Object.keys(S.hbs).sort(), ['yamt|yamt', 'yamt|yilsiz']);
  await wait(50);
  assert.strictEqual(got('manuel').length, 0, 'ek: telefona gitmez');
  assert.ok(!/kapsamda olabilir/.test(got('yamt')[0].body), 'kesin');
  assert.match(got('yilsiz')[0].body, /motorun kapsamda olabilir, şasi numaranla yetkili servise sor/, 'yilYok gövdesi');
  assert.strictEqual(P.checkHaber(), 0, 'ek sonradan da gitmez');
});

test('push: gece 22:30–07:00 bekletilir; üye başına günde en çok 3', () => {
  process.env.PUSH_QUIET = 'on';
  const items = ['a', 'b', 'c', 'd', 'e'].map(x => it(x, day(1)));
  const { S, P } = mk({ users: ['can'], items, uye: { can: { marka: '', model: 'NC750X', yil: '2025' } } });
  assert.strictEqual(P.checkHaber(at('23:00')), 0, 'gece');
  assert.strictEqual(P.checkHaber(at('06:59')), 0, 'sabah 07:00 öncesi');
  assert.deepStrictEqual(S.hbs, {}, 'gece bir şey işaretlenmez');
  assert.strictEqual(P.checkHaber(at('07:05')), 3, 'sabah gider, günde en çok 3');
  assert.strictEqual(P.checkHaber(at('09:00')), 0, 'sınır doldu');
  for (const k of Object.keys(S.pushLim)) S.pushLim[k].d = '2000-01-01';   // ertesi gün
  assert.strictEqual(P.checkHaber(at('09:30')), 2); assert.strictEqual(Object.keys(S.hbs).length, 5);
});

test('push: gönderilen kayıtlar 30 gün sonra silinir', () => {
  process.env.PUSH_QUIET = 'off';
  const { S, P } = mk({ users: ['can'], items: [] });
  S.hbs = { 'x|can': Date.now() - 31 * 864e5, 'y|can': Date.now() - 864e5 };
  P.checkHaber(); assert.deepStrictEqual(Object.keys(S.hbs), ['y|can']);
});
