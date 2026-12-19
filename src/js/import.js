/*
 * Rememberry - turn pasted text into flashcards.
 *
 * One card per line. Front and back are separated by a tab (the format most
 * flashcard tools export), "::" or " | ". Everything stays on this device.
 *
 * Copyright (c) 2026 Rememberry contributors. MIT License.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./model.js'));
  } else {
    root.Rememberry = root.Rememberry || {};
    root.Rememberry.importer = factory(root.Rememberry.model);
  }
})(typeof self !== 'undefined' ? self : this, function (model) {
  'use strict';

  var SEPARATORS = ['\t', '::', ' | '];
  var MAX_INPUT = 500000;

  function splitLine(line) {
    for (var i = 0; i < SEPARATORS.length; i++) {
      var at = line.indexOf(SEPARATORS[i]);
      if (at > 0) {
        return [line.slice(0, at), line.slice(at + SEPARATORS[i].length)];
      }
    }
    return null;
  }

  /**
   * Returns { items: [flashcard], skipped: [lineNumber] }.
   * `room` caps how many cards can be added.
   */
  function parseFlashcards(text, room) {
    var limit = typeof room === 'number' ? room : model.LIMITS.items;
    var items = [];
    var skipped = [];
    var lines = String(text || '').slice(0, MAX_INPUT).replace(/\r\n?/g, '\n').split('\n');
    lines.forEach(function (line, i) {
      if (line.trim() === '') return;
      var parts = splitLine(line);
      if (!parts) { skipped.push(i + 1); return; }
      var front = model.cleanText(parts[0], model.LIMITS.text);
      var back = model.cleanText(parts[1], model.LIMITS.text);
      if (!front || !back) { skipped.push(i + 1); return; }
      if (items.length >= limit) { skipped.push(i + 1); return; }
      var card = model.newItem('flashcard');
      card.front = front;
      card.back = back;
      items.push(card);
    });
    return { items: items, skipped: skipped };
  }

  return { parseFlashcards: parseFlashcards, SEPARATORS: SEPARATORS };
});
