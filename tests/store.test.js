'use strict';
// Üyelik verisinin parça parça yazımı JSON.stringify ile birebir aynı metni üretmeli.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { writeJson, createStore } = require('../api/store');

test('parça parça yazım JSON.stringify ile aynı', () => {
  const S = { v: 1, users: { u1: { name: 'Ayşe Öğüt', x: undefined } }, emails: {}, sessions: { a: { exp: 1 } }, codes: {}, skip: undefined,
    data: { uye: { u1: { data: { ad: 'Şükrü 🏍️ "tırnak" \\ ters', n: [1, null, 'ğ'] }, t: 5 } }, bos: {}, dizi: [1, 2], fa: Object.fromEntries(Array.from({ length: 300 }, (_, i) => ['u' + i, { data: { items: [{ img: 'x'.repeat(5000) + i }] } }])) },
    push: { u1: { subs: [] } }, pushSeen: {} };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advst-')), f = path.join(dir, 'a.json');
  const fd = fs.openSync(f, 'w'); const n = writeJson(fd, S); fs.closeSync(fd);
  const txt = fs.readFileSync(f, 'utf8');
  assert.strictEqual(txt, JSON.stringify(S)); assert.strictEqual(n, Buffer.byteLength(txt));
});

test('depo açılışta dosya boyutunu bilir', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advst2-'));
  fs.writeFileSync(path.join(dir, 'uyelik.json'), JSON.stringify({ v: 1, users: {}, emails: {}, sessions: {}, codes: {}, data: { x: { y: { data: 'z'.repeat(300000) } } } }));
  const st = createStore(dir); assert.ok(st.sizeMB >= 0.2); st.S.users.u = { name: 'Ali' }; st.save(); st.flushNow();
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'uyelik.json'), 'utf8')).users.u, { name: 'Ali' });
});
