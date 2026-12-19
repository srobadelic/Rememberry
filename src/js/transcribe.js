/*
 * Rememberry - draft a transcript on this device.
 *
 * Decodes a sound file in the browser, resamples it to 16 kHz mono, and hands
 * it to a Web Worker that runs Whisper locally (js/transcribe-worker.js).
 * Nothing is uploaded. The result is only a draft: the editor marks it as
 * automatic, and export stays blocked until the author confirms it.
 *
 * Copyright (c) 2026 Rememberry contributors. MIT License.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Rememberry = root.Rememberry || {};
    root.Rememberry.transcribe = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SAMPLE_RATE = 16000;
  var MAX_SECONDS = 600;
  var WORKER_URL = 'js/transcribe-worker.js';

  var worker = null;
  var nextId = 1;
  var pending = {};

  function supported() {
    return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' &&
      (typeof AudioContext !== 'undefined' || typeof webkitAudioContext !== 'undefined');
  }

  function getWorker() {
    if (worker) return worker;
    worker = new Worker(WORKER_URL, { type: 'module' });
    worker.onmessage = function (e) {
      var m = e.data || {};
      if (m.type === 'progress') {
        Object.keys(pending).forEach(function (id) {
          var p = pending[id];
          if (p.onProgress) p.onProgress(m);
        });
        return;
      }
      var job = pending[m.id];
      if (!job) return;
      delete pending[m.id];
      if (m.type === 'result') job.resolve(m.text);
      else job.reject(new Error(m.message || 'Transcription failed.'));
    };
    worker.onerror = function (e) {
      if (e && e.preventDefault) e.preventDefault();
      var err = new Error('The speech model could not start.');
      Object.keys(pending).forEach(function (id) { pending[id].reject(err); });
      pending = {};
      worker.terminate();
      worker = null;
    };
    return worker;
  }

  /** Decodes audio bytes to 16 kHz mono samples. */
  function decode(bytes) {
    var Ctx = typeof AudioContext !== 'undefined' ? AudioContext : webkitAudioContext;
    var ctx = new Ctx();
    var copy = bytes.slice().buffer;
    return ctx.decodeAudioData(copy).then(function (buffer) {
      ctx.close();
      if (buffer.duration > MAX_SECONDS) {
        throw new Error('Automatic transcripts are limited to ' + (MAX_SECONDS / 60) + ' minutes of sound.');
      }
      var frames = Math.max(1, Math.ceil(buffer.duration * SAMPLE_RATE));
      var off = new OfflineAudioContext(1, frames, SAMPLE_RATE);
      var src = off.createBufferSource();
      src.buffer = buffer;
      src.connect(off.destination);
      src.start();
      return off.startRendering();
    }, function () {
      ctx.close();
      throw new Error('This browser could not read that sound file.');
    }).then(function (rendered) {
      return new Float32Array(rendered.getChannelData(0));
    });
  }

  /**
   * Resolves to the draft transcript text.
   * onProgress receives { stage: 'decode' | 'model' | 'transcribe' | 'translate', percent? }.
   * opts: { language: Whisper code (default 'en'), task: 'transcribe' | 'translate' }.
   */
  function transcribe(bytes, onProgress, opts) {
    opts = opts || {};
    if (!supported()) return Promise.reject(new Error('This browser cannot draft transcripts.'));
    if (onProgress) onProgress({ stage: 'decode' });
    return decode(bytes).then(function (samples) {
      return new Promise(function (resolve, reject) {
        var id = nextId++;
        pending[id] = { resolve: resolve, reject: reject, onProgress: onProgress };
        getWorker().postMessage({
          type: 'transcribe', id: id, audio: samples,
          language: opts.language || 'en', task: opts.task === 'translate' ? 'translate' : 'transcribe'
        }, [samples.buffer]);
      });
    });
  }

  return { supported: supported, transcribe: transcribe, SAMPLE_RATE: SAMPLE_RATE, MAX_SECONDS: MAX_SECONDS };
});
