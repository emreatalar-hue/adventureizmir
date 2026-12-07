'use strict';
const test = require('node:test');
const assert = require('node:assert');
const ig = require('../updater/instagram');
test('Instagram: açıklama kısaltma ve tarih', () => {
  assert.strictEqual(ig.shortCap('#motosiklet\nBozdağ zirvesinde kar 🏔 @biri #adv'), 'Bozdağ zirvesinde kar 🏔');
  assert.ok(ig.shortCap('a'.repeat(120)).length <= 71);
  const d = ig.trDate(Date.UTC(2026, 11, 6, 22, 30) / 1000);
  assert.strictEqual(d.iso, '2026-12-07'); assert.strictEqual(d.tr, '7 Aralık 2026');
});
