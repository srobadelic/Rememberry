/*
 * Rememberry - project model, normalization and validation.
 *
 * Every piece of data that enters the app (a loaded project file, pasted
 * text, the browser draft) passes through normalizeProject() before it is
 * used. Normalization keeps only known fields, coerces types, strips control
 * characters and caps sizes, so nothing unexpected reaches the UI, the
 * exported package or the SCORM manifest.
 *
 * Copyright (c) 2026 Rememberry contributors. MIT License.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./media.js'), require('./languages.js'));
  } else {
    root.Rememberry = root.Rememberry || {};
    root.Rememberry.model = factory(root.Rememberry.media, root.Rememberry.languages);
  }
})(typeof self !== 'undefined' ? self : this, function (media, languages) {
  'use strict';

  var FORMAT = 'rememberry-project';
  var VERSION = 1;

  var LIMITS = Object.freeze({
    items: 500,
    title: 150,
    description: 1000,
    text: 2000,
    option: 300,
    choices: 10,
    answers: 10,
    pairs: 12,
    projectBytes: 60 * 1024 * 1024
  });

  var TYPES = Object.freeze(['flashcard', 'mc', 'tf', 'multi', 'fill', 'match']);

  var TYPE_LABELS = Object.freeze({
    flashcard: 'Flashcard',
    mc: 'Multiple choice',
    tf: 'True / false',
    multi: 'Choose multiple',
    fill: 'Fill in the blank',
    match: 'Matching'
  });

  // Where pictures and sound can go on each item type.
  var SLOTS = Object.freeze({
    flashcard: ['front', 'back'], mc: ['prompt'], multi: ['prompt'], tf: ['prompt'], fill: ['prompt'], match: ['prompt']
  });
  var SLOT_LABELS = Object.freeze({ front: 'front', back: 'back', prompt: 'question' });

  // C0 controls except tab and newline, DEL, C1 controls, and the Unicode
  // bidirectional override characters that can disguise text.
  var CONTROL_RE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u202A-\u202E\u2066-\u2069]/g;

  function cleanText(value, max) {
    if (value === null || value === undefined) return '';
    var s = typeof value === 'string' ? value : String(value);
    s = s.replace(/\r\n?/g, '\n').replace(CONTROL_RE, '');
    if (typeof s.normalize === 'function') s = s.normalize('NFC');
    s = s.trim();
    if (s.length > max) s = s.slice(0, max);
    return s;
  }

  function cleanBool(value, fallback) {
    return typeof value === 'boolean' ? value : fallback;
  }

  function cleanInt(value, min, max, fallback) {
    var n = typeof value === 'number' ? value : parseInt(value, 10);
    if (!isFinite(n)) return fallback;
    n = Math.round(n);
    return Math.min(max, Math.max(min, n));
  }

  function asArray(value, max) {
    return Array.isArray(value) ? value.slice(0, max) : [];
  }

  function randomId() {
    var bytes = new Uint8Array(8);
    var c = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? crypto : null;
    if (c) {
      c.getRandomValues(bytes);
    } else {
      for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    var out = '';
    for (var j = 0; j < bytes.length; j++) out += ('0' + bytes[j].toString(16)).slice(-2);
    return out;
  }

  function cleanId(value) {
    return (typeof value === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(value)) ? value : randomId();
  }

  function emptyMedia(type) {
    var m = {};
    (SLOTS[type] || []).forEach(function (slot) { m[slot] = { image: null, audio: null }; });
    return m;
  }

  function normalizeMedia(type, raw, assets) {
    var m = emptyMedia(type);
    raw = raw && typeof raw === 'object' ? raw : {};
    Object.keys(m).forEach(function (slot) {
      var r = raw[slot] && typeof raw[slot] === 'object' ? raw[slot] : {};
      var img = r.image && typeof r.image === 'object' ? r.image : null;
      if (img && typeof img.asset === 'string' && assets[img.asset] && assets[img.asset].kind === 'image') {
        m[slot].image = { asset: img.asset, alt: cleanText(img.alt, media.LIMITS.alt), decorative: img.decorative === true };
      }
      var aud = r.audio && typeof r.audio === 'object' ? r.audio : null;
      if (aud && typeof aud.asset === 'string' && assets[aud.asset] && assets[aud.asset].kind === 'audio') {
        // lang: language spoken (Whisper code). auto: drafted by speech recognition;
        // reviewed: the author confirmed it. The same pair of flags covers the
        // optional English translation of a recording in another language.
        var lang = languages.isCode(aud.lang) ? aud.lang : 'en';
        var tAuto = lang !== 'en' && aud.translationAuto === true;
        m[slot].audio = {
          asset: aud.asset, lang: lang,
          transcript: cleanText(aud.transcript, media.LIMITS.transcript),
          auto: aud.auto === true, reviewed: aud.auto === true && aud.reviewed === true,
          translation: lang === 'en' ? '' : cleanText(aud.translation, media.LIMITS.transcript),
          translationAuto: tAuto, translationReviewed: tAuto && aud.translationReviewed === true
        };
      }
    });
    return m;
  }

  function hasMedia(item, slot) {
    var s = item.media && item.media[slot];
    return !!(s && (s.image || s.audio));
  }

  function newItem(type) {
    var base = { id: randomId(), type: type, explanation: '', media: emptyMedia(type) };
    switch (type) {
      case 'flashcard':
        base.front = ''; base.back = ''; break;
      case 'mc':
        base.prompt = '';
        base.choices = [
          { text: '', correct: true }, { text: '', correct: false },
          { text: '', correct: false }, { text: '', correct: false }
        ];
        break;
      case 'multi':
        base.prompt = '';
        base.choices = [
          { text: '', correct: true }, { text: '', correct: true },
          { text: '', correct: false }, { text: '', correct: false }
        ];
        break;
      case 'tf':
        base.prompt = ''; base.answer = true; break;
      case 'fill':
        base.prompt = ''; base.answers = ['']; base.caseSensitive = false; break;
      case 'match':
        base.prompt = 'Match each item to its pair.';
        base.pairs = [{ left: '', right: '' }, { left: '', right: '' }, { left: '', right: '' }];
        break;
      default:
        throw new Error('Unknown item type: ' + type);
    }
    return base;
  }

  function normalizeItem(raw, assets) {
    if (!raw || typeof raw !== 'object') return null;
    var type = TYPES.indexOf(raw.type) >= 0 ? raw.type : null;
    if (!type) return null;
    var item = {
      id: cleanId(raw.id), type: type, explanation: cleanText(raw.explanation, LIMITS.text),
      media: normalizeMedia(type, raw.media, assets || {})
    };
    switch (type) {
      case 'flashcard':
        item.front = cleanText(raw.front, LIMITS.text);
        item.back = cleanText(raw.back, LIMITS.text);
        break;
      case 'mc':
      case 'multi':
        item.prompt = cleanText(raw.prompt, LIMITS.text);
        item.choices = asArray(raw.choices, LIMITS.choices).map(function (c) {
          c = c && typeof c === 'object' ? c : {};
          return { text: cleanText(c.text, LIMITS.option), correct: c.correct === true };
        });
        break;
      case 'tf':
        item.prompt = cleanText(raw.prompt, LIMITS.text);
        item.answer = cleanBool(raw.answer, true);
        break;
      case 'fill':
        item.prompt = cleanText(raw.prompt, LIMITS.text);
        item.answers = asArray(raw.answers, LIMITS.answers).map(function (a) {
          return cleanText(a, LIMITS.option);
        });
        if (item.answers.length === 0) item.answers = [''];
        item.caseSensitive = cleanBool(raw.caseSensitive, false);
        break;
      case 'match':
        item.prompt = cleanText(raw.prompt, LIMITS.text);
        item.pairs = asArray(raw.pairs, LIMITS.pairs).map(function (p) {
          p = p && typeof p === 'object' ? p : {};
          return { left: cleanText(p.left, LIMITS.option), right: cleanText(p.right, LIMITS.option) };
        });
        break;
    }
    return item;
  }

  function newProject() {
    return {
      format: FORMAT,
      version: VERSION,
      title: '',
      description: '',
      settings: {
        mode: 'practice',
        passingScore: 80,
        shuffleItems: false,
        shuffleChoices: true,
        allowRetry: true
      },
      items: [],
      assets: {}
    };
  }

  function normalizeAssets(raw) {
    var out = {};
    var total = 0;
    var count = 0;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    Object.keys(raw).forEach(function (id) {
      if (count >= media.LIMITS.assets || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) return;
      var a = media.normalizeAsset(raw[id]);
      if (!a) return;
      var size = media.byteLength(a.data);
      if (total + size > media.LIMITS.totalBytes) return;
      total += size;
      count += 1;
      out[id] = a;
    });
    return out;
  }

  /** Ids of assets that some item uses. */
  function usedAssetIds(project) {
    var used = {};
    (project.items || []).forEach(function (it) {
      Object.keys(it.media || {}).forEach(function (slot) {
        var s = it.media[slot];
        if (s && s.image) used[s.image.asset] = true;
        if (s && s.audio) used[s.audio.asset] = true;
      });
    });
    return used;
  }

  /**
   * Returns a clean project built only from known fields of `raw`.
   * Throws if `raw` is not a Rememberry project at all.
   */
  function normalizeProject(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('This file is not a Rememberry project.');
    }
    if (raw.format !== FORMAT) {
      throw new Error('This file is not a Rememberry project.');
    }
    if (typeof raw.version !== 'number' || raw.version > VERSION) {
      throw new Error('This project was saved by a newer version of Rememberry.');
    }
    var s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    var seen = {};
    var items = [];
    var assets = normalizeAssets(raw.assets);
    asArray(raw.items, LIMITS.items).forEach(function (r) {
      var it = normalizeItem(r, assets);
      if (!it) return;
      if (seen[it.id]) it.id = randomId();
      seen[it.id] = true;
      items.push(it);
    });
    var used = usedAssetIds({ items: items });
    var kept = {};
    Object.keys(assets).forEach(function (id) { if (used[id]) kept[id] = assets[id]; });
    return {
      format: FORMAT,
      version: VERSION,
      title: cleanText(raw.title, LIMITS.title),
      description: cleanText(raw.description, LIMITS.description),
      settings: {
        mode: s.mode === 'graded' ? 'graded' : 'practice',
        passingScore: cleanInt(s.passingScore, 0, 100, 80),
        shuffleItems: cleanBool(s.shuffleItems, false),
        shuffleChoices: cleanBool(s.shuffleChoices, true),
        allowRetry: cleanBool(s.allowRetry, true)
      },
      items: items,
      assets: kept
    };
  }

  /** Parses JSON text into a normalized project, with a size cap. */
  function parseProjectText(text) {
    if (typeof text !== 'string') throw new Error('This file could not be read.');
    if (text.length > LIMITS.projectBytes) throw new Error('This file is too large to be a Rememberry project.');
    var raw;
    try {
      raw = JSON.parse(text);
    } catch (e) {
      throw new Error('This file is not valid project data.');
    }
    return normalizeProject(raw);
  }

  function serializeProject(project) {
    return JSON.stringify(normalizeProject(project), null, 2);
  }

  /** Human-readable problems that block export for one item. */
  function mediaProblems(item) {
    var p = [];
    Object.keys(item.media || {}).forEach(function (slot) {
      var s = item.media[slot];
      var where = SLOT_LABELS[slot] || slot;
      if (s.image && !s.image.decorative && !s.image.alt) {
        p.push('Describe the picture on the ' + where + ' (alt text), or mark it decorative.');
      }
      if (s.audio && !s.audio.transcript) {
        p.push('Add a transcript for the sound on the ' + where + '.');
      } else if (s.audio && s.audio.auto && !s.audio.reviewed) {
        p.push('Check the automatic transcript for the sound on the ' + where + ' against the recording, then confirm it.');
      }
      if (s.audio && s.audio.translation && s.audio.translationAuto && !s.audio.translationReviewed) {
        p.push('Check the automatic English translation for the sound on the ' + where + ', then confirm it.');
      }
    });
    return p;
  }

  function itemProblems(item) {
    var p = [];
    var filled = function (arr, key) {
      return arr.filter(function (x) { return (key ? x[key] : x) !== ''; });
    };
    switch (item.type) {
      case 'flashcard':
        if (!item.front && !hasMedia(item, 'front')) p.push('The front of the card is empty.');
        if (!item.back && !hasMedia(item, 'back')) p.push('The back of the card is empty.');
        break;
      case 'mc':
      case 'multi': {
        if (!item.prompt) p.push('The question is empty.');
        var used = filled(item.choices, 'text');
        if (used.length < 2) p.push('Add at least two answer choices.');
        var correct = used.filter(function (c) { return c.correct; }).length;
        if (item.type === 'mc' && correct !== 1) p.push('Mark exactly one choice as correct.');
        if (item.type === 'multi' && correct < 1) p.push('Mark at least one choice as correct.');
        var texts = used.map(function (c) { return c.text.toLowerCase(); });
        if (texts.some(function (t, i) { return texts.indexOf(t) !== i; })) p.push('Two choices have the same text.');
        break;
      }
      case 'tf':
        if (!item.prompt) p.push('The statement is empty.');
        break;
      case 'fill':
        if (!item.prompt) p.push('The question is empty.');
        if (filled(item.answers).length < 1) p.push('Add at least one accepted answer.');
        break;
      case 'match': {
        var pairs = item.pairs.filter(function (x) { return x.left || x.right; });
        if (pairs.length < 2) p.push('Add at least two pairs.');
        if (pairs.some(function (x) { return !x.left || !x.right; })) p.push('Every pair needs both sides.');
        var rights = pairs.map(function (x) { return x.right.toLowerCase(); });
        if (rights.some(function (t, i) { return rights.indexOf(t) !== i; })) p.push('Two pairs have the same answer on the right.');
        break;
      }
    }
    return p.concat(mediaProblems(item));
  }

  function projectProblems(project) {
    var out = [];
    if (!project.title) out.push({ index: -1, message: 'Give the activity a title.' });
    if (project.items.length === 0) out.push({ index: -1, message: 'Add at least one item.' });
    project.items.forEach(function (item, i) {
      itemProblems(item).forEach(function (m) { out.push({ index: i, message: m }); });
    });
    return out;
  }

  /**
   * Produces the learner-facing copy of a project: empty choices, answers
   * and pairs are dropped. Used for export and preview.
   */
  function toActivity(project, mediaUrl) {
    var p = normalizeProject(project);
    var assets = p.assets;
    delete p.assets;
    p.items = p.items.map(function (it) {
      var c = JSON.parse(JSON.stringify(it));
      var out = {};
      Object.keys(c.media || {}).forEach(function (slot) {
        var s = c.media[slot];
        var o = {};
        if (s.image && mediaUrl) {
          o.image = { src: mediaUrl(s.image.asset, assets[s.image.asset]), alt: s.image.decorative ? '' : s.image.alt, decorative: s.image.decorative };
        }
        if (s.audio && mediaUrl) {
          o.audio = {
            src: mediaUrl(s.audio.asset, assets[s.audio.asset]), transcript: s.audio.transcript,
            lang: languages.tag(s.audio.lang), langName: languages.name(s.audio.lang)
          };
          if (s.audio.lang !== 'en' && s.audio.translation) o.audio.translation = s.audio.translation;
        }
        if (o.image || o.audio) out[slot] = o;
      });
      c.media = out;
      if (c.choices) c.choices = c.choices.filter(function (x) { return x.text !== ''; });
      if (c.answers) c.answers = c.answers.filter(function (x) { return x !== ''; });
      if (c.pairs) c.pairs = c.pairs.filter(function (x) { return x.left && x.right; });
      return c;
    });
    return p;
  }

  function summary(item) {
    var t = item.type === 'flashcard' ? item.front : item.prompt;
    if (t) return t.split('\n')[0];
    var slot = item.type === 'flashcard' ? 'front' : 'prompt';
    var s = item.media && item.media[slot];
    if (s && s.image) return 'Picture: ' + (s.image.alt || 'no description yet');
    if (s && s.audio) return 'Sound: ' + (s.audio.transcript || 'no transcript yet');
    return '(empty)';
  }

  return {
    FORMAT: FORMAT,
    VERSION: VERSION,
    LIMITS: LIMITS,
    TYPES: TYPES,
    TYPE_LABELS: TYPE_LABELS,
    SLOTS: SLOTS,
    SLOT_LABELS: SLOT_LABELS,
    usedAssetIds: usedAssetIds,
    hasMedia: hasMedia,
    cleanText: cleanText,
    randomId: randomId,
    newItem: newItem,
    newProject: newProject,
    normalizeItem: normalizeItem,
    normalizeProject: normalizeProject,
    parseProjectText: parseProjectText,
    serializeProject: serializeProject,
    itemProblems: itemProblems,
    projectProblems: projectProblems,
    toActivity: toActivity,
    summary: summary
  };
});
