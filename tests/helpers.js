'use strict';
// Minimal ZIP reader for tests (STORE entries only, which is all we write).
const zip = require('../src/js/zip.js');

function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('No end of central directory');
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const files = {};
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) throw new Error('Bad central header');
    const crc = view.getUint32(p + 16, true);
    const size = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const offset = view.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLen));
    if (view.getUint32(offset, true) !== 0x04034b50) throw new Error('Bad local header');
    const lName = view.getUint16(offset + 26, true);
    const lExtra = view.getUint16(offset + 28, true);
    const start = offset + 30 + lName + lExtra;
    const data = bytes.subarray(start, start + size);
    if (zip.crc32(data) !== crc) throw new Error('CRC mismatch for ' + name);
    files[name] = new TextDecoder().decode(data);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

const fs = require('fs');
const path = require('path');
function playerAssets() {
  const dir = path.join(__dirname, '..', 'src', 'player');
  const files = {};
  for (const n of fs.readdirSync(path.join(dir, 'fonts'))) {
    files['fonts/' + n] = fs.readFileSync(path.join(dir, 'fonts', n)).toString('base64');
  }
  return {
    playerJs: fs.readFileSync(path.join(dir, 'player.js'), 'utf8'),
    playerCss: fs.readFileSync(path.join(dir, 'player.css'), 'utf8'),
    themeJs: fs.readFileSync(path.join(dir, '..', 'js', 'theme.js'), 'utf8'),
    files
  };
}

function sampleProject(model) {
  const p = model.newProject();
  p.title = 'Idaho <Geography> & "Rivers"';
  const fc = model.newItem('flashcard'); fc.front = 'Capital of Idaho'; fc.back = 'Boise';
  const mc = model.newItem('mc'); mc.prompt = 'Longest river in Idaho?';
  mc.choices = [{ text: 'Snake River', correct: true }, { text: 'Boise River', correct: false }, { text: '', correct: false }];
  const tf = model.newItem('tf'); tf.prompt = 'Idaho borders Canada.'; tf.answer = true;
  const multi = model.newItem('multi'); multi.prompt = 'Which are Idaho cities?';
  multi.choices = [{ text: 'Nampa', correct: true }, { text: 'Caldwell', correct: true }, { text: 'Reno', correct: false }];
  const fill = model.newItem('fill'); fill.prompt = 'Idaho became a state in ____.'; fill.answers = ['1890', ''];
  const match = model.newItem('match');
  match.pairs = [{ left: 'Boise', right: 'Ada County' }, { left: 'Caldwell', right: 'Canyon County' }, { left: '', right: '' }];
  p.items = [fc, mc, tf, multi, fill, match];
  return p;
}

module.exports = { readZip, playerAssets, sampleProject };
