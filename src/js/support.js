(function () {
  'use strict';
  var link = document.getElementById('feedback-support');
  var info = document.getElementById('support-info');
  var settings = (window.REMEMBERRY_CONFIG || {}).support;
  var target = settings && typeof settings.ticketUrl === 'string' ? settings.ticketUrl.trim() : '';
  if (target) {
    try {
      var url = new URL(target, window.location.origin);
      var local = target.startsWith('/') && url.origin === window.location.origin;
      if ((local || target.startsWith('https:') && url.protocol === 'https:') && !url.username && !url.password) {
        link.href = url.href;
        info.hidden = true;
        return;
      }
    } catch (e) { /* Use the built-in help for invalid URLs. */ }
  }
  link.addEventListener('click', function () {
    info.open = true;
    info.querySelector('summary').focus();
  });
})();
