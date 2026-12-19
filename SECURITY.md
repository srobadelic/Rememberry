# Security

## Data and deployment

Rememberry is a static browser editor. The optional speech model processes recordings locally, and the hosted site serves the model assets. Keep credentials out of the public configuration file. A configured ticket portal is a separate destination and receives information that users enter there.

The editor and exported player use Content Security Policy. The server examples include security headers and reject requests for hidden files. The learner export embeds activity data without requiring external network access. LMS scoring runs in the learner's browser and is intended for low-stakes use.

Run `npm test` before releasing changes. The suite checks container headers, risky browser APIs, export safety, theme configuration, and generated player consistency. See [deployment checks](docs/DEPLOYMENT.md).

## Reporting an issue

Avoid including credentials or learner information in public issues. Use the site's configured support channel for a private report.
