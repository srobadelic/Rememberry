/*
 * Rememberry - applies the appearance and colors before the page draws, so
 * there is no flash of the wrong theme. Loaded in the <head> of the editor,
 * after rememberry.config.js and js/theme.js.
 *
 * Copyright (c) 2026 Rememberry contributors. MIT License.
 */
(function () {
  'use strict';
  var T = window.Rememberry.theme;
  var config = T.normalizeConfig(window.REMEMBERRY_CONFIG);
  var mode = config.appearance.default;
  if (config.appearance.allowUserChoice) {
    try {
      var prefs = JSON.parse(localStorage.getItem('rememberry:prefs:v1') || '{}');
      if (prefs && T.MODES.indexOf(prefs.appearance) >= 0) mode = prefs.appearance;
    } catch (e) { /* storage blocked or bad data: use the default */ }
  }
  T.apply(document, mode, config.customColors.colors);
  window.Rememberry.config = config;
  window.Rememberry.appearance = mode;

  if (config.ignored.length) {
    console.warn('Rememberry config: ignored unknown or invalid colors: ' + config.ignored.join(', '));
  }
  if (config.customColors.enabled) {
    T.contrastWarnings(config.customColors.colors).forEach(function (w) {
      console.warn('Rememberry custom colors: ' + w);
    });
  }
})();
