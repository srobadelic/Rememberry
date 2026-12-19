'use strict';
// Static checks that keep risky patterns out of the code base.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(d =>
    d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]);
}
const files = walk(SRC).filter(f => !f.includes(path.sep + 'vendor' + path.sep));
const handWrittenJs = files.filter(f => f.endsWith('.js') && !f.endsWith('player-assets.js'));
const html = files.filter(f => f.endsWith('.html'));

const BANNED_JS = [
  [/\.innerHTML\b/, 'innerHTML'],
  [/\.outerHTML\b/, 'outerHTML'],
  [/insertAdjacentHTML/, 'insertAdjacentHTML'],
  [/document\.write/, 'document.write'],
  [/\beval\s*\(/, 'eval'],
  [/new\s+Function\b/, 'new Function'],
  [/setTimeout\s*\(\s*['"`]/, 'string setTimeout'],
  [/\bfetch\s*\(/, 'fetch'],
  [/XMLHttpRequest/, 'XMLHttpRequest'],
  [/sendBeacon/, 'sendBeacon'],
  [/WebSocket/, 'WebSocket'],
  [/EventSource/, 'EventSource'],
  [/\bimport\s*\(/, 'dynamic import'],
  [/student_(name|id)/, 'learner name or ID'],
  [/setAttribute\(\s*['"]style['"]/, 'inline style attribute'],
  [/https?:\/\//, 'hard-coded URL']
];

for (const f of handWrittenJs) {
  test('no risky patterns in ' + path.relative(SRC, f), () => {
    // Strip the license and comment lines before checking for URLs.
    const code = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    for (const [re, label] of BANNED_JS) {
      if (label === 'hard-coded URL' && f.endsWith('scorm.js')) continue; // XML namespace URIs in the manifest
      assert.ok(!re.test(code), label + ' found in ' + path.relative(SRC, f));
    }
  });
}

for (const f of html) {
  test('HTML hygiene in ' + path.relative(SRC, f), () => {
    const text = fs.readFileSync(f, 'utf8');
    assert.ok(/http-equiv="Content-Security-Policy"/.test(text), 'has a CSP');
    assert.ok(!/'unsafe-inline'|'unsafe-eval'/.test(text), 'CSP has no unsafe-* sources');
    assert.ok(/font-src 'self'/.test(text), "CSP allows the bundled Archivo fonts (font-src 'self')");
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(text), 'no inline script blocks');
    assert.ok(!/\son[a-z]+\s*=/i.test(text), 'no inline event handlers');
    assert.ok(!/\sstyle\s*=/i.test(text), 'no inline styles');
    assert.ok(!/(src|href)="(https?:)?\/\//i.test(text), 'no third-party resources');
  });
}

test('player-assets.js matches the player source', () => {
  global.self = {};
  require('../src/js/player-assets.js');
  const a = global.self.Rememberry.playerAssets;
  assert.strictEqual(a.playerJs, fs.readFileSync(path.join(SRC, 'player/player.js'), 'utf8'));
  assert.strictEqual(a.playerCss, fs.readFileSync(path.join(SRC, 'player/player.css'), 'utf8'));
  delete global.self;
});

test('vendored files match their recorded SHA-256', () => {
  const crypto = require('crypto');
  const table = fs.readFileSync(path.join(SRC, 'vendor', 'README.md'), 'utf8');
  const rows = [...table.matchAll(/^\| `([^`]+)` .*\| `([0-9a-f]{64})` \|$/gm)];
  assert.ok(rows.length >= 3);
  for (const [, rel, hash] of rows) {
    const file = path.join(SRC, 'vendor', rel);
    if (!fs.existsSync(file) && (rel.endsWith('.wasm') || rel === 'transformers/transformers.js')) continue; // fetched separately
    assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), hash, rel);
  }
  const lockPath = path.join(__dirname, '..', 'tools', 'transcriber.lock.json');
  if (fs.existsSync(lockPath)) {
    const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
    for (const [rel, hash] of Object.entries(lock.model.files)) {
      const file = path.join(SRC, 'vendor', 'whisper', lock.model.repo.split('/')[1], rel);
      if (fs.existsSync(file)) assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), hash, rel);
    }
  }
});

test('only the editor may compile WebAssembly or connect, and only to its own site', () => {
  for (const f of html) {
    const csp = fs.readFileSync(f, 'utf8').match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
    assert.ok(!/https?:|\*/.test(csp), 'no hosts or wildcards in ' + path.basename(f));
    if (path.basename(f) !== 'index.html') {
      assert.ok(!/wasm-unsafe-eval/.test(csp), path.basename(f));
      assert.ok(/connect-src 'none'/.test(csp), path.basename(f));
    }
  }
  const worker = fs.readFileSync(path.join(SRC, 'js', 'transcribe-worker.js'), 'utf8');
  assert.ok(/env\.allowRemoteModels = false;/.test(worker), 'remote model downloads stay off');
  assert.ok(/env\.useBrowserCache = false;/.test(worker));
});

test('no third-party dependencies', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.strictEqual(pkg.dependencies, undefined);
  assert.strictEqual(pkg.devDependencies, undefined);
});
