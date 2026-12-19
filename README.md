# Rememberry

Rememberry is a browser-based editor for flashcards and practice activities. Build an activity, preview it as a learner, and export a SCORM 1.2 ZIP for a compatible LMS such as Canvas.

**Try the hosted editor at [rememberry.indivisions.net](https://rememberry.indivisions.net/).**

## What you can build

- Flashcards, multiple choice, true/false, multiple-select, fill-in-the-blank, and matching questions.
- Activities with images and audio. Add alt text for meaningful images and review audio transcripts before export.
- Practice activities that record completion, or graded activities that report a score. Use browser-scored activities for low-stakes assessment.
- Editable project files for saving your work, reopening it, and moving it between browsers.

## Quick start

Run the editor with Node.js 20 or later and Python 3 installed.

```bash
npm run serve
```

Open [localhost:8080](http://localhost:8080/). Add a flashcard or question, select **Preview**, then choose **Export for Canvas**. Import the ZIP using your LMS's SCORM tool. Use **Save project** to keep an editable copy.

## Run with Docker

```bash
docker compose up -d --build
```

The app listens on [localhost:8080](http://localhost:8080/). The runtime image serves static files with unprivileged Nginx. Compose sets a read-only root filesystem, drops capabilities, and binds the app port to loopback.

See the [deployment guide](docs/DEPLOYMENT.md) for HTTPS, configuration overrides, security headers, and Docker health checks.

## Configure appearance and support

Edit [src/rememberry.config.js](src/rememberry.config.js).

| Setting | Effect |
| --- | --- |
| `appearance.default` | Sets the default to `system`, `light`, or `dark`. |
| `appearance.allowUserChoice` | Enables the editor appearance picker. |
| `customColors` | Sets the named colors for the editor and exported player. |
| `support.ticketUrl` | Opens an HTTPS ticket portal or a root-relative support form. A blank value opens built-in guidance. |

Use [the deployment guide](docs/DEPLOYMENT.md#support-and-ticketing) to connect your ticketing system. Keep API credentials in the service that processes tickets.

## Transcription

Optional speech and translation drafts run on-device in a browser worker. Build the Docker image with the default settings or run `npm run fetch-transcriber` before serving the static files. The build downloads model assets from pinned sources. Review the transcript before export. To run without the model, set `RB_TRANSCRIBER=no` for the Compose build and type transcripts manually.

## Development

```bash
npm run build
npm test
```

Regenerate the bundled player after editing its code, styles, fonts, or shared theme logic. See [architecture](docs/DESIGN.md), [accessibility](ACCESSIBILITY.md), and [security](SECURITY.md).

## Credits

- **Steven Sroba** conceived and prompted the application.
- **Claude Code** produced the initial design and implementation.
- **Codex** continued the implementation, container packaging, and deployment work.

Rememberry is distributed under the [MIT License](LICENSE). Third-party notices are documented in [src/vendor](src/vendor/README.md).
