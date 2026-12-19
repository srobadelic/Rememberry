/*
 * Rememberry learner player.
 *
 * Runs inside the exported SCORM package and inside the editor preview.
 * Rules this file follows:
 *   - all text is placed with textContent, never parsed as HTML;
 *   - no network calls of any kind;
 *   - the SCORM API is used only for status, score and session time,
 *     and learner name and ID are never read.
 *
 * Copyright (c) 2026 Rememberry contributors. MIT License.
 */
(function (root) {
  'use strict';

  // ---------- small DOM helpers ----------

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'text') node.textContent = v;
        else if (k === 'className') node.className = v;
        else if (k === 'onClick') node.addEventListener('click', v);
        else if (k === 'onChange') node.addEventListener('change', v);
        else if (k === 'onInput') node.addEventListener('input', v);
        else if (k === 'onKeydown') node.addEventListener('keydown', v);
        else node.setAttribute(k, v === true ? '' : String(v));
      });
    }
    (children || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function randInt(n) {
    if (root.crypto && root.crypto.getRandomValues) {
      var a = new Uint32Array(1);
      root.crypto.getRandomValues(a);
      return a[0] % n;
    }
    return Math.floor(Math.random() * n);
  }

  function shuffled(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = randInt(i + 1);
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  var uid = 0;
  function nextId(prefix) { uid += 1; return 'rb-' + prefix + '-' + uid; }

  // ---------- pictures and sound ----------

  // Returns a node with the slot's picture and sound, or null.
  // Pictures carry alt text (empty for decorative ones); sound always has a transcript.
  function mediaBlock(slot) {
    if (!slot || (!slot.image && !slot.audio)) return null;
    var box = el('div', { className: 'rb-media' });
    if (slot.image) {
      box.appendChild(el('img', { className: 'rb-image', src: slot.image.src, alt: slot.image.decorative ? '' : slot.image.alt, decoding: 'async' }));
    }
    if (slot.audio) {
      var a = slot.audio;
      var other = a.lang && a.lang !== 'en';
      var audio = el('audio', { className: 'rb-audio', controls: true, preload: 'metadata', src: a.src });
      box.appendChild(el('div', { className: 'rb-sound' }, [
        el('p', { className: 'rb-sound-label', text: other ? 'Listen (' + a.langName + ')' : 'Listen' }),
        audio,
        el('details', { className: 'rb-transcript' }, [
          el('summary', { text: other ? 'Show transcript (' + a.langName + ')' : 'Show transcript' }),
          el('p', { text: a.transcript, lang: a.lang || 'en', dir: 'auto' })
        ]),
        a.translation ? el('details', { className: 'rb-transcript' }, [
          el('summary', { text: 'Show English translation' }),
          el('p', { text: a.translation, lang: 'en' })
        ]) : null
      ]));
    }
    return box;
  }

  function slotOf(item, name) { return item.media ? item.media[name] : null; }

  // ---------- SCORM 1.2 ----------

  function findScormApi(win) {
    function search(w) {
      var tries = 0;
      try {
        while (w && !w.API && w.parent && w.parent !== w && tries < 10) {
          tries += 1;
          w = w.parent;
        }
        return w && w.API ? w.API : null;
      } catch (e) {
        return null; // cross-origin frame we are not allowed to read
      }
    }
    var api = search(win);
    if (!api) {
      try {
        if (win.opener) api = search(win.opener);
      } catch (e2) { api = null; }
    }
    return api;
  }

  function scormTime(ms) {
    var total = Math.max(0, Math.round(ms / 1000));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    var pad = function (n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; };
    return pad(Math.min(h, 9999), 4) + ':' + pad(m, 2) + ':' + pad(s, 2);
  }

  function Lms(api) {
    this.api = api || null;
    this.active = false;
    this.finished = false;
    this.started = Date.now();
  }
  Lms.prototype.call = function (fn) {
    if (!this.api || typeof this.api[fn] !== 'function') return '';
    try {
      return this.api[fn].apply(this.api, Array.prototype.slice.call(arguments, 1));
    } catch (e) {
      return '';
    }
  };
  Lms.prototype.init = function () {
    if (!this.api) return;
    this.active = String(this.call('LMSInitialize', '')) === 'true';
    if (!this.active) return;
    var status = String(this.call('LMSGetValue', 'cmi.core.lesson_status'));
    if (status === '' || status === 'not attempted') {
      this.call('LMSSetValue', 'cmi.core.lesson_status', 'incomplete');
    }
    this.call('LMSCommit', '');
  };
  Lms.prototype.report = function (result) {
    if (!this.active || this.finished) return;
    if (result.graded) {
      this.call('LMSSetValue', 'cmi.core.score.min', '0');
      this.call('LMSSetValue', 'cmi.core.score.max', '100');
      this.call('LMSSetValue', 'cmi.core.score.raw', String(result.score));
      this.call('LMSSetValue', 'cmi.core.lesson_status', result.passed ? 'passed' : 'failed');
    } else {
      this.call('LMSSetValue', 'cmi.core.lesson_status', 'completed');
    }
    this.call('LMSCommit', '');
  };
  Lms.prototype.finish = function () {
    if (!this.active || this.finished) return;
    this.call('LMSSetValue', 'cmi.core.session_time', scormTime(Date.now() - this.started));
    this.call('LMSSetValue', 'cmi.core.exit', '');
    this.call('LMSCommit', '');
    this.call('LMSFinish', '');
    this.finished = true;
  };

  // ---------- answer checking ----------

  function normalizeAnswer(s, caseSensitive) {
    var t = String(s).trim().replace(/\s+/g, ' ');
    return caseSensitive ? t : t.toLowerCase();
  }

  function sameSet(a, b) {
    if (a.length !== b.length) return false;
    var sa = a.slice().sort();
    var sb = b.slice().sort();
    for (var i = 0; i < sa.length; i++) if (sa[i] !== sb[i]) return false;
    return true;
  }

  // ---------- player ----------

  function Player(container, activity, options) {
    this.container = container;
    this.activity = activity;
    this.options = options || {};
    this.lms = new Lms(this.options.api);
    this.best = null;
  }

  Player.prototype.begin = function () {
    var items = this.activity.items.slice();
    if (this.activity.settings.shuffleItems) items = shuffled(items);
    this.queue = items;
    this.position = 0;
    this.questionCount = items.filter(function (i) { return i.type !== 'flashcard'; }).length;
    this.correct = 0;
    this.answered = 0;
    this.cardsReviewed = 0;
    this.requeued = {};
    this.renderItem();
  };

  Player.prototype.shell = function (bodyNodes) {
    clear(this.container);
    var a = this.activity;
    var header = el('header', { className: 'rb-header' }, [
      el('h1', { className: 'rb-title', text: a.title }),
      a.description ? el('p', { className: 'rb-desc', text: a.description }) : null
    ]);
    if (this.options.preview) {
      header.appendChild(el('p', { className: 'rb-preview-note', text: 'Preview. Nothing is sent to Canvas.' }));
    }
    this.container.appendChild(header);
    var section = el('section', { className: 'rb-body' }, bodyNodes);
    this.container.appendChild(section);
    return section;
  };

  Player.prototype.progressNode = function () {
    var total = this.queue.length;
    var current = Math.min(this.position + 1, total);
    var wrap = el('div', { className: 'rb-progress' }, [
      el('span', { className: 'rb-progress-label', text: 'Item ' + current + ' of ' + total })
    ]);
    var bar = el('div', {
      className: 'rb-progress-bar', role: 'progressbar',
      'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(this.position),
      'aria-label': 'Progress'
    }, [el('div', { className: 'rb-progress-fill' })]);
    bar.firstChild.style.width = (total ? (this.position / total) * 100 : 0) + '%';
    wrap.appendChild(bar);
    return wrap;
  };

  Player.prototype.focusHeading = function (node) {
    if (!node) return;
    node.setAttribute('tabindex', '-1');
    if (this.options.noAutoFocus) return;
    try { node.focus({ preventScroll: false }); } catch (e) { node.focus(); }
  };

  Player.prototype.renderItem = function () {
    if (this.position >= this.queue.length) { this.renderEnd(); return; }
    var item = this.queue[this.position];
    var renderers = {
      flashcard: this.renderFlashcard, mc: this.renderChoice, multi: this.renderChoice,
      tf: this.renderTrueFalse, fill: this.renderFill, match: this.renderMatch
    };
    renderers[item.type].call(this, item);
  };

  Player.prototype.next = function () {
    this.position += 1;
    this.renderItem();
  };

  // Flashcards: flip, then "Again" puts the card back a few places later.
  Player.prototype.renderFlashcard = function (item) {
    var self = this;
    var heading = el('h2', { className: 'rb-item-type', text: 'Flashcard' });
    var faceId = nextId('face');
    var face = el('div', { className: 'rb-card', id: faceId }, [
      el('p', { className: 'rb-card-label', text: 'Front' }),
      mediaBlock(slotOf(item, 'front')),
      item.front ? el('p', { className: 'rb-card-text', text: item.front }) : null
    ]);
    var actions = el('div', { className: 'rb-actions' });
    var live = el('div', { className: 'rb-live', 'aria-live': 'polite' });

    var flip = el('button', {
      type: 'button', className: 'rb-btn rb-btn-primary', 'aria-controls': faceId, text: 'Show answer',
      onClick: function () {
        face.classList.add('rb-card-flipped');
        clear(face);
        face.appendChild(el('p', { className: 'rb-card-label', text: 'Back' }));
        var backMedia = mediaBlock(slotOf(item, 'back'));
        if (backMedia) face.appendChild(backMedia);
        if (item.back) face.appendChild(el('p', { className: 'rb-card-text', text: item.back }));
        if (item.explanation) face.appendChild(el('p', { className: 'rb-explanation', text: item.explanation }));
        var backSlot = slotOf(item, 'back');
        var spoken = [item.back, backSlot && backSlot.image && !backSlot.image.decorative ? 'Picture: ' + backSlot.image.alt : ''];
        live.textContent = 'Answer: ' + spoken.filter(Boolean).join('. ');
        clear(actions);
        actions.appendChild(el('p', { className: 'rb-hint', text: 'Did you remember it?' }));
        var again = el('button', {
          type: 'button', className: 'rb-btn', text: 'Not yet, show again later',
          onClick: function () {
            var count = self.requeued[item.id] || 0;
            if (count < 3) {
              self.requeued[item.id] = count + 1;
              var at = Math.min(self.queue.length, self.position + 4);
              self.queue.splice(at, 0, item);
            }
            self.cardsReviewed += 1;
            self.next();
          }
        });
        var got = el('button', {
          type: 'button', className: 'rb-btn rb-btn-primary', text: 'Got it',
          onClick: function () { self.cardsReviewed += 1; self.next(); }
        });
        actions.appendChild(got);
        actions.appendChild(again);
        got.focus();
      }
    });
    actions.appendChild(flip);
    this.shell([this.progressNode(), heading, el('div', { className: 'rb-card-stage' }, [face]), actions, live]);
    this.focusHeading(heading);
  };

  // Shared "check, then show feedback and Next" flow for questions.
  Player.prototype.questionFrame = function (item, label, fieldNodes, evaluate) {
    var self = this;
    var heading = el('h2', { className: 'rb-item-type', text: label });
    var feedback = el('div', { className: 'rb-feedback', 'aria-live': 'polite' });
    var actions = el('div', { className: 'rb-actions' });
    var error = el('p', { className: 'rb-error', 'aria-live': 'assertive' });
    var form = el('form', { className: 'rb-question', novalidate: true }, fieldNodes.concat([error, feedback, actions]));
    var check = el('button', { type: 'submit', className: 'rb-btn rb-btn-primary', text: 'Check answer' });
    actions.appendChild(check);
    var done = false;

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (done) return;
      var result = evaluate();
      if (result.incomplete) { error.textContent = result.incomplete; return; }
      error.textContent = '';
      done = true;
      self.answered += 1;
      if (result.correct) self.correct += 1;
      Array.prototype.forEach.call(form.querySelectorAll('input, select'), function (i) { i.disabled = true; });
      clear(feedback);
      feedback.className = 'rb-feedback ' + (result.correct ? 'rb-correct' : 'rb-incorrect');
      feedback.appendChild(el('p', { className: 'rb-verdict', text: result.correct ? 'Correct.' : 'Not quite.' }));
      if (!result.correct && result.answerText) {
        feedback.appendChild(el('p', { text: 'Correct answer: ' + result.answerText }));
      }
      if (item.explanation) feedback.appendChild(el('p', { className: 'rb-explanation', text: item.explanation }));
      clear(actions);
      var isLast = self.position + 1 >= self.queue.length;
      var nextBtn = el('button', {
        type: 'button', className: 'rb-btn rb-btn-primary', text: isLast ? 'See results' : 'Next',
        onClick: function () { self.next(); }
      });
      actions.appendChild(nextBtn);
      nextBtn.focus();
    });

    this.shell([this.progressNode(), heading, form]);
    this.focusHeading(heading);
  };

  Player.prototype.renderChoice = function (item) {
    var multi = item.type === 'multi';
    var name = nextId('q');
    var choices = this.activity.settings.shuffleChoices ? shuffled(item.choices) : item.choices.slice();
    var inputs = [];
    var list = el('div', { className: 'rb-choices' });
    choices.forEach(function (c) {
      var id = nextId('c');
      var input = el('input', { type: multi ? 'checkbox' : 'radio', name: name, id: id });
      input._choice = c;
      inputs.push(input);
      list.appendChild(el('div', { className: 'rb-choice' }, [input, el('label', { 'for': id, text: c.text })]));
    });
    var legend = el('legend', { className: 'rb-prompt', text: item.prompt });
    var fieldset = el('fieldset', null, [
      legend,
      mediaBlock(slotOf(item, 'prompt')),
      multi ? el('p', { className: 'rb-hint', text: 'Select all that apply.' }) : null,
      list
    ]);
    this.questionFrame(item, multi ? 'Choose all that apply' : 'Multiple choice', [fieldset], function () {
      var picked = inputs.filter(function (i) { return i.checked; });
      if (picked.length === 0) return { incomplete: multi ? 'Select at least one answer.' : 'Select an answer.' };
      var correctTexts = item.choices.filter(function (c) { return c.correct; }).map(function (c) { return c.text; });
      var pickedTexts = picked.map(function (i) { return i._choice.text; });
      inputs.forEach(function (i) {
        if (i._choice.correct) i.parentNode.classList.add('rb-choice-correct');
        else if (i.checked) i.parentNode.classList.add('rb-choice-wrong');
      });
      return { correct: sameSet(pickedTexts, correctTexts), answerText: correctTexts.join('; ') };
    });
  };

  Player.prototype.renderTrueFalse = function (item) {
    var name = nextId('q');
    var mk = function (value, label) {
      var id = nextId('c');
      var input = el('input', { type: 'radio', name: name, id: id, value: value });
      return { input: input, row: el('div', { className: 'rb-choice' }, [input, el('label', { 'for': id, text: label })]) };
    };
    var t = mk('true', 'True');
    var f = mk('false', 'False');
    var fieldset = el('fieldset', null, [
      el('legend', { className: 'rb-prompt', text: item.prompt }),
      mediaBlock(slotOf(item, 'prompt')),
      el('div', { className: 'rb-choices' }, [t.row, f.row])
    ]);
    this.questionFrame(item, 'True or false', [fieldset], function () {
      if (!t.input.checked && !f.input.checked) return { incomplete: 'Select True or False.' };
      var chose = t.input.checked;
      (item.answer ? t : f).row.classList.add('rb-choice-correct');
      if (chose !== item.answer) (chose ? t : f).row.classList.add('rb-choice-wrong');
      return { correct: chose === item.answer, answerText: item.answer ? 'True' : 'False' };
    });
  };

  Player.prototype.renderFill = function (item) {
    var id = nextId('fill');
    var input = el('input', { type: 'text', id: id, autocomplete: 'off', spellcheck: 'false', className: 'rb-text-input', maxlength: '300' });
    var nodes = [
      el('label', { 'for': id, className: 'rb-prompt', text: item.prompt }),
      mediaBlock(slotOf(item, 'prompt')),
      input
    ];
    this.questionFrame(item, 'Fill in the blank', nodes, function () {
      if (input.value.trim() === '') return { incomplete: 'Type an answer.' };
      var given = normalizeAnswer(input.value, item.caseSensitive);
      var ok = item.answers.some(function (a) { return normalizeAnswer(a, item.caseSensitive) === given; });
      return { correct: ok, answerText: item.answers[0] };
    });
  };

  Player.prototype.renderMatch = function (item) {
    var rights = shuffled(item.pairs.map(function (p) { return p.right; }));
    var rows = [];
    var table = el('div', { className: 'rb-match' });
    item.pairs.forEach(function (p) {
      var id = nextId('m');
      var select = el('select', { id: id, className: 'rb-select' }, [el('option', { value: '', text: 'Choose...' })]);
      rights.forEach(function (r, i) { select.appendChild(el('option', { value: String(i), text: r })); });
      rows.push({ pair: p, select: select });
      table.appendChild(el('div', { className: 'rb-match-row' }, [
        el('label', { 'for': id, className: 'rb-match-left', text: p.left }), select
      ]));
    });
    var fieldset = el('fieldset', null, [
      el('legend', { className: 'rb-prompt', text: item.prompt || 'Match each item to its pair.' }),
      mediaBlock(slotOf(item, 'prompt')),
      table
    ]);
    this.questionFrame(item, 'Matching', [fieldset], function () {
      if (rows.some(function (r) { return r.select.value === ''; })) return { incomplete: 'Choose a match for every item.' };
      var allRight = true;
      rows.forEach(function (r) {
        var ok = rights[parseInt(r.select.value, 10)] === r.pair.right;
        if (!ok) allRight = false;
        r.select.parentNode.classList.add(ok ? 'rb-choice-correct' : 'rb-choice-wrong');
      });
      var key = item.pairs.map(function (p) { return p.left + ' = ' + p.right; }).join('; ');
      return { correct: allRight, answerText: key };
    });
  };

  Player.prototype.renderEnd = function () {
    var self = this;
    var s = this.activity.settings;
    var graded = s.mode === 'graded' && this.questionCount > 0;
    var score = this.questionCount ? Math.round((this.correct / this.questionCount) * 100) : 100;
    var passed = score >= s.passingScore;
    if (graded) {
      if (this.best === null || score > this.best) this.best = score;
      var reportScore = this.best;
      this.lms.report({ graded: true, score: reportScore, passed: reportScore >= s.passingScore });
    } else {
      this.lms.report({ graded: false });
    }

    var heading = el('h2', { className: 'rb-end-title', text: 'You finished!' });
    var ring = el('div', { className: 'rb-ring', 'aria-hidden': 'true' }, [
      el('div', { className: 'rb-ring-inner', text: this.questionCount > 0 ? score + '%' : '\u2713' })
    ]);
    ring.style.setProperty('--pct', String(this.questionCount > 0 ? score : 100));
    var nodes = [heading, ring];
    if (this.questionCount > 0) {
      nodes.push(el('p', { className: 'rb-score', text: 'You answered ' + this.correct + ' of ' + this.questionCount + ' questions correctly (' + score + '%).' }));
    }
    if (this.cardsReviewed > 0) {
      nodes.push(el('p', { text: 'Flashcards reviewed: ' + this.cardsReviewed + '.' }));
    }
    if (graded) {
      nodes.push(el('p', { className: passed ? 'rb-pass' : 'rb-fail',
        text: passed ? 'You reached the passing score of ' + s.passingScore + '%.' : 'The passing score is ' + s.passingScore + '%.' }));
      if (this.best !== score) nodes.push(el('p', { text: 'Your best score this session, ' + this.best + '%, is the one recorded.' }));
    }
    var actions = el('div', { className: 'rb-actions' });
    if (s.allowRetry) {
      actions.appendChild(el('button', {
        type: 'button', className: 'rb-btn rb-btn-primary', text: 'Start again',
        onClick: function () { self.begin(); }
      }));
    }
    nodes.push(actions);
    this.shell([el('div', { className: 'rb-end' }, nodes)]);
    this.focusHeading(heading);
  };

  function start(container, activity, options) {
    if (!container) return null;
    if (!activity || !Array.isArray(activity.items) || activity.items.length === 0) {
      clear(container);
      container.appendChild(el('p', { text: 'This activity has no items.' }));
      return null;
    }
    var t = options && options.theme;
    if (t && root.Rememberry && root.Rememberry.theme) {
      root.Rememberry.theme.apply(container.ownerDocument, t.mode, t.colors);
    }
    var player = new Player(container, activity, options);
    player.lms.init();
    var finish = function () { player.lms.finish(); };
    root.addEventListener('pagehide', finish);
    root.addEventListener('beforeunload', finish);
    player.begin();
    return player;
  }

  root.RememberryPlayer = {
    start: start,
    findScormApi: findScormApi,
    _test: { normalizeAnswer: normalizeAnswer, sameSet: sameSet, scormTime: scormTime }
  };
})(typeof self !== 'undefined' ? self : this);
