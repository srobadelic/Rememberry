// A recording SCORM 1.2 API, standing in for the Canvas SCORM player.
window.LMS_LOG = [];
window.LMS_DATA = { 'cmi.core.lesson_status': 'not attempted', 'cmi.core.student_name': 'Secret, Student', 'cmi.core.student_id': '123456' };
window.API = {
  LMSInitialize: function (a) { LMS_LOG.push(['LMSInitialize', a]); return 'true'; },
  LMSFinish: function (a) { LMS_LOG.push(['LMSFinish', a]); return 'true'; },
  LMSGetValue: function (k) { LMS_LOG.push(['LMSGetValue', k]); return LMS_DATA[k] || ''; },
  LMSSetValue: function (k, v) { LMS_LOG.push(['LMSSetValue', k, v]); LMS_DATA[k] = v; return 'true'; },
  LMSCommit: function (a) { LMS_LOG.push(['LMSCommit', a]); return 'true'; },
  LMSGetLastError: function () { return '0'; },
  LMSGetErrorString: function () { return ''; },
  LMSGetDiagnostic: function () { return ''; }
};
document.getElementById('sco').src = location.search.slice(1);
