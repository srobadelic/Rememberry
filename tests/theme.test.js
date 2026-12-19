'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const theme = require('../src/js/theme.js');
const model = require('../src/js/model.js');
const scorm = require('../src/js/scorm.js');
const { readZip, playerAssets, sampleProject } = require('./helpers.js');

function shippedConfig() {
  const sandbox = { window: {} };
  new Function('window', fs.readFileSync(path.join(__dirname, '..', 'src', 'rememberry.config.js'), 'utf8'))(sandbox.window);
  return sandbox.window.REMEMBERRY_CONFIG;
}

test('shipped config: neutral palette meets contrast checks and follows system appearance', () => {
  const c = theme.normalizeConfig(shippedConfig());
  assert.strictEqual(c.customColors.enabled, true);
  assert.strictEqual(c.customColors.colors.primary, "#263F50");
  assert.deepStrictEqual(theme.contrastWarnings(c.customColors.colors), []);
  assert.strictEqual(c.appearance.default, 'system');
  assert.strictEqual(c.appearance.allowUserChoice, true);
});

test('missing or broken config falls back to safe defaults', () => {
  for (const raw of [undefined, null, 'x', { appearance: { default: 'neon' } }]) {
    const c = theme.normalizeConfig(raw);
    assert.strictEqual(c.appearance.default, 'system');
    assert.strictEqual(c.customColors.enabled, false);
  }
});

test('only known names with #RRGGBB values are accepted', () => {
  const c = theme.normalizeConfig({ customColors: { enabled: true, colors: {
    primary: '#1f3a93', accent: 'red', link: '#123456;} body{display:none', evil: '#000000' } } });
  assert.deepStrictEqual(c.customColors.colors, { primary: '#1F3A93' });
  assert.deepStrictEqual(c.ignored.sort(), ['accent', 'evil', 'link']);
});

test('Default palette passes the contrast checks; a pale primary does not', () => {
  assert.deepStrictEqual(theme.contrastWarnings({}), []);
  const w = theme.contrastWarnings({ primary: '#9BD3FF' });
  assert.ok(w.some(x => /buttons and headers/.test(x)));
});

test('packages carry the server default appearance and only clean colors', () => {
  const files = readZip(scorm.buildPackage(sampleProject(model), playerAssets(), undefined,
    { mode: 'dark', colors: { primary: '#1F3A93', accent: 'url(javascript:alert(1))' } }).bytes);
  assert.ok(files['activity.js'].includes('window.RB_THEME = {"mode":"dark","colors":{"primary":"#1F3A93"}};'));
  assert.ok(files['index.html'].indexOf('theme.js') < files['index.html'].indexOf('player.js'));
  const def = readZip(scorm.buildPackage(sampleProject(model), playerAssets()).bytes);
  assert.ok(def['activity.js'].includes('window.RB_THEME = {"mode":"system","colors":{}};'));
});
