/*
 * Rememberry - speech-to-text worker.
 *
 * Runs OpenAI's multilingual Whisper (small) with Transformers.js and ONNX Runtime Web,
 * entirely in this browser. The model and runtime load from this site's own
 * vendor/ folder; remote model downloads are turned off, and the page's
 * Content Security Policy allows network requests only to this site.
 * The recording never leaves the device.
 *
 * Copyright (c) 2026 Rememberry contributors. MIT License.
 */
import { pipeline, env } from '../vendor/transformers/transformers.js';

var MODEL = 'whisper-small';
var CODE_RE = /^[a-z]{2,3}$/;

env.allowRemoteModels = false;
env.allowLocalModels = true;
// A site-relative path, not a full URL: Transformers.js treats full http(s) URLs as
// remote and would skip the local files.
env.localModelPath = new URL('../vendor/whisper/', import.meta.url).pathname;
env.useBrowserCache = false;
env.backends.onnx.wasm.wasmPaths = new URL('../vendor/ort/', import.meta.url).href;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.proxy = false;

var asr = null;

function load() {
  if (!asr) {
    asr = pipeline('automatic-speech-recognition', MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: function (p) {
        if (p && p.status === 'progress' && typeof p.progress === 'number') {
          self.postMessage({ type: 'progress', stage: 'model', percent: Math.round(p.progress) });
        }
      }
    });
    asr.catch(function () { asr = null; });
  }
  return asr;
}

self.onmessage = function (event) {
  var msg = event.data || {};
  if (msg.type !== 'transcribe' || !(msg.audio instanceof Float32Array)) return;
  var language = CODE_RE.test(msg.language || '') ? msg.language : 'en';
  var task = msg.task === 'translate' ? 'translate' : 'transcribe';
  load().then(function (run) {
    self.postMessage({ type: 'progress', stage: task, id: msg.id });
    return run(msg.audio, { chunk_length_s: 30, stride_length_s: 5, language: language, task: task });
  }).then(function (out) {
    var text = out && typeof out.text === 'string' ? out.text.trim() : '';
    self.postMessage({ type: 'result', id: msg.id, text: text });
  }).catch(function (err) {
    var message = err && err.message ? String(err.message) : String(err);
    self.postMessage({ type: 'error', id: msg.id, message: message.slice(0, 300) });
  });
};
