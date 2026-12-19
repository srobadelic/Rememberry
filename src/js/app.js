/*
 * Rememberry - editor UI.
 *
 * All text is placed with textContent or form values; the editor never
 * builds markup from strings. There are no network calls: open, save and
 * export all happen on this device.
 *
 * Copyright (c) 2026 Rememberry contributors. MIT License.
 */
(function () {
  'use strict';

  var R = window.Rememberry;
  var M = R.model;
  var MEDIA = R.media;
  var LANG = R.languages;

  var state = {
    project: null,
    selected: -1,
    prefs: { autosave: true },
    saveTimer: null,
    lastFocusedField: null,
    undo: null,
    urls: {},
    transcribing: false
  };

  var SYMBOLS = ['½', '²', '³', 'ⁿ', '₁', '₂', '√', 'π', 'θ', 'Δ', '±', '×', '÷', '≤', '≥', '≠', '≈', '∞', '°', '→'];

  // ---------- helpers ----------

  function $(id) { return document.getElementById(id); }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'text') node.textContent = v;
        else if (k === 'className') node.className = v;
        else if (k === 'value') node.value = v;
        else if (k === 'checked') node.checked = !!v;
        else if (k.indexOf('on') === 0 && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
        else node.setAttribute(k, v === true ? '' : String(v));
      });
    }
    (children || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  var idCounter = 0;
  function uid(p) { idCounter += 1; return 'ed-' + p + '-' + idCounter; }

  function status(message, action) {
    var box = $('status');
    clear(box);
    if (!message) return;
    box.appendChild(el('span', { text: message }));
    if (action) {
      box.appendChild(el('button', { type: 'button', className: 'btn btn-small', text: action.label, onClick: action.run }));
    }
  }

  function download(data, fileName, mime) {
    var blob = new Blob([data], { type: mime });
    var url = URL.createObjectURL(blob);
    var a = el('a', { href: url, download: fileName });
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function confirmDialog(title, text, yesLabel) {
    return new Promise(function (resolve) {
      var dlg = $('dlg-confirm');
      $('dlg-confirm-title').textContent = title;
      $('dlg-confirm-text').textContent = text;
      $('confirm-yes').textContent = yesLabel || 'Yes';
      var done = function (answer) {
        $('confirm-yes').removeEventListener('click', yes);
        $('confirm-no').removeEventListener('click', no);
        dlg.removeEventListener('cancel', no);
        if (dlg.open) dlg.close();
        resolve(answer);
      };
      var yes = function () { done(true); };
      var no = function (ev) { if (ev) ev.preventDefault(); done(false); };
      $('confirm-yes').addEventListener('click', yes);
      $('confirm-no').addEventListener('click', no);
      dlg.addEventListener('cancel', no);
      dlg.showModal();
      $('confirm-no').focus();
    });
  }

  // ---------- persistence ----------

  function scheduleSave() {
    if (!state.prefs.autosave) return;
    clearTimeout(state.saveTimer);
    state.saveTimer = setTimeout(function () {
      R.storage.saveDraft(state.project).then(function (ok) {
        $('storage-text').textContent = ok
          ? 'Your draft is kept in this browser only.'
          : 'The draft could not be kept in this browser. Use Save project to keep your work.';
      });
    }, 400);
  }

  function changed(structural) {
    scheduleSave();
    renderList();
    if (structural) renderEditor();
  }

  function setProject(project) {
    revokeUrls();
    state.project = project;
    state.selected = project.items.length ? 0 : -1;
    state.undo = null;
    renderSettings();
    renderList();
    renderEditor();
    clearPreview();
    scheduleSave();
  }

  // ---------- activity settings ----------

  function renderSettings() {
    var p = state.project;
    $('f-title').value = p.title;
    $('f-desc').value = p.description;
    $('f-mode-practice').checked = p.settings.mode === 'practice';
    $('f-mode-graded').checked = p.settings.mode === 'graded';
    $('f-pass').value = String(p.settings.passingScore);
    $('pass-field').hidden = p.settings.mode !== 'graded';
    $('f-shuffle-items').checked = p.settings.shuffleItems;
    $('f-shuffle-choices').checked = p.settings.shuffleChoices;
    $('f-retry').checked = p.settings.allowRetry;
  }

  function bindSettings() {
    var p = function () { return state.project; };
    $('f-title').addEventListener('input', function (e) { p().title = M.cleanText(e.target.value, M.LIMITS.title); changed(false); });
    $('f-desc').addEventListener('input', function (e) { p().description = M.cleanText(e.target.value, M.LIMITS.description); changed(false); });
    ['f-mode-practice', 'f-mode-graded'].forEach(function (id) {
      $(id).addEventListener('change', function (e) {
        if (!e.target.checked) return;
        p().settings.mode = e.target.value === 'graded' ? 'graded' : 'practice';
        $('pass-field').hidden = p().settings.mode !== 'graded';
        changed(false);
      });
    });
    $('f-pass').addEventListener('input', function (e) {
      var n = parseInt(e.target.value, 10);
      if (isFinite(n)) { p().settings.passingScore = Math.min(100, Math.max(0, n)); changed(false); }
    });
    $('f-pass').addEventListener('blur', function (e) { e.target.value = String(p().settings.passingScore); });
    $('f-shuffle-items').addEventListener('change', function (e) { p().settings.shuffleItems = e.target.checked; changed(false); });
    $('f-shuffle-choices').addEventListener('change', function (e) { p().settings.shuffleChoices = e.target.checked; changed(false); });
    $('f-retry').addEventListener('change', function (e) { p().settings.allowRetry = e.target.checked; changed(false); });
  }

  // ---------- item list ----------

  function renderList() {
    var list = $('item-list');
    var items = state.project.items;
    clear(list);
    $('item-count').textContent = items.length ? '(' + items.length + ')' : '';
    items.forEach(function (item, i) {
      var problems = M.itemProblems(item);
      var n = i + 1;
      var select = el('button', {
        type: 'button', className: 'item-select', 'aria-current': i === state.selected ? 'true' : null,
        onClick: function () { selectItem(i, true); }
      }, [
        el('span', { className: 'item-num', text: n + '.' }),
        el('span', { className: 'item-main' }, [
          el('span', { className: 'item-meta' }, [
            el('span', { className: 'item-type', text: M.TYPE_LABELS[item.type] }),
            problems.length ? el('span', { className: 'badge', text: 'Needs work' }) : null
          ]),
          el('span', { className: 'item-summary', text: M.summary(item), title: M.summary(item) })
        ])
      ]);
      var controls = el('span', { className: 'item-controls' }, [
        el('button', { type: 'button', className: 'icon-btn', 'aria-label': 'Move item ' + n + ' up', title: 'Move up', disabled: i === 0,
          onClick: function () { moveItem(i, -1); } }, ['↑']),
        el('button', { type: 'button', className: 'icon-btn', 'aria-label': 'Move item ' + n + ' down', title: 'Move down', disabled: i === items.length - 1,
          onClick: function () { moveItem(i, 1); } }, ['↓']),
        el('button', { type: 'button', className: 'icon-btn icon-danger', 'aria-label': 'Delete item ' + n, title: 'Delete',
          onClick: function () { deleteItem(i); } }, ['×'])
      ]);
      list.appendChild(el('li', { className: i === state.selected ? 'selected' : null }, [select, controls]));
    });
  }

  function selectItem(i, focusEditor) {
    state.selected = i;
    renderList();
    renderEditor();
    if (focusEditor) {
      var first = $('editor-body').querySelector('textarea, input');
      if (first) first.focus();
    }
  }

  function addItem(type) {
    if (state.project.items.length >= M.LIMITS.items) {
      status('An activity can have up to ' + M.LIMITS.items + ' items.');
      return;
    }
    var at = state.selected >= 0 ? state.selected + 1 : state.project.items.length;
    state.project.items.splice(at, 0, M.newItem(type));
    state.selected = at;
    changed(true);
    status(M.TYPE_LABELS[type] + ' added as item ' + (at + 1) + '.');
    var first = $('editor-body').querySelector('textarea, input');
    if (first) first.focus();
  }

  function moveItem(i, dir) {
    var items = state.project.items;
    var j = i + dir;
    if (j < 0 || j >= items.length) return;
    var t = items[i]; items[i] = items[j]; items[j] = t;
    if (state.selected === i) state.selected = j;
    else if (state.selected === j) state.selected = i;
    changed(true);
    status('Moved to position ' + (j + 1) + '.');
    var btns = $('item-list').children[j].querySelectorAll('.icon-btn');
    var target = dir < 0 ? btns[0] : btns[1];
    (target && !target.disabled ? target : btns[2]).focus();
  }

  function deleteItem(i) {
    var removed = state.project.items.splice(i, 1)[0];
    if (state.selected >= state.project.items.length) state.selected = state.project.items.length - 1;
    state.undo = { item: removed, index: i };
    changed(true);
    status('Deleted item ' + (i + 1) + '.', {
      label: 'Undo', run: function () {
        if (!state.undo) return;
        state.project.items.splice(state.undo.index, 0, state.undo.item);
        state.selected = state.undo.index;
        state.undo = null;
        changed(true);
        status('Item restored.');
      }
    });
    var list = $('item-list');
    var next = list.children[Math.min(i, list.children.length - 1)];
    if (next) next.querySelector('.item-select').focus();
    else $('status').querySelector('button').focus();
  }

  // ---------- pictures and sound ----------

  function assetUrl(id) {
    if (state.urls[id]) return state.urls[id];
    var a = state.project.assets[id];
    if (!a) return '';
    var url = URL.createObjectURL(new Blob([MEDIA.base64ToBytes(a.data)], { type: a.mime }));
    state.urls[id] = url;
    return url;
  }

  function revokeUrls() {
    Object.keys(state.urls).forEach(function (id) { URL.revokeObjectURL(state.urls[id]); });
    state.urls = {};
  }

  function dropAssetIfUnused(id) {
    if (M.usedAssetIds(state.project)[id]) return;
    delete state.project.assets[id];
    if (state.urls[id]) { URL.revokeObjectURL(state.urls[id]); delete state.urls[id]; }
  }

  function totalAssetBytes() {
    var assets = state.project.assets;
    return Object.keys(assets).reduce(function (n, id) { return n + MEDIA.byteLength(assets[id].data); }, 0);
  }

  function chooseMedia(item, slotName, kind) {
    var input = el('input', { type: 'file', accept: MEDIA.ACCEPT[kind] });
    input.addEventListener('change', function () {
      var file = input.files && input.files[0];
      if (!file) return;
      var limit = kind === 'image' ? MEDIA.LIMITS.imageBytes : MEDIA.LIMITS.audioBytes;
      if (file.size > limit) { status('That file is too large. The limit is ' + Math.round(limit / 1048576) + ' MB.'); return; }
      if (totalAssetBytes() + file.size > MEDIA.LIMITS.totalBytes) {
        status('This activity has reached its ' + Math.round(MEDIA.LIMITS.totalBytes / 1048576) + ' MB limit for pictures and sound.');
        return;
      }
      file.arrayBuffer().then(function (buf) {
        var result = MEDIA.fromBytes(new Uint8Array(buf), kind, file.name);
        if (!result.ok) { status(result.message); return; }
        var id = M.randomId();
        state.project.assets[id] = result.asset;
        var slot = item.media[slotName];
        var old = kind === 'image' ? slot.image : slot.audio;
        if (kind === 'image') slot.image = { asset: id, alt: '', decorative: false };
        else slot.audio = { asset: id, transcript: '' };
        if (old) dropAssetIfUnused(old.asset);
        changed(true);
        status(kind === 'image' ? 'Picture added. Now describe it for students who cannot see it.' : 'Sound added. Now add a transcript.');
        var focusId = kind === 'image' ? 'alt-' + slotName : 'transcript-' + slotName;
        var f = document.getElementById(focusId);
        if (f) f.focus();
      }).catch(function () { status('That file could not be read.'); });
    });
    input.click();
  }

  // task 'transcribe' fills the transcript in the language spoken;
  // task 'translate' fills the English translation.
  function draftTranscript(item, slotName, button, task) {
    var aud = item.media[slotName].audio;
    if (!aud || state.transcribing) return;
    var asset = state.project.assets[aud.asset];
    if (!asset) return;
    var translating = task === 'translate';
    var what = translating ? 'English translation' : 'transcript';
    var go = function () {
      state.transcribing = true;
      button.disabled = true;
      button.textContent = 'Drafting...';
      R.transcribe.transcribe(MEDIA.base64ToBytes(asset.data), function (p) {
        if (p.stage === 'decode') status('Reading the recording...');
        else if (p.stage === 'model') status('Loading the speech model on this computer (first time only)... ' + (p.percent || 0) + '%');
        else status('Listening and drafting the ' + what + ' on this computer...');
      }, { language: aud.lang, task: translating ? 'translate' : 'transcribe' }).then(function (text) {
        state.transcribing = false;
        if (item.media[slotName].audio !== aud) return; // sound was replaced meanwhile
        if (!text) { status('No speech was found in that recording. Type the ' + what + ' instead.'); changed(true); return; }
        text = M.cleanText(text, MEDIA.LIMITS.transcript);
        if (translating) {
          aud.translation = text; aud.translationAuto = true; aud.translationReviewed = false;
        } else {
          aud.transcript = text; aud.auto = true; aud.reviewed = false;
        }
        changed(true);
        status((translating ? 'Translation' : 'Transcript') + ' drafted. Play the recording, correct the text, then confirm it.');
        var f = document.getElementById((translating ? 'translation-' : 'transcript-') + slotName);
        if (f) f.focus();
      }).catch(function (err) {
        state.transcribing = false;
        changed(true);
        var msg = err && err.message ? err.message : '';
        if (/could not locate file|whisper-base\.en/i.test(msg)) {
          status('The speech model is not installed on this server, so transcripts must be typed. An administrator can add it with "npm run fetch-transcriber".');
        } else {
          status('The transcript could not be drafted, so type it instead. Details for IT: ' + (msg || 'unknown error'));
        }
      });
    };
    if (translating ? aud.translation : aud.transcript) {
      confirmDialog('Replace the ' + what + '?', 'Drafting a new ' + what + ' replaces the text that is there now.', 'Replace').then(function (yes) { if (yes) go(); });
    } else {
      go();
    }
  }

  function mediaEditor(item, slotName) {
    var slot = item.media[slotName];
    var where = M.SLOT_LABELS[slotName];
    var nodes = [el('p', { className: 'sub', text: 'Picture and sound for the ' + where + ' (optional)' })];

    if (slot.image) {
      var img = slot.image;
      var altId = 'alt-' + slotName;
      var decoId = uid('deco');
      var alt = el('textarea', { id: altId, rows: 2, maxlength: MEDIA.LIMITS.alt, value: img.alt, 'aria-describedby': altId + '-help' });
      alt.addEventListener('input', function () { img.alt = M.cleanText(alt.value, MEDIA.LIMITS.alt); refreshProblems(item); changed(false); });
      var deco = el('input', { type: 'checkbox', id: decoId, checked: img.decorative });
      deco.addEventListener('change', function () { img.decorative = deco.checked; refreshProblems(item); changed(false); });
      nodes.push(el('div', { className: 'media-card' }, [
        el('img', { className: 'media-thumb', src: assetUrl(img.asset), alt: '' }),
        el('div', { className: 'media-fields' }, [
          el('label', { 'for': altId, text: 'Describe the picture (alt text)' }),
          alt,
          el('p', { className: 'help', id: altId + '-help', text: 'Say what a student needs to know from the picture, in a sentence or two.' }),
          el('div', { className: 'check-row' }, [deco, el('label', { 'for': decoId, text: 'Decorative only: it adds nothing a student needs' })]),
          el('div', { className: 'toolbar' }, [
            el('button', { type: 'button', className: 'btn btn-small', text: 'Replace picture', onClick: function () { chooseMedia(item, slotName, 'image'); } }),
            el('button', { type: 'button', className: 'btn btn-small', text: 'Remove picture', onClick: function () {
              var id = img.asset; slot.image = null; dropAssetIfUnused(id); changed(true); status('Picture removed.');
            } })
          ])
        ])
      ]));
    }

    if (slot.audio) {
      var aud = slot.audio;
      var langId = 'lang-' + slotName;
      var langSel = el('select', { id: langId, className: 'lang-select' },
        LANG.LIST.map(function (l) { return el('option', { value: l[0], text: l[1] }); }));
      langSel.value = aud.lang || 'en';
      langSel.addEventListener('change', function () {
        aud.lang = langSel.value;
        if (aud.auto) aud.reviewed = false;
        if (aud.lang === 'en') { aud.translation = ''; aud.translationAuto = false; aud.translationReviewed = false; }
        changed(true);
        status('Language set to ' + LANG.name(aud.lang) + '.' + (aud.auto ? ' Check the transcript again, then confirm it.' : ''));
        var again = document.getElementById(langId);
        if (again) again.focus();
      });
      var trId = 'transcript-' + slotName;
      var tr = el('textarea', { id: trId, rows: 3, maxlength: MEDIA.LIMITS.transcript, value: aud.transcript, lang: LANG.tag(aud.lang), dir: 'auto' });
      tr.addEventListener('input', function () { aud.transcript = M.cleanText(tr.value, MEDIA.LIMITS.transcript); refreshProblems(item); changed(false); });
      var draftHelpId = 'draft-help-' + slotName;
      var draftBtn = el('button', {
        type: 'button', className: 'btn btn-small', text: 'Draft transcript automatically', 'aria-describedby': draftHelpId,
        disabled: state.transcribing || !R.transcribe.supported()
      });
      draftBtn.addEventListener('click', function () { draftTranscript(item, slotName, draftBtn, 'transcribe'); });
      var review = null;
      if (aud.auto) {
        var revId = 'review-' + slotName;
        var revBox = el('input', { type: 'checkbox', id: revId, checked: aud.reviewed });
        revBox.addEventListener('change', function () {
          aud.reviewed = revBox.checked;
          refreshProblems(item);
          changed(false);
          box.className = 'review-box' + (aud.reviewed ? ' review-done' : '');
        });
        var box = el('div', { className: 'review-box' + (aud.reviewed ? ' review-done' : '') }, [
          el('p', { className: 'review-note', text: 'Drafted automatically. Speech recognition makes mistakes, especially with names and technical terms. Play the whole recording and correct the text before you confirm.' }),
          el('div', { className: 'check-row' }, [revBox, el('label', { 'for': revId, text: 'I listened to the recording and this transcript matches it' })])
        ]);
        review = box;
      }
      var translation = null;
      if (aud.lang && aud.lang !== 'en') {
        var tlId = 'translation-' + slotName;
        var tl = el('textarea', { id: tlId, rows: 3, maxlength: MEDIA.LIMITS.transcript, value: aud.translation || '', lang: 'en' });
        tl.addEventListener('input', function () { aud.translation = M.cleanText(tl.value, MEDIA.LIMITS.transcript); refreshProblems(item); changed(false); });
        var tlBtn = el('button', {
          type: 'button', className: 'btn btn-small', text: 'Draft English translation automatically', 'aria-describedby': draftHelpId,
          disabled: state.transcribing || !R.transcribe.supported()
        });
        tlBtn.addEventListener('click', function () { draftTranscript(item, slotName, tlBtn, 'translate'); });
        var tlReview = null;
        if (aud.translationAuto && aud.translation) {
          var tlRevId = 'review-translation-' + slotName;
          var tlRevBox = el('input', { type: 'checkbox', id: tlRevId, checked: aud.translationReviewed });
          var tlBox = el('div', { className: 'review-box' + (aud.translationReviewed ? ' review-done' : '') }, [
            el('p', { className: 'review-note', text: 'Translated automatically. Check the meaning against the recording, not just the grammar.' }),
            el('div', { className: 'check-row' }, [tlRevBox, el('label', { 'for': tlRevId, text: 'I checked this translation against the recording' })])
          ]);
          tlRevBox.addEventListener('change', function () {
            aud.translationReviewed = tlRevBox.checked;
            tlBox.className = 'review-box' + (aud.translationReviewed ? ' review-done' : '');
            refreshProblems(item);
            changed(false);
          });
          tlReview = tlBox;
        }
        translation = el('div', { className: 'translation-block' }, [
          el('label', { 'for': tlId, text: 'English translation (optional)' }),
          el('p', { className: 'help', text: 'Shown to students under the transcript, labeled as a translation.' }),
          tl,
          tlReview,
          el('div', { className: 'toolbar' }, [tlBtn])
        ]);
      }
      nodes.push(el('div', { className: 'media-card media-card-audio' }, [
        el('audio', { className: 'media-audio', controls: true, preload: 'metadata', src: assetUrl(aud.asset), 'aria-label': 'Sound for the ' + where }),
        el('div', { className: 'media-fields' }, [
          el('label', { 'for': langId, text: 'Language spoken' }),
          langSel,
          el('label', { 'for': trId, text: aud.lang && aud.lang !== 'en' ? 'Transcript in ' + LANG.name(aud.lang) + ' (required)' : 'Transcript (required)' }),
          tr,
          review,
          el('div', { className: 'toolbar' }, [draftBtn]),
          el('p', { className: 'help', id: draftHelpId, text: 'Runs on this computer. The recording is not sent anywhere.' }),
          translation,
          el('div', { className: 'toolbar' }, [
            el('button', { type: 'button', className: 'btn btn-small', text: 'Replace sound', onClick: function () { chooseMedia(item, slotName, 'audio'); } }),
            el('button', { type: 'button', className: 'btn btn-small', text: 'Remove sound', onClick: function () {
              var id = aud.asset; slot.audio = null; dropAssetIfUnused(id); changed(true); status('Sound removed.');
            } })
          ])
        ])
      ]));
    }

    var adds = [];
    if (!slot.image) adds.push(el('button', { type: 'button', className: 'btn btn-small', text: 'Add picture', 'aria-label': 'Add picture to the ' + where, onClick: function () { chooseMedia(item, slotName, 'image'); } }));
    if (!slot.audio) adds.push(el('button', { type: 'button', className: 'btn btn-small', text: 'Add sound', 'aria-label': 'Add sound to the ' + where, onClick: function () { chooseMedia(item, slotName, 'audio'); } }));
    if (adds.length) nodes.push(el('div', { className: 'toolbar' }, adds));
    return el('div', { className: 'media-slot' }, nodes);
  }

  // ---------- item editor ----------

  function textField(label, value, onInput, opts) {
    opts = opts || {};
    var id = uid('f');
    var input = opts.multiline
      ? el('textarea', { id: id, rows: opts.rows || 3, maxlength: opts.max || M.LIMITS.text, value: value })
      : el('input', { type: 'text', id: id, maxlength: opts.max || M.LIMITS.option, value: value, autocomplete: 'off' });
    if (opts.describedBy) input.setAttribute('aria-describedby', opts.describedBy);
    input.addEventListener('input', function () { onInput(input.value); changed(false); });
    if (opts.labelHidden) {
      input.setAttribute('aria-label', label);
      return input;
    }
    return el('div', { className: 'field' }, [el('label', { 'for': id, text: label }), input]);
  }

  function problemsNode(item) {
    var problems = M.itemProblems(item);
    var box = el('div', { className: 'item-problems', id: 'item-problems', 'aria-live': 'polite' });
    if (problems.length) {
      box.appendChild(el('p', { className: 'sub', text: 'Before export:' }));
      box.appendChild(el('ul', null, problems.map(function (p) { return el('li', { text: p }); })));
    }
    return box;
  }

  function refreshProblems(item) {
    var old = $('item-problems');
    if (old) old.parentNode.replaceChild(problemsNode(item), old);
  }

  function renderEditor() {
    var body = $('editor-body');
    clear(body);
    var item = state.project.items[state.selected];
    $('h-editor').textContent = item ? 'Edit item ' + (state.selected + 1) + ': ' + M.TYPE_LABELS[item.type] : 'Edit item';
    if (!item) {
      body.appendChild(el('div', { className: 'hero' }, [
        el('p', { className: 'hero-kicker', text: 'Your next activity' }),
        el('p', { className: 'hero-title', text: 'Create your activity' }),
        el('p', { text: 'Choose an item type on the left. Mix flashcards and questions in the same activity, then preview it and export it for Canvas.' }),
        el('p', { className: 'hero-tip', text: 'Tip: keep one idea on each card, and give students a moment to recall before they flip.' })
      ]));
      return;
    }
    var set = function (key) { return function (v) { item[key] = M.cleanText(v, M.LIMITS.text); refreshProblems(item); }; };
    var nodes = [];

    switch (item.type) {
      case 'flashcard':
        nodes.push(textField('Front (prompt)', item.front, set('front'), { multiline: true }));
        nodes.push(mediaEditor(item, 'front'));
        nodes.push(textField('Back (answer)', item.back, set('back'), { multiline: true }));
        nodes.push(mediaEditor(item, 'back'));
        break;
      case 'mc':
      case 'multi':
        nodes.push(textField('Question', item.prompt, set('prompt'), { multiline: true }));
        nodes.push(mediaEditor(item, 'prompt'));
        nodes.push(choiceEditor(item));
        break;
      case 'tf':
        nodes.push(textField('Statement', item.prompt, set('prompt'), { multiline: true }));
        nodes.push(mediaEditor(item, 'prompt'));
        nodes.push(trueFalseEditor(item));
        break;
      case 'fill':
        nodes.push(textField('Question (describe the blank, for example "The capital of Idaho is ____.")', item.prompt, set('prompt'), { multiline: true }));
        nodes.push(mediaEditor(item, 'prompt'));
        nodes.push(answersEditor(item));
        break;
      case 'match':
        nodes.push(textField('Instructions', item.prompt, set('prompt'), { multiline: true, rows: 2 }));
        nodes.push(mediaEditor(item, 'prompt'));
        nodes.push(pairsEditor(item));
        break;
    }
    nodes.push(textField('Explanation shown after answering (optional)', item.explanation, set('explanation'), { multiline: true, rows: 2 }));
    nodes.push(problemsNode(item));
    nodes.forEach(function (n) { body.appendChild(n); });
  }

  function choiceEditor(item) {
    var multi = item.type === 'multi';
    var group = uid('correct');
    var rows = item.choices.map(function (c, i) {
      var n = i + 1;
      var text = textField('Choice ' + n, c.text, function (v) { c.text = M.cleanText(v, M.LIMITS.option); refreshProblems(item); }, { labelHidden: true });
      var markId = uid('m');
      var mark = el('input', { type: multi ? 'checkbox' : 'radio', name: group, id: markId, checked: c.correct });
      mark.addEventListener('change', function () {
        if (multi) c.correct = mark.checked;
        else item.choices.forEach(function (o) { o.correct = (o === c); });
        refreshProblems(item);
        changed(false);
      });
      var remove = el('button', {
        type: 'button', className: 'icon-btn icon-danger', 'aria-label': 'Remove choice ' + n, title: 'Remove',
        disabled: item.choices.length <= 2,
        onClick: function () { item.choices.splice(i, 1); changed(true); focusIn('.choice-row', Math.max(0, i - 1)); }
      }, ['×']);
      return el('div', { className: 'choice-row' }, [
        el('span', { className: 'choice-num', 'aria-hidden': 'true', text: n + '.' }),
        text,
        el('span', { className: 'mark' }, [mark, el('label', { 'for': markId, text: 'Correct' })]),
        remove
      ]);
    });
    var add = el('button', {
      type: 'button', className: 'btn btn-small', text: 'Add a choice', disabled: item.choices.length >= M.LIMITS.choices,
      onClick: function () { item.choices.push({ text: '', correct: false }); changed(true); focusIn('.choice-row', item.choices.length - 1); }
    });
    return el('fieldset', { className: 'field' }, [
      el('legend', { text: multi ? 'Answer choices (mark every correct one)' : 'Answer choices (mark the correct one)' })
    ].concat(rows, [add]));
  }

  function trueFalseEditor(item) {
    var name = uid('tf');
    var mk = function (value, label) {
      var id = uid('tf');
      var input = el('input', { type: 'radio', name: name, id: id, checked: item.answer === value });
      input.addEventListener('change', function () { if (input.checked) { item.answer = value; changed(false); } });
      return el('div', { className: 'radio-row' }, [input, el('label', { 'for': id, text: label })]);
    };
    return el('fieldset', { className: 'field' }, [el('legend', { text: 'The statement is' }), mk(true, 'True'), mk(false, 'False')]);
  }

  function answersEditor(item) {
    var rows = item.answers.map(function (a, i) {
      var n = i + 1;
      var input = textField('Accepted answer ' + n, a, function (v) { item.answers[i] = M.cleanText(v, M.LIMITS.option); refreshProblems(item); }, { labelHidden: true });
      return el('div', { className: 'choice-row' }, [
        el('span', { className: 'choice-num', 'aria-hidden': 'true', text: n + '.' }),
        input,
        el('button', { type: 'button', className: 'icon-btn icon-danger', 'aria-label': 'Remove accepted answer ' + n, title: 'Remove',
          disabled: item.answers.length <= 1,
          onClick: function () { item.answers.splice(i, 1); changed(true); focusIn('.choice-row', Math.max(0, i - 1)); } }, ['×'])
      ]);
    });
    var caseId = uid('case');
    var caseBox = el('input', { type: 'checkbox', id: caseId, checked: item.caseSensitive });
    caseBox.addEventListener('change', function () { item.caseSensitive = caseBox.checked; changed(false); });
    return el('fieldset', { className: 'field' }, [
      el('legend', { text: 'Accepted answers' }),
      el('p', { className: 'help', text: 'Extra spaces are ignored. Add other spellings you will accept.' })
    ].concat(rows, [
      el('button', { type: 'button', className: 'btn btn-small', text: 'Add an accepted answer', disabled: item.answers.length >= M.LIMITS.answers,
        onClick: function () { item.answers.push(''); changed(true); focusIn('.choice-row', item.answers.length - 1); } }),
      el('div', { className: 'check-row' }, [caseBox, el('label', { 'for': caseId, text: 'Capital letters must match' })])
    ]));
  }

  function pairsEditor(item) {
    var rows = item.pairs.map(function (p, i) {
      var n = i + 1;
      return el('div', { className: 'pair-row' }, [
        el('span', { className: 'choice-num', 'aria-hidden': 'true', text: n + '.' }),
        textField('Pair ' + n + ', left side', p.left, function (v) { p.left = M.cleanText(v, M.LIMITS.option); refreshProblems(item); }, { labelHidden: true }),
        el('span', { className: 'pair-arrow', 'aria-hidden': 'true', text: '→' }),
        textField('Pair ' + n + ', right side', p.right, function (v) { p.right = M.cleanText(v, M.LIMITS.option); refreshProblems(item); }, { labelHidden: true }),
        el('button', { type: 'button', className: 'icon-btn icon-danger', 'aria-label': 'Remove pair ' + n, title: 'Remove',
          disabled: item.pairs.length <= 2,
          onClick: function () { item.pairs.splice(i, 1); changed(true); focusIn('.pair-row', Math.max(0, i - 1)); } }, ['×'])
      ]);
    });
    return el('fieldset', { className: 'field' }, [
      el('legend', { text: 'Pairs (students see the right side in a shuffled list)' })
    ].concat(rows, [
      el('button', { type: 'button', className: 'btn btn-small', text: 'Add a pair', disabled: item.pairs.length >= M.LIMITS.pairs,
        onClick: function () { item.pairs.push({ left: '', right: '' }); changed(true); focusIn('.pair-row', item.pairs.length - 1); } })
    ]));
  }

  function focusIn(rowSelector, index) {
    var rows = $('editor-body').querySelectorAll(rowSelector);
    var row = rows[index];
    var input = row && row.querySelector('input[type=text]');
    if (input) input.focus();
  }

  // ---------- symbols ----------

  function bindSymbols() {
    var bar = $('symbols');
    SYMBOLS.forEach(function (s) {
      bar.appendChild(el('button', {
        type: 'button', className: 'sym-btn', text: s, 'aria-label': 'Insert ' + s,
        onMousedown: function (e) { e.preventDefault(); }, // keep focus in the text field
        onClick: function () { insertSymbol(s); }
      }));
    });
    document.addEventListener('focusin', function (e) {
      var t = e.target;
      if ((t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && t.type === 'text')) && !t.closest('dialog')) {
        state.lastFocusedField = t;
      }
    });
  }

  function insertSymbol(s) {
    var f = state.lastFocusedField;
    if (!f || !document.body.contains(f)) { status('Click in a text box first, then choose a symbol.'); return; }
    var start = f.selectionStart || 0;
    var end = f.selectionEnd || 0;
    f.value = f.value.slice(0, start) + s + f.value.slice(end);
    f.focus();
    f.setSelectionRange(start + s.length, start + s.length);
    f.dispatchEvent(new Event('input', { bubbles: true }));
  }

  // ---------- preview ----------

  function clearPreview() {
    var wrap = $('preview-wrap');
    clear(wrap);
    wrap.appendChild(el('p', { className: 'empty', text: 'The preview shows the activity exactly as students will see it.' }));
  }

  // ---------- appearance ----------

  function themeForPreview() {
    var cfg = R.config;
    return { mode: R.appearance || cfg.appearance.default, colors: cfg.customColors.colors };
  }

  function bindAppearance() {
    var cfg = R.config;
    var sel = $('opt-appearance');
    if (!cfg.appearance.allowUserChoice) { $('appearance-wrap').hidden = true; return; }
    sel.value = R.appearance;
    sel.addEventListener('change', function () {
      R.appearance = sel.value;
      R.theme.apply(document, R.appearance, cfg.customColors.colors);
      state.prefs.appearance = R.appearance;
      R.storage.savePrefs(state.prefs);
      var frame = document.querySelector('.preview-frame');
      if (frame && frame.contentDocument && frame.contentWindow.Rememberry) {
        frame.contentWindow.Rememberry.theme.apply(frame.contentDocument, R.appearance, cfg.customColors.colors);
      }
      status('Appearance: ' + sel.options[sel.selectedIndex].text + '.');
    });
  }

  // Settings that go into exported packages: the server default, not this person's choice.
  function packageTheme() {
    var cfg = R.config;
    return { mode: cfg.appearance.default, colors: cfg.customColors.colors };
  }

  function showPreview(activity, label) {
    var wrap = $('preview-wrap');
    clear(wrap);
    var frame = el('iframe', { src: 'preview.html', title: 'Student preview: ' + label, className: 'preview-frame' });
    frame.addEventListener('load', function () {
      var win = frame.contentWindow;
      var host = win.document.getElementById('rb-player');
      win.RememberryPlayer.start(host, activity, { preview: true, noAutoFocus: true, theme: themeForPreview() });
    });
    wrap.appendChild(frame);
  }

  function previewItem() {
    var item = state.project.items[state.selected];
    if (!item) { status('Select an item to preview.'); return; }
    var problems = M.itemProblems(item);
    if (problems.length) { status('This item is not ready to preview: ' + problems[0]); return; }
    var p = M.toActivity(state.project, assetUrl);
    p.title = p.title || 'Untitled activity';
    p.items = [p.items[state.selected]];
    showPreview(p, 'item ' + (state.selected + 1));
    status('Preview updated.');
  }

  function previewAll() {
    var p = M.toActivity(state.project, assetUrl);
    p.title = p.title || 'Untitled activity';
    var ready = p.items.filter(function (it, i) { return M.itemProblems(state.project.items[i]).length === 0; });
    var skipped = p.items.length - ready.length;
    if (ready.length === 0) { status('No items are ready to preview yet.'); return; }
    p.items = ready;
    showPreview(p, 'whole activity');
    status(skipped ? 'Preview updated. ' + skipped + ' unfinished item(s) left out.' : 'Preview updated.');
  }

  // ---------- project actions ----------

  function newProject() {
    var go = function () { setProject(M.newProject()); status('Started a new project.'); $('f-title').focus(); };
    if (state.project.items.length === 0 && !state.project.title) { go(); return; }
    confirmDialog('Start a new project?', 'This clears the project you are editing. Save it to your computer first if you want to keep it.', 'Start new')
      .then(function (yes) { if (yes) go(); });
  }

  function openProject(file) {
    if (!file) return;
    if (file.size > M.LIMITS.projectBytes) { status('That file is too large to be a Rememberry project.'); return; }
    file.text().then(function (text) {
      var project = M.parseProjectText(text);
      var go = function () { setProject(project); status('Opened "' + (project.title || file.name) + '" with ' + project.items.length + ' item(s).'); };
      if (state.project.items.length === 0) { go(); return; }
      return confirmDialog('Open this project?', 'It replaces the project you are editing. Save that one first if you want to keep it.', 'Open')
        .then(function (yes) { if (yes) go(); });
    }).catch(function (err) {
      status(err && err.message ? err.message : 'That file could not be opened.');
    });
  }

  function saveProject() {
    download(M.serializeProject(state.project), R.scorm.slug(state.project.title) + '.rememberry.json', 'application/json');
    status('Project saved to your computer. Open it later with "Open project".');
  }

  function exportPackage() {
    try {
      var pkg = R.scorm.buildPackage(state.project, R.playerAssets, undefined, packageTheme());
      download(pkg.bytes, pkg.fileName, 'application/zip');
      status('Exported ' + pkg.fileName + '. In Canvas, add it as a SCORM package.');
    } catch (err) {
      if (err.problems) showProblems(err.problems);
      else status(err.message || 'Export failed.');
    }
  }

  function showProblems(problems) {
    var list = $('problem-list');
    clear(list);
    problems.forEach(function (p) {
      if (p.index < 0) {
        list.appendChild(el('li', { text: p.message }));
      } else {
        list.appendChild(el('li', null, [el('button', {
          type: 'button', className: 'link-btn', text: 'Item ' + (p.index + 1) + ': ' + p.message,
          onClick: function () { $('dlg-problems').close(); selectItem(p.index, true); }
        })]));
      }
    });
    $('dlg-problems').showModal();
    $('problems-close').focus();
  }

  // ---------- import ----------

  function bindImport() {
    var dlg = $('dlg-import');
    $('btn-import').addEventListener('click', function () {
      $('import-text').value = '';
      $('import-result').textContent = '';
      dlg.showModal();
      $('import-text').focus();
    });
    $('import-cancel').addEventListener('click', function () { dlg.close(); });
    $('import-go').addEventListener('click', function () {
      var room = M.LIMITS.items - state.project.items.length;
      var result = R.importer.parseFlashcards($('import-text').value, room);
      if (result.items.length === 0) {
        $('import-result').textContent = 'No cards found. Check that each line has a front and back separated by a tab, :: or |.';
        return;
      }
      var at = state.project.items.length;
      Array.prototype.push.apply(state.project.items, result.items);
      state.selected = at;
      dlg.close();
      changed(true);
      var msg = 'Added ' + result.items.length + ' flashcard(s).';
      if (result.skipped.length) msg += ' Skipped line(s): ' + result.skipped.slice(0, 10).join(', ') + (result.skipped.length > 10 ? ' and more.' : '.');
      status(msg);
    });
  }

  // ---------- storage controls ----------

  function bindStorage() {
    var box = $('opt-autosave');
    if (!R.storage.available()) {
      box.checked = false;
      box.disabled = true;
      $('btn-clear-draft').hidden = true;
      $('storage-text').textContent = 'This browser is not keeping drafts. Use Save project to keep your work.';
      state.prefs.autosave = false;
      return;
    }
    box.checked = state.prefs.autosave;
    box.addEventListener('change', function () {
      state.prefs.autosave = box.checked;
      R.storage.savePrefs(state.prefs);
      if (box.checked) {
        R.storage.saveDraft(state.project);
        status('Your draft will be kept in this browser.');
      } else {
        R.storage.clearDraft().then(function () {
          status('Draft cleared. Nothing will be kept in this browser; use Save project to keep your work.');
        });
      }
    });
    $('btn-clear-draft').addEventListener('click', function () {
      clearTimeout(state.saveTimer);
      state.prefs.autosave = false;
      box.checked = false;
      R.storage.savePrefs(state.prefs);
      R.storage.clearDraft().then(function () {
        status('Saved draft cleared from this browser, and drafts are turned off. Your open project stays on screen until you close this tab.');
      });
    });
  }

  // ---------- start ----------

  function init() {
    state.prefs = R.storage.loadPrefs();
    state.project = M.newProject();
    state.selected = -1;
    $('app-version').textContent = R.scorm.APP_VERSION;

    bindSettings();
    bindSymbols();
    bindImport();
    bindStorage();
    bindAppearance();
    Array.prototype.forEach.call(document.querySelectorAll('[data-add]'), function (b) {
      b.addEventListener('click', function () { addItem(b.getAttribute('data-add')); });
    });
    $('btn-new').addEventListener('click', newProject);
    $('btn-open').addEventListener('click', function () { $('file-open').value = ''; $('file-open').click(); });
    $('file-open').addEventListener('change', function (e) { openProject(e.target.files[0]); });
    $('btn-save').addEventListener('click', saveProject);
    $('btn-export').addEventListener('click', exportPackage);
    $('btn-preview-item').addEventListener('click', previewItem);
    $('btn-preview-all').addEventListener('click', previewAll);
    $('problems-close').addEventListener('click', function () { $('dlg-problems').close(); });

    renderSettings();
    renderList();
    renderEditor();
    if (state.prefs.autosave) {
      R.storage.loadDraft().then(function (draft) {
        if (!draft) return;
        // Only restore if nothing has been typed yet in this tab.
        if (state.project.items.length || state.project.title) return;
        state.project = draft;
        state.selected = draft.items.length ? 0 : -1;
        renderSettings();
        renderList();
        renderEditor();
        status('Restored your draft from this browser.');
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
