/*
 * Rememberry - SCORM 1.2 package builder.
 *
 * Builds the files of a self-contained SCORM 1.2 package. The package:
 *   - contains no network code and a Content Security Policy that blocks
 *     all network requests (connect-src 'none');
 *   - stores the activity as data (JSON.stringify output), never as markup;
 *   - never reads learner name or ID from the LMS.
 *
 * Copyright (c) 2026 Rememberry contributors. MIT License.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./model.js'), require('./zip.js'));
  } else {
    root.Rememberry = root.Rememberry || {};
    root.Rememberry.scorm = factory(root.Rememberry.model, root.Rememberry.zip);
  }
})(typeof self !== 'undefined' ? self : this, function (model, zip) {
  'use strict';

  var APP_VERSION = '0.5.0';

  var PACKAGE_CSP = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "media-src 'self'",
    "font-src 'self'",
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'"
  ].join('; ');

  function xmlEscape(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  /** JSON that is safe to place in a .js file (no HTML or line-separator surprises). */
  function jsData(value) {
    return JSON.stringify(value)
      .replace(/</g, '\\u003c')
      .replace(/>/g, '\\u003e')
      .replace(/&/g, '\\u0026')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  }

  function manifest(activity, identifier, files) {
    var title = xmlEscape(activity.title);
    var fileList = files.map(function (f) {
      return '        <file href="' + xmlEscape(f) + '"/>';
    }).join('\n');
    return '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<manifest identifier="' + identifier + '" version="1.0"\n' +
      '  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"\n' +
      '  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"\n' +
      '  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"\n' +
      '  xsi:schemaLocation="http://www.imsproject.org/xsd/imscp_rootv1p1p2 imscp_rootv1p1p2.xsd http://www.imsglobal.org/xsd/imsmd_rootv1p2p1 imsmd_rootv1p2p1.xsd http://www.adlnet.org/xsd/adlcp_rootv1p2 adlcp_rootv1p2.xsd">\n' +
      '  <metadata>\n' +
      '    <schema>ADL SCORM</schema>\n' +
      '    <schemaversion>1.2</schemaversion>\n' +
      '  </metadata>\n' +
      '  <organizations default="org-1">\n' +
      '    <organization identifier="org-1">\n' +
      '      <title>' + title + '</title>\n' +
      '      <item identifier="item-1" identifierref="res-1">\n' +
      '        <title>' + title + '</title>\n' +
      (activity.settings.mode === 'graded'
        ? '        <adlcp:masteryscore>' + activity.settings.passingScore + '</adlcp:masteryscore>\n'
        : '') +
      '      </item>\n' +
      '    </organization>\n' +
      '  </organizations>\n' +
      '  <resources>\n' +
      '    <resource identifier="res-1" type="webcontent" adlcp:scormtype="sco" href="index.html">\n' +
      fileList + '\n' +
      '    </resource>\n' +
      '  </resources>\n' +
      '</manifest>\n';
  }

  function indexHtml(activity) {
    return '<!DOCTYPE html>\n' +
      '<html lang="en">\n' +
      '<head>\n' +
      '<meta charset="utf-8">\n' +
      '<meta http-equiv="Content-Security-Policy" content="' + PACKAGE_CSP + '">\n' +
      '<meta name="referrer" content="no-referrer">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<meta name="generator" content="Rememberry ' + APP_VERSION + '">\n' +
      '<title>' + xmlEscape(activity.title) + '</title>\n' +
      '<link rel="stylesheet" href="player.css">\n' +
      '</head>\n' +
      '<body>\n' +
      '<main id="rb-player" class="rb-player" aria-live="polite"><p>Loading activity...</p></main>\n' +
      '<noscript><p>This activity needs JavaScript turned on.</p></noscript>\n' +
      '<script src="activity.js"></script>\n' +
      '<script src="theme.js"></script>\n' +
      '<script src="player.js"></script>\n' +
      '<script src="boot.js"></script>\n' +
      '</body>\n' +
      '</html>\n';
  }

  var BOOT_JS =
    "/* Rememberry package boot. Starts the player with the LMS SCORM 1.2 API if one is found. */\n" +
    "(function () {\n" +
    "  'use strict';\n" +
    "  var el = document.getElementById('rb-player');\n" +
    "  var api = window.RememberryPlayer.findScormApi(window);\n" +
    "  window.RememberryPlayer.start(el, window.RB_ACTIVITY, { api: api, theme: window.RB_THEME });\n" +
    "})();\n";

  var HEX = /^#[0-9a-fA-F]{6}$/;
  var COLOR_NAMES = ['primary', 'primaryDark', 'accent', 'accentLight', 'secondary', 'success',
    'neutralDark', 'neutralLight', 'surface', 'link', 'background'];

  /** Only a known mode and #RRGGBB colors for known names go into a package. */
  function cleanTheme(theme) {
    theme = theme && typeof theme === 'object' ? theme : {};
    var colors = {};
    var raw = theme.colors && typeof theme.colors === 'object' ? theme.colors : {};
    COLOR_NAMES.forEach(function (k) { if (HEX.test(raw[k] || '')) colors[k] = raw[k]; });
    return { mode: ['system', 'light', 'dark'].indexOf(theme.mode) >= 0 ? theme.mode : 'system', colors: colors };
  }

  function base64ToBytes(b64) {
    if (typeof atob === 'function') {
      var bin = atob(b64);
      var out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }

  function slug(title) {
    var s = model.cleanText(title, 60).toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return s || 'activity';
  }

  /**
   * Returns [{name, data}] for the package. `assets` = { playerJs, playerCss }.
   * Throws with a list of problems if the project is not ready to export.
   */
  function buildPackageFiles(project, assets, theme) {
    var clean = model.normalizeProject(project);
    var problems = model.projectProblems(clean);
    if (problems.length) {
      var err = new Error('The activity is not ready to export.');
      err.problems = problems;
      throw err;
    }
    if (!assets || typeof assets.playerJs !== 'string' || typeof assets.playerCss !== 'string' || typeof assets.themeJs !== 'string') {
      throw new Error('Player files are missing.');
    }
    var activity = model.toActivity(clean, function (id, asset) { return 'media/' + id + '.' + asset.ext; });
    var identifier = 'rememberry-' + model.randomId();
    var content = [
      { name: 'index.html', data: indexHtml(activity) },
      { name: 'player.css', data: assets.playerCss },
      { name: 'player.js', data: assets.playerJs },
      { name: 'activity.js', data: '/* Rememberry activity data */\nwindow.RB_ACTIVITY = ' + jsData(activity) + ';\n' +
        'window.RB_THEME = ' + jsData(cleanTheme(theme)) + ';\n' },
      { name: 'theme.js', data: assets.themeJs },
      { name: 'boot.js', data: BOOT_JS }
    ];
    Object.keys(clean.assets).sort().forEach(function (id) {
      var a = clean.assets[id];
      content.push({ name: 'media/' + id + '.' + a.ext, data: base64ToBytes(a.data) });
    });
    var extra = assets.files || {};
    Object.keys(extra).sort().forEach(function (name) {
      if (!/^fonts\/[a-z0-9-]+\.(woff2|txt)$/i.test(name)) throw new Error('Unexpected player file: ' + name);
      content.push({ name: name, data: base64ToBytes(extra[name]) });
    });
    var files = [{
      name: 'imsmanifest.xml',
      data: manifest(activity, identifier, content.map(function (f) { return f.name; }))
    }].concat(content);
    return files;
  }

  function buildPackage(project, assets, date, theme) {
    var files = buildPackageFiles(project, assets, theme);
    return {
      fileName: slug(project.title) + '-scorm12.zip',
      bytes: zip.createZip(files, date)
    };
  }

  return {
    APP_VERSION: APP_VERSION,
    PACKAGE_CSP: PACKAGE_CSP,
    xmlEscape: xmlEscape,
    jsData: jsData,
    slug: slug,
    buildPackageFiles: buildPackageFiles,
    buildPackage: buildPackage,
    cleanTheme: cleanTheme
  };
});
