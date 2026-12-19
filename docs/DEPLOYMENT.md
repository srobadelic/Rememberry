# Deployment

## Local Docker

Run `docker compose up -d --build` from the repository root. The application listens on TCP 8080 inside the container and is published to localhost. Check `docker compose ps` for the health status.

The Dockerfile uses a Node build stage to verify the generated player and run the test suite. The runtime stage copies only browser assets into an unprivileged Nginx image. Enable optional speech assets with `RB_TRANSCRIBER=yes` or omit them with `RB_TRANSCRIBER=no`.

### Change runtime configuration

Copy `src/rememberry.config.js` to `rememberry.local.config.js`, edit it, and set `RB_CONFIG_FILE=./rememberry.local.config.js` in your Compose environment. Compose mounts that file read-only. Restart the service after changing the mounted file path.

## HTTPS behind an existing proxy

Keep the app on loopback when the proxy runs on the same machine. For a proxy container, connect both services to a private Docker network and route to the app on port 8080. Preserve the app's response headers. Publish the proxy with a DNS hostname and a valid certificate. Forward TCP 443 to the proxy, and forward TCP 80 if using the HTTP ACME challenge or HTTP redirects.

To use the included Caddy profile on a dedicated host, set `RB_DOMAIN` to your public hostname and run:

```bash
docker compose --profile public up -d --build
```

Point public DNS to the proxy first. Caddy obtains and renews the certificate. Preserve its named volumes between container replacements.

## Support and ticketing

Set `support.ticketUrl` to your ticket system's public new-ticket URL. You can also set a root-relative URL such as `/support/new` and route that path to your own support web service. That service is responsible for validation, rate limits, spam controls, and submitting tickets with its server-side API credentials. Rememberry sends no card contents or ticket payloads itself.

## Static hosting

Serve `src/` over HTTPS. Examples for Nginx, Apache, and IIS are in [deploy](../deploy/). Keep the security headers and content types for JavaScript modules, WebAssembly, and model assets.

Verify that the editor and preview load, dotfiles return 404, and POST to the editor returns 405. After a release, export and reimport a sample activity in your LMS.
