# Architecture

Rememberry has two parts. The **editor** builds and validates activity data in a browser. The **learner player** is bundled with exported activities and can run inside a SCORM 1.2-compatible LMS.

| Path | Purpose |
| --- | --- |
| `src/index.html`, `src/js/app.js` | Editor UI and interaction |
| `src/js/model.js`, `src/js/storage.js` | Activity validation and local draft storage |
| `src/js/scorm.js`, `src/js/zip.js` | Manifest, learner assets, and ZIP export |
| `src/player/` | Learner runtime and presentation |
| `src/js/theme.js`, `src/rememberry.config.js` | Appearance and deployment settings |
| `src/js/transcribe-worker.js` | Optional on-device speech processing |
| `deploy/container/` | Runtime server and proxy configuration |

## Appearance

The fallback and configured palettes are neutral slate and blue. System appearance follows the browser preference. Light and Dark can be chosen in the editor, and the deployment default carries through to exported activities.

## Data boundaries

Project drafts, media, and speech inference stay in the browser. A SCORM activity communicates completion and scores through the LMS runtime. The configurable support link opens the configured help form without attaching project data.
