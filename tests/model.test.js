'use strict';
const test = require('node:test');
const assert = require('node:assert');
const model = require('../src/js/model.js');
const { sampleProject } = require('./helpers.js');

test('normalizeProject keeps only known fields', () => {
  const raw = model.newProject();
  raw.evil = '<img src=x onerror=alert(1)>';
  raw.settings.extra = 1;
  raw.items = [{ type: 'flashcard', front: 'a', back: 'b', onload: 'x', __proto__: { polluted: true } }];
  const p = model.normalizeProject(raw);
  assert.strictEqual(p.evil, undefined);
  assert.strictEqual(p.settings.extra, undefined);
  assert.deepStrictEqual(Object.keys(p.items[0]).sort(), ['back', 'explanation', 'front', 'id', 'media', 'type']);
});

test('rejects files that are not Rememberry projects', () => {
  assert.throws(() => model.parseProjectText('{"items":[]}'), /not a Rememberry project/);
  assert.throws(() => model.parseProjectText('not json'), /not valid/);
  assert.throws(() => model.parseProjectText('[]'), /not a Rememberry project/);
  const newer = JSON.stringify({ format: model.FORMAT, version: 99, items: [] });
  assert.throws(() => model.parseProjectText(newer), /newer version/);
});

test('strips control and bidi-override characters, caps length', () => {
  assert.strictEqual(model.cleanText('a\u0000b\u202Ec\u0007', 100), 'abc');
  assert.strictEqual(model.cleanText('line1\r\nline2', 100), 'line1\nline2');
  assert.strictEqual(model.cleanText('x'.repeat(5000), 10).length, 10);
});

test('drops unknown item types and caps item count', () => {
  const raw = model.newProject();
  raw.items = [{ type: 'script', front: 'x' }];
  for (let i = 0; i < 600; i++) raw.items.push({ type: 'tf', prompt: 'p' + i });
  const p = model.normalizeProject(raw);
  assert.strictEqual(p.items.every(i => i.type === 'tf'), true);
  assert.ok(p.items.length <= model.LIMITS.items);
});

test('duplicate and malformed ids are replaced', () => {
  const raw = model.newProject();
  raw.items = [{ id: 'same', type: 'tf', prompt: 'a' }, { id: 'same', type: 'tf', prompt: 'b' }, { id: '"><x', type: 'tf', prompt: 'c' }];
  const ids = model.normalizeProject(raw).items.map(i => i.id);
  assert.strictEqual(new Set(ids).size, 3);
  ids.forEach(id => assert.match(id, /^[A-Za-z0-9_-]+$/));
});

test('settings are coerced into range', () => {
  const raw = model.newProject();
  raw.settings = { mode: 'admin', passingScore: 500, shuffleItems: 'yes' };
  const p = model.normalizeProject(raw);
  assert.strictEqual(p.settings.mode, 'practice');
  assert.strictEqual(p.settings.passingScore, 100);
  assert.strictEqual(p.settings.shuffleItems, false);
});

test('sample project has no problems', () => {
  assert.deepStrictEqual(model.projectProblems(model.normalizeProject(sampleProject(model))), []);
});

test('itemProblems catches incomplete items', () => {
  const mc = model.newItem('mc');
  mc.prompt = 'Q';
  mc.choices = [{ text: 'A', correct: true }, { text: 'B', correct: true }];
  assert.ok(model.itemProblems(mc).some(m => /exactly one/.test(m)));
  const match = model.newItem('match');
  match.pairs = [{ left: 'a', right: 'x' }, { left: 'b', right: 'X' }];
  assert.ok(model.itemProblems(match).some(m => /same answer/.test(m)));
  assert.ok(model.itemProblems(model.newItem('flashcard')).length === 2);
});

test('toActivity drops empty choices, answers and pairs', () => {
  const a = model.toActivity(sampleProject(model));
  assert.strictEqual(a.items[1].choices.length, 2);
  assert.deepStrictEqual(a.items[4].answers, ['1890']);
  assert.strictEqual(a.items[5].pairs.length, 2);
});

test('round trip through serialize and parse', () => {
  const p = model.normalizeProject(sampleProject(model));
  assert.deepStrictEqual(model.parseProjectText(model.serializeProject(p)), p);
});
