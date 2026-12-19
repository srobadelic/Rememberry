/*
 * Rememberry - appearance (System, Light, Dark) and optional custom colors.
 *
 * Used by the editor, the preview and exported packages. Settings come from
 * rememberry.config.js on the server (see that file). Only #RRGGBB colors for
 * known names are applied, through CSS custom properties, so a mistake in the
 * config cannot inject styles or script.
 *
 * Copyright (c) 2026 Rememberry contributors. MIT License.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.Rememberry = root.Rememberry || {};
    root.Rememberry.theme = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MODES = ['system', 'light', 'dark'];

  // Config name -> CSS custom property. The defaults are the neutral palette.
  var COLORS = Object.freeze({
    primary:      { prop: '--river',     fallback: '#263F50', role: 'Primary color: headers, buttons, headings' },
    primaryDark:  { prop: '--basalt',    fallback: '#182630', role: 'Dark base color: body text, dark-mode background' },
    accent:       { prop: '--moss',      fallback: '#9ABDD2', role: 'Bright accent: Export button, highlights, progress' },
    accentLight:  { prop: '--lichen',    fallback: '#C1D8E6', role: 'Light accent: badges, dark-mode headings and links' },
    secondary:    { prop: '--bluebird',  fallback: '#92B6CA', role: 'Secondary accent: notices' },
    success:      { prop: '--evergreen', fallback: '#23684E', role: 'Correct answers' },
    neutralDark:  { prop: '--granite',   fallback: '#53616B', role: 'Muted text, wrong-answer borders' },
    neutralLight: { prop: '--mica',      fallback: '#CBD6DE', role: 'Borders and lines' },
    surface:      { prop: '--cloud',     fallback: '#EDF1F4', role: 'Page background and light panels' },
    link:         { prop: '--clover',    fallback: '#285674', role: 'Links on light backgrounds' },
    background:   { prop: '--snow',      fallback: '#FFFFFF', role: 'Panels and cards; text on dark colors' }
  });

  var HEX = /^#[0-9a-fA-F]{6}$/;

  /** Returns a clean config: { appearance: { default, allowUserChoice }, customColors: { enabled, colors } }. */
  function normalizeConfig(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    var a = raw.appearance && typeof raw.appearance === 'object' ? raw.appearance : {};
    var c = raw.customColors && typeof raw.customColors === 'object' ? raw.customColors : {};
    var colors = {};
    var ignored = [];
    if (c.colors && typeof c.colors === 'object') {
      Object.keys(c.colors).forEach(function (k) {
        if (COLORS[k] && HEX.test(c.colors[k])) colors[k] = c.colors[k].toUpperCase();
        else ignored.push(k);
      });
    }
    return {
      appearance: {
        default: MODES.indexOf(a.default) >= 0 ? a.default : 'system',
        allowUserChoice: a.allowUserChoice !== false
      },
      customColors: { enabled: c.enabled === true, colors: c.enabled === true ? colors : {} },
      ignored: ignored
    };
  }

  function systemPrefersDark(win) {
    try { return !!(win.matchMedia && win.matchMedia('(prefers-color-scheme: dark)').matches); } catch (e) { return false; }
  }

  /** 'system' | 'light' | 'dark' -> 'light' | 'dark' */
  function resolve(mode, win) {
    if (mode === 'light' || mode === 'dark') return mode;
    return systemPrefersDark(win || self) ? 'dark' : 'light';
  }

  var listeners = [];

  /**
   * Applies a mode and custom colors to a document. In 'system' mode the page
   * follows the operating system's setting as it changes.
   */
  function apply(doc, mode, colors) {
    var win = doc.defaultView || self;
    var rootEl = doc.documentElement;
    rootEl.setAttribute('data-theme', resolve(mode, win));
    rootEl.setAttribute('data-appearance', MODES.indexOf(mode) >= 0 ? mode : 'system');
    Object.keys(COLORS).forEach(function (k) {
      if (colors && HEX.test(colors[k] || '')) rootEl.style.setProperty(COLORS[k].prop, colors[k]);
      else rootEl.style.removeProperty(COLORS[k].prop);
    });
    listeners.forEach(function (l) { if (l.doc === doc) l.mq.removeEventListener('change', l.fn); });
    listeners = listeners.filter(function (l) { return l.doc !== doc; });
    if (mode !== 'light' && mode !== 'dark' && win.matchMedia) {
      var mq = win.matchMedia('(prefers-color-scheme: dark)');
      var fn = function () { rootEl.setAttribute('data-theme', mq.matches ? 'dark' : 'light'); };
      mq.addEventListener('change', fn);
      listeners.push({ doc: doc, mq: mq, fn: fn });
    }
  }

  function luminance(hex) {
    var c = [1, 3, 5].map(function (i) {
      var v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }

  function contrast(a, b) {
    var x = luminance(a), y = luminance(b);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }

  /** Text pairs the design relies on that fall under WCAG AA 4.5:1 with these colors. */
  function contrastWarnings(colors) {
    var get = function (k) { return (colors && colors[k]) || COLORS[k].fallback; };
    var pairs = [
      ['background', 'primary', 'text on buttons and headers'],
      ['primaryDark', 'background', 'body text'],
      ['primaryDark', 'surface', 'text on the page background'],
      ['neutralDark', 'background', 'muted text'],
      ['link', 'background', 'links'],
      ['primaryDark', 'accent', 'Export button text'],
      ['background', 'primaryDark', 'dark-mode text'],
      ['accentLight', 'primary', 'dark-mode headings on panels']
    ];
    var out = [];
    pairs.forEach(function (p) {
      var r = contrast(get(p[0]), get(p[1]));
      if (r < 4.5) out.push(p[2] + ' (' + p[0] + ' on ' + p[1] + ') is ' + r.toFixed(2) + ':1, below 4.5:1');
    });
    return out;
  }

  return {
    MODES: MODES,
    COLORS: COLORS,
    normalizeConfig: normalizeConfig,
    resolve: resolve,
    apply: apply,
    contrast: contrast,
    contrastWarnings: contrastWarnings
  };
});
