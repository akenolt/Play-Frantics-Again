// The way from the relay's start to a phone that knows where to go: the settings, the invitation and the QR code.

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { readInvitation, writeInvitation } from '../relay/invitation.ts';
import { drawQrCode } from '../relay/qr.ts';
import { readAddress, readSettings, writeSettings } from '../relay/settings.ts';
import { readQrCode } from './qr-reader.mjs';

const INVITATION = { version: 0xfbff, address: '192.0.2.250', port: 7700, password: '00112233445566778899aabbccddeeff', fingerprint: '0fbe'.repeat(16) };

test('an invitation fits into a link, and comes out as it went in', () => {
  const text = writeInvitation(INVITATION);
  assert.match(text, /^[A-Za-z0-9_-]{75}$/);
  assert.match(text, /[-_]/, 'this one needs the letters that differ from the usual Base64');
  assert.deepEqual(readInvitation(text), INVITATION);
  assert.deepEqual(readInvitation(new URL(`https://play.example.com/#${text}`).hash.slice(1)), INVITATION);
  const smallest = { version: 0, address: '0.0.0.0', port: 1, password: '0'.repeat(32), fingerprint: '0'.repeat(64) };
  assert.deepEqual(readInvitation(writeInvitation(smallest)), smallest);
});

test('anything else is no invitation', () => {
  const text = writeInvitation(INVITATION);
  for (const wrong of ['', 'join', text.slice(1), `${text}A`, `${text.slice(1)}=`, `${text.slice(1)}/`, `${text.slice(1)}é`]) assert.equal(readInvitation(wrong), null, wrong);
});

test('a phone can read the QR code, and it fits into a terminal', () => {
  const links = [`https://play.example.com/frantics#${writeInvitation(INVITATION)}`, `https://a-longer-name.some-domain.example.org/frantics/#${writeInvitation(INVITATION)}`, 'http://192.0.2.10', 'http://192.0.2.10:8080'];
  for (const link of links) {
    const code = drawQrCode(link);
    assert.equal(readQrCode(code), link);
    const lines = code.split('\n');
    assert.ok(lines.length <= 23 && lines[0].match(/ +/)[0].length <= 80, `${lines.length} lines for ${link}`);
  }
});

test('the relay remembers its settings', () => {
  const folder = mkdtempSync(join(tmpdir(), 'frantics-'));
  const file = join(folder, 'settings.json');
  assert.equal(readSettings(file), null);
  const settings = { page: 'https://play.example.com/', password: INVITATION.password, certificate: 'c', key: 'k' };
  writeSettings(file, settings);
  assert.deepEqual(readSettings(file), settings);
  writeSettings(file, { ...settings, page: null });
  assert.deepEqual(readSettings(file), { ...settings, page: null }, 'phones get the public page');
  writeSettings(file, settings);
  for (const broken of ['', '{}', readFileSync(file, 'utf8').replace(INVITATION.password, 'x'), JSON.stringify({ ...settings, page: 'x' })]) {
    writeFileSync(file, broken);
    assert.throws(() => readSettings(file), /I can't use .*settings\.json: .* Delete the file/s);
  }
  rmSync(folder, { recursive: true });
});

test('checks the address of the page', () => {
  assert.equal(readAddress('https://play.example.com'), 'https://play.example.com/');
  assert.equal(readAddress('https://play.example.com/frantics'), 'https://play.example.com/frantics');
  for (const wrong of ['play.example.com', 'https://', 'file:///index.html', 'https://play.example.com/#x', '']) assert.throws(() => readAddress(wrong), /isn't the address of a page/, wrong);
});
