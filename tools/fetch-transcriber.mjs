// Downloads the files that on-device transcription needs, and checks them.
//
//   npm run fetch-transcriber
//
// 1. ONNX Runtime Web's WebAssembly file, taken from the exact npm release that
//    Transformers.js 4.3.2 was built against. The npm tarball is checked against
//    its published sha512 integrity, and the extracted file against a SHA-256.
// 2. The multilingual Whisper small model (OpenAI, MIT License) in ONNX form,
//    from Hugging Face (Xenova/whisper-small). The first download pins the repository
//    commit and records each file's SHA-256 in tools/transcriber.lock.json.
//    Review and commit that file; later downloads must match it exactly.
//
// Nothing here runs in the browser. Files land in src/vendor/, which the
// editor loads from its own site.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const lockPath = join(root, 'tools/transcriber.lock.json');

const TRANSFORMERS = {
  tarball: 'https://registry.npmjs.org/@huggingface/transformers/-/transformers-4.3.2.tgz',
  integrity: 'sha512-V3+dqf3iWlRYJ9I9GreM3zGQd0lAXnnoPeddmkOQYWAEE4l/+Fi6p7tx/qVUJlKQgLXGim2W76rTOzz+eC0i7g==',
  member: 'package/dist/transformers.js',
  sha256: 'f9e04d8c2f7839e32b0b6cf8f63ae1d0e13b06b453fddffdb9a1f595a4c733b1',
  out: 'src/vendor/transformers/transformers.js'
};

const ORT = {
  tarball: 'https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.31.0-dev.20260914-8d85527a0.tgz',
  integrity: 'sha512-Iy7rtadoBgxS/LLvDr3QW38DB1PNXRnr0GJMcL0TAt7c9qjgVQl83UlGCVyeAnK2InpmW8Uc3PL8XIuqtDeF6g==',
  member: 'package/dist/ort-wasm-simd-threaded.asyncify.wasm',
  sha256: '49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082',
  out: 'src/vendor/ort/ort-wasm-simd-threaded.asyncify.wasm'
};

const MODEL = {
  repo: 'Xenova/whisper-small',
  dir: 'src/vendor/whisper/whisper-small',
  required: [
    'config.json', 'generation_config.json', 'preprocessor_config.json',
    'tokenizer.json', 'tokenizer_config.json',
    'onnx/encoder_model_quantized.onnx', 'onnx/decoder_model_merged_quantized.onnx'
  ],
  optional: ['special_tokens_map.json', 'added_tokens.json', 'normalizer.json', 'vocab.json', 'merges.txt']
};

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

async function get(url, { optional = false } = {}) {
  const res = await fetch(url, { redirect: 'follow' });
  if (optional && res.status === 404) return null;
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

function writeAtomic(rel, buf) {
  const target = join(root, rel);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target + '.part', buf);
  renameSync(target + '.part', target);
}

// Minimal tar reader: returns the bytes of one member.
function tarMember(tar, wanted) {
  let off = 0;
  while (off + 512 <= tar.length) {
    const name = tar.subarray(off, off + 100).toString('utf8').replace(/\0.*$/s, '');
    if (!name) break;
    const prefix = tar.subarray(off + 345, off + 500).toString('utf8').replace(/\0.*$/s, '');
    const size = parseInt(tar.subarray(off + 124, off + 136).toString('utf8').replace(/\0.*$/s, '').trim() || '0', 8);
    const full = prefix ? prefix + '/' + name : name;
    const start = off + 512;
    if (full === wanted) return tar.subarray(start, start + size);
    off = start + Math.ceil(size / 512) * 512;
  }
  throw new Error('Not found in tarball: ' + wanted);
}

async function fetchRuntime(asset, label) {
  if (existsSync(join(root, asset.out)) && sha256(readFileSync(join(root, asset.out))) === asset.sha256) {
    console.log(label + ': already present and verified.');
    return;
  }
  const tgz = await get(asset.tarball);
  const integrity = 'sha512-' + createHash('sha512').update(tgz).digest('base64');
  if (integrity !== asset.integrity) throw new Error(label + ': npm tarball integrity mismatch.');
  const bytes = tarMember(gunzipSync(tgz), asset.member);
  if (sha256(bytes) !== asset.sha256) throw new Error(label + ': downloaded file hash mismatch.');
  writeAtomic(asset.out, bytes);
  console.log(label + ': verified and saved.');
}

async function fetchModel() {
  let lock = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, 'utf8')) : null;
  if (lock && lock.model && lock.model.repo !== MODEL.repo) {
    console.log(`The lock file pins ${lock.model.repo}; this version uses ${MODEL.repo}. Pinning the new model.`);
    lock = null;
  }
  let revision = lock && lock.model && lock.model.revision;
  if (!revision) {
    const info = JSON.parse((await get(`https://huggingface.co/api/models/${MODEL.repo}`)).toString('utf8'));
    if (!/^[0-9a-f]{40}$/.test(info.sha || '')) throw new Error('Could not read the model repository commit.');
    revision = info.sha;
    console.log(`Pinning ${MODEL.repo} at commit ${revision}.`);
  }
  const files = {};
  for (const path of [...MODEL.required, ...MODEL.optional]) {
    const optional = MODEL.optional.includes(path);
    const known = lock && lock.model && lock.model.files ? lock.model.files[path] : undefined;
    if (lock && known === undefined && optional) continue; // not part of the pinned set
    const local = join(root, MODEL.dir, path);
    if (known && existsSync(local) && sha256(readFileSync(local)) === known) {
      files[path] = known;
      continue;
    }
    process.stdout.write(`Downloading ${path}... `);
    const buf = await get(`https://huggingface.co/${MODEL.repo}/resolve/${revision}/${path}`, { optional });
    if (!buf) { console.log('not in this model, skipped.'); continue; }
    const hash = sha256(buf);
    if (known && hash !== known) throw new Error(`${path} does not match tools/transcriber.lock.json. Refusing to continue.`);
    writeAtomic(join(MODEL.dir, path), buf);
    files[path] = hash;
    console.log(`${(buf.length / 1048576).toFixed(1)} MB, ok.`);
  }
  if (!lock) {
    if (existsSync(join(root, 'src/vendor/whisper/whisper-base.en'))) {
      console.log('The old English-only model in src/vendor/whisper/whisper-base.en is no longer used; you can delete that folder.');
    }
    writeFileSync(lockPath, JSON.stringify({
      note: 'Recorded on first download. Review, then commit this file; later downloads must match it.',
      runtime: { tarball: ORT.tarball, integrity: ORT.integrity, file: ORT.member, sha256: ORT.sha256 },
      model: { repo: MODEL.repo, revision, files }
    }, null, 2) + '\n');
    console.log('\nWrote tools/transcriber.lock.json. Review it and commit it with the project.');
  } else {
    console.log('\nAll model files match tools/transcriber.lock.json.');
  }
}

try {
  await fetchRuntime(TRANSFORMERS, "Transformers.js");
  await fetchRuntime(ORT, "ONNX Runtime WebAssembly");
  await fetchModel();
  console.log('\nOn-device transcription is ready. Reload the editor.');
} catch (err) {
  console.error('\n' + err.message);
  process.exit(1);
}
