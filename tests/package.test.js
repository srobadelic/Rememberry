'use strict';
const test = require('node:test');
const assert = require('node:assert');
const model = require('../src/js/model.js');
const zip = require('../src/js/zip.js');
const scorm = require('../src/js/scorm.js');
const importer = require('../src/js/import.js');
const { readZip, playerAssets, sampleProject } = require('./helpers.js');

test('crc32 matches known value', () => {
  assert.strictEqual(zip.crc32(new TextEncoder().encode('The quick brown fox jumps over the lazy dog')), 0x414FA339);
});

test('zip rejects unsafe names', () => {
  assert.throws(() => zip.createZip([{ name: '../evil', data: 'x' }]), /Unsafe/);
  assert.throws(() => zip.createZip([{ name: '/abs', data: 'x' }]), /Unsafe/);
  assert.throws(() => zip.createZip([{ name: 'a', data: 'x' }, { name: 'a', data: 'y' }]), /Duplicate/);
});

test('package contains the expected files and reads back intact', () => {
  const pkg = scorm.buildPackage(sampleProject(model), playerAssets());
  const files = readZip(pkg.bytes);
  assert.deepStrictEqual(Object.keys(files).sort(),
    ['activity.js', 'boot.js', 'fonts/OFL.txt', 'fonts/archivo-300.woff2', 'fonts/archivo-500.woff2', 'fonts/archivo-900.woff2',
     'imsmanifest.xml', 'index.html', 'player.css', 'player.js', 'theme.js']);
  assert.ok(files['imsmanifest.xml'].includes('<file href="fonts/archivo-900.woff2"/>'));
  assert.ok(files['fonts/OFL.txt'].includes('SIL Open Font License'));
  assert.match(pkg.fileName, /^idaho-geography-rivers-scorm12\.zip$/);
});

test('manifest is SCORM 1.2 and escapes the title', () => {
  const files = readZip(scorm.buildPackage(sampleProject(model), playerAssets()).bytes);
  const m = files['imsmanifest.xml'];
  assert.match(m, /<schemaversion>1\.2<\/schemaversion>/);
  assert.match(m, /adlcp:scormtype="sco" href="index.html"/);
  assert.ok(m.includes('Idaho &lt;Geography&gt; &amp; &quot;Rivers&quot;'));
  assert.ok(!m.includes('<Geography>'));
  assert.ok(!m.includes('masteryscore'), 'practice mode has no mastery score');
});

test('graded mode sets the mastery score', () => {
  const p = sampleProject(model);
  p.settings.mode = 'graded'; p.settings.passingScore = 70;
  const m = readZip(scorm.buildPackage(p, playerAssets()).bytes)['imsmanifest.xml'];
  assert.match(m, /<adlcp:masteryscore>70<\/adlcp:masteryscore>/);
});

test('index.html has a CSP that blocks network access and has no inline script', () => {
  const html = readZip(scorm.buildPackage(sampleProject(model), playerAssets()).bytes)['index.html'];
  assert.ok(html.includes("connect-src 'none'"));
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'no inline script blocks');
  assert.ok(!/\son[a-z]+=/i.test(html), 'no inline event handlers');
  assert.ok(!/\sstyle=/i.test(html), 'no inline styles');
});

test('activity data cannot break out of its script file', () => {
  const p = sampleProject(model);
  p.items[0].front = '</script><script>alert(1)</script>\u2028';
  const data = readZip(scorm.buildPackage(p, playerAssets()).bytes)['activity.js'];
  assert.ok(!data.includes('</script>'));
  assert.ok(!data.includes('<'));
  assert.ok(!data.includes('\u2028'));
  const sandbox = {};
  new Function('window', data)(sandbox); // the file only assigns data
  assert.strictEqual(sandbox.RB_ACTIVITY.items[0].front, '</script><script>alert(1)</script>\u2028'.trim());
});

test('export is blocked with a list of problems for unfinished work', () => {
  const p = model.newProject();
  p.items = [model.newItem('mc')];
  try {
    scorm.buildPackage(p, playerAssets());
    assert.fail('should have thrown');
  } catch (e) {
    assert.ok(e.problems.length >= 2);
  }
});

test('text import splits on tab, :: and |, and reports skipped lines', () => {
  const r = importer.parseFlashcards('Boise\tCapital\nSnake::River\nA | B\nno separator\n\n\tempty front', 100);
  assert.deepStrictEqual(r.items.map(i => [i.front, i.back]), [['Boise', 'Capital'], ['Snake', 'River'], ['A', 'B']]);
  assert.deepStrictEqual(r.skipped, [4, 6]);
  assert.strictEqual(importer.parseFlashcards('a\tb\nc\td', 1).items.length, 1);
});
