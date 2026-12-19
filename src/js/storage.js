/*
 * Rememberry - browser draft storage.
 *
 * The draft (including pictures and sound) lives in this browser's IndexedDB
 * under a Rememberry database only. Faculty can turn the draft off (for shared
 * or lab computers) and clear it at any time. Every read goes back through
 * model.normalizeProject, so a tampered or old draft is checked like any other
 * input. The small on/off preference is kept in localStorage.
 *
 * Copyright (c) 2026 Rememberry contributors. MIT License.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./model.js'));
  } else {
    root.Rememberry = root.Rememberry || {};
    root.Rememberry.storage = factory(root.Rememberry.model);
  }
})(typeof self !== 'undefined' ? self : this, function (model) {
  'use strict';

  var DB_NAME = 'rememberry';
  var STORE = 'drafts';
  var DRAFT_ID = 'current';
  var PREFS_KEY = 'rememberry:prefs:v1';
  var OLD_DRAFT_KEY = 'rememberry:draft:v1'; // version 0.1.0 kept the draft in localStorage

  function local() {
    try {
      var s = (typeof localStorage !== 'undefined') ? localStorage : null;
      if (!s) return null;
      s.setItem('rememberry:probe', '1');
      s.removeItem('rememberry:probe');
      return s;
    } catch (e) {
      return null;
    }
  }

  function available() {
    try { return typeof indexedDB !== 'undefined' && indexedDB !== null; } catch (e) { return false; }
  }

  var dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise(function (resolve, reject) {
        var req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
        req.onsuccess = function () { resolve(req.result); };
        req.onerror = function () { reject(req.error); };
        req.onblocked = function () { reject(new Error('Draft storage is blocked.')); };
      });
      dbPromise.catch(function () { dbPromise = null; });
    }
    return dbPromise;
  }

  function run(mode, fn) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction(STORE, mode);
        var result;
        var req = fn(tx.objectStore(STORE));
        if (req) req.onsuccess = function () { result = req.result; };
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error); };
        tx.onabort = function () { reject(tx.error || new Error('Draft storage failed.')); };
      });
    });
  }

  function loadPrefs() {
    var s = local();
    var prefs = { autosave: true, appearance: null };
    if (!s) return prefs;
    try {
      var raw = JSON.parse(s.getItem(PREFS_KEY) || '{}');
      if (raw && typeof raw.autosave === 'boolean') prefs.autosave = raw.autosave;
      if (raw && ['system', 'light', 'dark'].indexOf(raw.appearance) >= 0) prefs.appearance = raw.appearance;
    } catch (e) { /* ignore bad prefs */ }
    return prefs;
  }

  function savePrefs(prefs) {
    var s = local();
    if (!s) return false;
    try {
      var out = { autosave: prefs.autosave === true };
      if (['system', 'light', 'dark'].indexOf(prefs.appearance) >= 0) out.appearance = prefs.appearance;
      s.setItem(PREFS_KEY, JSON.stringify(out));
      return true;
    } catch (e) { return false; }
  }

  /** Resolves to a normalized project, or null. Moves an old localStorage draft across once. */
  function loadDraft() {
    if (!available()) return Promise.resolve(null);
    var s = local();
    var old = null;
    if (s) {
      try { old = s.getItem(OLD_DRAFT_KEY); s.removeItem(OLD_DRAFT_KEY); } catch (e) { old = null; }
    }
    return run('readonly', function (st) { return st.get(DRAFT_ID); }).then(function (text) {
      var source = typeof text === 'string' ? text : old;
      if (!source) return null;
      try { return model.parseProjectText(source); } catch (e) { return null; }
    }).catch(function () { return null; });
  }

  /** Resolves to true when saved. */
  function saveDraft(project) {
    if (!available()) return Promise.resolve(false);
    var text;
    try { text = model.serializeProject(project); } catch (e) { return Promise.resolve(false); }
    return run('readwrite', function (st) { return st.put(text, DRAFT_ID); })
      .then(function () { return true; })
      .catch(function () { return false; });
  }

  function clearDraft() {
    var s = local();
    if (s) { try { s.removeItem(OLD_DRAFT_KEY); } catch (e) { /* ignore */ } }
    if (!available()) return Promise.resolve();
    return run('readwrite', function (st) { return st.delete(DRAFT_ID); }).catch(function () {});
  }

  return {
    DB_NAME: DB_NAME,
    PREFS_KEY: PREFS_KEY,
    available: available,
    loadPrefs: loadPrefs,
    savePrefs: savePrefs,
    loadDraft: loadDraft,
    saveDraft: saveDraft,
    clearDraft: clearDraft
  };
});
