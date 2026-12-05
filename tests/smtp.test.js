'use strict';
const test = require('node:test');
const assert = require('node:assert');
const net = require('node:net');
const { smtpSend } = require('../api/mail');

test('SMTP istemcisi: AUTH, UTF-8 konu, mesaj gövdesi', async () => {
  let got = { auth: null, data: '' };
  const srv = net.createServer(s => {
    let inData = false, buf = '';
    s.write('220 test ESMTP\r\n');
    s.on('data', d => {
      buf += d.toString();
      let i;
      while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (inData) { if (line === '.') { inData = false; s.write('250 OK kuyrukta\r\n'); } else got.data += line + '\n'; continue; }
        if (/^EHLO/.test(line)) s.write('250-test\r\n250 AUTH PLAIN\r\n');
        else if (/^AUTH PLAIN /.test(line)) { got.auth = Buffer.from(line.slice(11), 'base64').toString(); s.write('235 tamam\r\n'); }
        else if (/^MAIL FROM/.test(line)) s.write('250 ok\r\n');
        else if (/^RCPT TO/.test(line)) s.write('250 ok\r\n');
        else if (line === 'DATA') { inData = true; s.write('354 gönder\r\n'); }
        else if (line === 'QUIT') { s.write('221 güle güle\r\n'); s.end(); }
      }
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    await smtpSend({ host: '127.0.0.1', port: srv.address().port, user: 'u@x.com', pass: 'p', from: 'Adventure İzmir <u@x.com>', to: 'a@b.com', subject: 'Giriş kodun: 123456 ğüş', text: 'Kod 123456\n.nokta ile başlayan satır', html: '<b>123456</b>', requireTls: false });
    assert.strictEqual(got.auth, '\0u@x.com\0p');
    assert.match(got.data, /Subject: =\?UTF-8\?B\?/);
    const sub = /Subject: =\?UTF-8\?B\?([^?]+)\?=/.exec(got.data)[1];
    assert.strictEqual(Buffer.from(sub, 'base64').toString(), 'Giriş kodun: 123456 ğüş');
    assert.match(got.data, /From: =\?UTF-8\?B\?[^?]+\?= <u@x.com>/);
  } finally { srv.close(); }
});

test('SMTP: STARTTLS sunmayan sunucuya şifre gönderilmez', async () => {
  let auth = false;
  const srv = net.createServer(s => { s.write('220 x\r\n'); s.on('data', d => { const l = String(d); if (/^EHLO/.test(l)) s.write('250 AUTH PLAIN\r\n'); if (/^AUTH/.test(l)) auth = true; }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try {
    await assert.rejects(smtpSend({ host: '127.0.0.1', port: srv.address().port, user: 'u', pass: 'p', from: 'a@b.c', to: 'c@d.e', subject: 's', text: 't', timeout: 3000 }), /STARTTLS/);
    assert.strictEqual(auth, false);
  } finally { srv.close(); }
});
