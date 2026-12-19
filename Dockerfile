# Rememberry container image: static files served by unprivileged nginx.
#
#   docker build -t rememberry:0.5.0 .
#   docker build --build-arg TRANSCRIBER=no -t rememberry:0.5.0 .   # skip the speech model
#
# TRANSCRIBER=yes (default) runs "npm run fetch-transcriber" during the build.
# It reuses model files already in src/vendor/ when they match
# tools/transcriber.lock.json, and otherwise downloads them (about 280 MB,
# from registry.npmjs.org and huggingface.co).
#
# For repeatable builds, pin both base images by digest, for example
#   docker build --build-arg NGINX_IMAGE=nginxinc/nginx-unprivileged:1.27-alpine@sha256:<digest> .

ARG NODE_IMAGE=node:22-alpine
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.27-alpine

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json ./
COPY tools ./tools
COPY tests ./tests
COPY deploy ./deploy
COPY compose.yaml Dockerfile .dockerignore ./
COPY src ./src
ARG TRANSCRIBER=yes
RUN if [ "$TRANSCRIBER" = "yes" ]; then \
      npm run fetch-transcriber; \
    else \
      rm -rf src/vendor/whisper/* src/vendor/ort/*.wasm; \
    fi
# Fail the build if the player bundle is stale or any unit or security test fails.
RUN node tools/build.mjs --check && node --test tests/*.test.js

FROM ${NGINX_IMAGE}
LABEL org.opencontainers.image.title="Rememberry" \
      org.opencontainers.image.description="Flashcards and practice checks for Canvas (SCORM 1.2). Static, runs in the browser." \
      org.opencontainers.image.authors="Steven Sroba and Rememberry contributors" \
      org.opencontainers.image.source="https://github.com/srobadelic/Rememberry" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="0.5.0"
COPY deploy/container/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/container/security-headers.inc /etc/nginx/rememberry-headers.inc
COPY --from=build --chown=root:root /app/src /usr/share/nginx/html
# The image's own user (uid 101) can read the files but not change them.
USER 101
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1
