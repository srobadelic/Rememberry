'use strict';
// Keeps the container setup in step with the app's own security rules.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

test('container CSP is the editor CSP plus frame-ancestors', () => {
  const meta = read('src/index.html').match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const header = read('deploy/container/security-headers.inc').match(/Content-Security-Policy "([^"]+)"/)[1];
  assert.strictEqual(header, meta + "; frame-ancestors 'self'");
});

test('every nginx location carries the security headers', () => {
  const conf = read('deploy/container/nginx.conf');
  const blocks = conf.split(/\n    location /).slice(1).filter(b => !b.startsWith('~ /\\.'));
  assert.ok(blocks.length >= 3);
  for (const b of blocks) assert.ok(b.includes('include /etc/nginx/rememberry-headers.inc;'), b.split('\n')[0]);
  const inc = read('deploy/container/security-headers.inc');
  for (const h of ['X-Content-Type-Options "nosniff"', 'X-Frame-Options "SAMEORIGIN"', 'Referrer-Policy "no-referrer"']) {
    assert.ok(inc.includes(h), h);
  }
  assert.ok(conf.includes('include /etc/nginx/mime.types;'), 'standard MIME types kept');
  assert.ok(/text\/javascript mjs;/.test(conf) && /application\/wasm wasm;/.test(conf));
});

test('compose keeps the app private and locked down; HTTPS proxy sets HSTS', () => {
  const compose = read('compose.yaml');
  assert.ok(compose.includes('"127.0.0.1:8080:8080"'), 'app port bound to localhost only');
  assert.ok(/read_only: true/.test(compose) && /cap_drop: \[ALL\]/.test(compose) && /no-new-privileges:true/.test(compose));
  assert.ok(/profiles: \["public"\]/.test(compose), 'internet-facing proxy only with the public profile');
  assert.ok(read('deploy/container/Caddyfile').includes('Strict-Transport-Security'));
});

test('image build runs the test suite and the stale-bundle check', () => {
  const df = read('Dockerfile');
  assert.ok(df.includes('node tools/build.mjs --check && node --test tests/*.test.js'));
  assert.ok(/^USER 101$/m.test(df), 'runs as an unprivileged user');
  assert.ok(read('.dockerignore').includes('.env'));
});
