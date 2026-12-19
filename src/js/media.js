/*
 * Rememberry - media checks for pictures and sound.
 *
 * A file's type is decided from its first bytes, never from its name or the
 * type the browser reports, so an SVG, HTML page or script renamed to .png
 * is refused. Only formats that cannot carry script are accepted.
 *
 * Copyright (c) 2026 Rememberry contributors. MIT License.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Rememberry = root.Rememberry || {};
    root.Rememberry.media = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var LIMITS = Object.freeze({
    imageBytes: 2 * 1024 * 1024,
    audioBytes: 8 * 1024 * 1024,
    totalBytes: 40 * 1024 * 1024,
    assets: 200,
    alt: 300,
    transcript: 5000
  });

  var ACCEPT = Object.freeze({
    image: 'image/png,image/jpeg,image/gif,image/webp,.png,.jpg,.jpeg,.gif,.webp',
    audio: 'audio/mpeg,audio/wav,audio/x-wav,audio/ogg,audio/mp4,audio/x-m4a,.mp3,.wav,.ogg,.m4a'
  });

  function at(b, i, str) {
    for (var k = 0; k < str.length; k++) if (b[i + k] !== str.charCodeAt(k)) return false;
    return true;
  }

  /** Returns { kind, mime, ext } from a file's first bytes, or null if not allowed. */
  function sniff(b) {
    if (!b || b.length < 12) return null;
    if (b[0] === 0x89 && at(b, 1, 'PNG\r\n\u001a\n')) return { kind: 'image', mime: 'image/png', ext: 'png' };
    if (b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return { kind: 'image', mime: 'image/jpeg', ext: 'jpg' };
    if (at(b, 0, 'GIF87a') || at(b, 0, 'GIF89a')) return { kind: 'image', mime: 'image/gif', ext: 'gif' };
    if (at(b, 0, 'RIFF') && at(b, 8, 'WEBP')) return { kind: 'image', mime: 'image/webp', ext: 'webp' };
    if (at(b, 0, 'RIFF') && at(b, 8, 'WAVE')) return { kind: 'audio', mime: 'audio/wav', ext: 'wav' };
    if (at(b, 0, 'OggS')) return { kind: 'audio', mime: 'audio/ogg', ext: 'ogg' };
    if (at(b, 0, 'ID3') || (b[0] === 0xFF && (b[1] & 0xE0) === 0xE0)) return { kind: 'audio', mime: 'audio/mpeg', ext: 'mp3' };
    if (at(b, 4, 'ftyp') && (at(b, 8, 'M4A ') || at(b, 8, 'mp42') || at(b, 8, 'isom') || at(b, 8, 'M4B '))) {
      return { kind: 'audio', mime: 'audio/mp4', ext: 'm4a' };
    }
    return null;
  }

  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  var B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

  function bytesToBase64(bytes) {
    if (typeof Buffer !== 'undefined' && typeof window === 'undefined') return Buffer.from(bytes).toString('base64');
    var out = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      out += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(out);
  }

  function base64ToBytes(b64) {
    if (typeof Buffer !== 'undefined' && typeof window === 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function byteLength(b64) {
    var pad = b64.slice(-2) === '==' ? 2 : (b64.slice(-1) === '=' ? 1 : 0);
    return Math.floor(b64.length * 3 / 4) - pad;
  }

  function sizeLimit(kind) { return kind === 'image' ? LIMITS.imageBytes : LIMITS.audioBytes; }

  /**
   * Checks raw bytes from a file the user chose.
   * Returns { ok: true, asset } or { ok: false, message }.
   */
  function fromBytes(bytes, wantKind, fileName) {
    var t = sniff(bytes);
    if (!t || t.kind !== wantKind) {
      return { ok: false, message: wantKind === 'image'
        ? 'Choose a PNG, JPEG, GIF or WebP picture. Other formats, including SVG, are not accepted.'
        : 'Choose an MP3, WAV, OGG or M4A sound file.' };
    }
    if (bytes.length > sizeLimit(t.kind)) {
      return { ok: false, message: 'That file is too large. The limit is ' + Math.round(sizeLimit(t.kind) / 1048576) + ' MB.' };
    }
    return { ok: true, asset: { kind: t.kind, mime: t.mime, ext: t.ext, name: cleanName(fileName), data: bytesToBase64(bytes) } };
  }

  function cleanName(name) {
    var s = typeof name === 'string' ? name : '';
    s = s.replace(/[^\w .()-]/g, '').trim().slice(0, 80);
    return s;
  }

  /** Normalizes a stored asset from a project file; returns null if it fails any check. */
  function normalizeAsset(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.data !== 'string') return null;
    var data = raw.data;
    if (data.length < 16 || !B64_RE.test(data) || data.length % 4 !== 0) return null;
    var t = sniff(base64ToBytes(data.slice(0, 64)));
    if (!t) return null;
    if (byteLength(data) > sizeLimit(t.kind)) return null;
    return { kind: t.kind, mime: t.mime, ext: t.ext, name: cleanName(raw.name), data: data };
  }

  return {
    LIMITS: LIMITS,
    ACCEPT: ACCEPT,
    sniff: sniff,
    fromBytes: fromBytes,
    normalizeAsset: normalizeAsset,
    bytesToBase64: bytesToBase64,
    base64ToBytes: base64ToBytes,
    byteLength: byteLength
  };
});
