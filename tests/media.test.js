'use strict';
const test = require('node:test');
const assert = require('node:assert');
const media = require('../src/js/media.js');
const model = require('../src/js/model.js');
const scorm = require('../src/js/scorm.js');
const { readZip, playerAssets, sampleProject } = require('./helpers.js');

const pad = (head, n = 64) => { const b = new Uint8Array(n); b.set(head); return b; };
const ascii = s => Array.from(s, c => c.charCodeAt(0));
const SAMPLES = {
  png: pad([0x89, ...ascii('PNG\r\n\x1a\n')]),
  jpg: pad([0xFF, 0xD8, 0xFF, 0xE0]),
  gif: pad(ascii('GIF89a')),
  webp: pad([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP')]),
  wav: pad([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WAVE')]),
  mp3: pad(ascii('ID3')),
  ogg: pad(ascii('OggS')),
  m4a: pad([0, 0, 0, 0x20, ...ascii('ftypM4A ')])
};
const b64 = bytes => Buffer.from(bytes).toString('base64');

test('accepts the allowed picture and sound formats by content', () => {
  for (const [ext, bytes] of Object.entries(SAMPLES)) {
    const t = media.sniff(bytes);
    assert.ok(t, ext);
    assert.strictEqual(t.ext, ext);
  }
});

test('refuses SVG, HTML and script even when named like a picture', () => {
  for (const text of ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
                      '<!DOCTYPE html><script>alert(1)</script>', 'alert(1);//xxxxxxxxxxxxxxxx']) {
    const r = media.fromBytes(new TextEncoder().encode(text), 'image', 'cat.png');
    assert.strictEqual(r.ok, false);
  }
});

test('refuses the wrong kind and oversized files', () => {
  assert.strictEqual(media.fromBytes(SAMPLES.png, 'audio', 'x.mp3').ok, false);
  const big = new Uint8Array(media.LIMITS.imageBytes + 1); big.set(SAMPLES.png);
  assert.match(media.fromBytes(big, 'image', 'big.png').message, /too large/);
  const ok = media.fromBytes(SAMPLES.png, 'image', '../../etc/<cat>.png');
  assert.ok(ok.ok);
  assert.ok(!/[<>/]/.test(ok.asset.name));
});

function projectWithMedia() {
  const p = sampleProject(model);
  p.assets = { pic1: { data: b64(SAMPLES.png), name: 'map.png' }, snd1: { data: b64(SAMPLES.mp3), name: 'say.mp3' },
               unused: { data: b64(SAMPLES.gif) }, evil: { data: b64(new TextEncoder().encode('<svg onload=alert(1)>xxxxxxxxxxxxxxxxxxxxxxxx')) } };
  p.items[0].media = { front: { image: { asset: 'pic1', alt: 'Map of Idaho with Boise marked', decorative: false }, audio: null },
                       back: { image: null, audio: { asset: 'snd1', transcript: 'Boise.' } } };
  p.items[1].media = { prompt: { image: { asset: 'evil', alt: 'x' }, audio: null } };
  return p;
}

test('normalize drops unsafe and unused assets and their references', () => {
  const n = model.normalizeProject(projectWithMedia());
  assert.deepStrictEqual(Object.keys(n.assets).sort(), ['pic1', 'snd1']);
  assert.strictEqual(n.items[1].media.prompt.image, null);
  assert.strictEqual(n.assets.pic1.mime, 'image/png');
});

test('alt text and transcripts are required before export', () => {
  const p = projectWithMedia();
  p.items[0].media.front.image.alt = '';
  p.items[0].media.back.audio.transcript = '';
  const probs = model.itemProblems(model.normalizeProject(p).items[0]);
  assert.ok(probs.some(m => /alt text/.test(m)));
  assert.ok(probs.some(m => /transcript/.test(m)));
  p.items[0].media.front.image.decorative = true;
  assert.ok(!model.itemProblems(model.normalizeProject(p).items[0]).some(m => /alt text/.test(m)));
});

test('a flashcard side can be a picture or sound alone', () => {
  const p = projectWithMedia();
  p.items[0].front = ''; p.items[0].back = '';
  const probs = model.itemProblems(model.normalizeProject(p).items[0]);
  assert.ok(!probs.some(m => /empty/.test(m)), probs.join());
});

test('exported package carries the media files and references them by path', () => {
  const files = readZip(scorm.buildPackage(projectWithMedia(), playerAssets()).bytes);
  assert.ok(files['media/pic1.png'] !== undefined);
  assert.ok(files['media/snd1.mp3'] !== undefined);
  assert.ok(files['media/unused.gif'] === undefined);
  assert.ok(files['imsmanifest.xml'].includes('<file href="media/pic1.png"/>'));
  const data = files['activity.js'];
  assert.ok(data.includes('"src":"media/pic1.png"'));
  assert.ok(data.includes('"alt":"Map of Idaho with Boise marked"'));
  assert.ok(!data.includes(b64(SAMPLES.png)), 'no embedded base64 in the activity data');
  assert.ok(files['index.html'].includes("media-src 'self'"));
});

test('decorative pictures get empty alt text in the package', () => {
  const p = projectWithMedia();
  p.items[0].media.front.image.decorative = true;
  const data = readZip(scorm.buildPackage(p, playerAssets()).bytes)['activity.js'];
  assert.ok(data.includes('"alt":"","decorative":true'));
});
