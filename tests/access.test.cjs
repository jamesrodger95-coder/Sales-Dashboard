const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, symlinkSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');

const out = mkdtempSync(join(tmpdir(), 'access-test-'));
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), 'src/middleware.ts',
  '--target', 'es2020', '--module', 'commonjs', '--moduleResolution', 'node', '--esModuleInterop', '--skipLibCheck', '--outDir', out]);
symlinkSync(join(__dirname, '..', 'node_modules'), join(out, 'node_modules'));
const { NextRequest } = require('next/server');
const { middleware } = require(join(out, 'middleware.js'));

const host = 'dashboard.example.test';
const ask = (path, method = 'GET', headers = {}) =>
  middleware(new NextRequest(`https://${host}${path}`, { method, headers: { host, ...headers } }));

test('pages and data open without a login and stay out of search engines', () => {
  for (const path of ['/', '/calls', '/api/dashboard', '/team/claire']) {
    assert.equal(ask(path).status, 200, path);
    assert.match(ask(path).headers.get('x-robots-tag'), /noindex/);
  }
  assert.equal(new URL(ask('/sign-in').headers.get('location')).pathname, '/');
});

test('other websites cannot make changes, and machine endpoints keep their secrets', () => {
  assert.equal(ask('/api/board', 'POST', { origin: 'https://' + host }).status, 200);
  assert.equal(ask('/api/board', 'POST', { origin: 'https://other.example.test' }).status, 403);
  assert.equal(ask('/api/handover', 'POST').status, 403);
  assert.equal(ask('/api/mcp', 'POST').status, 200); // checks its own token
  delete process.env.CRON_SECRET;
  assert.equal(ask('/api/cron/weekly-report').status, 401);
  process.env.CRON_SECRET = 'secret';
  assert.equal(ask('/api/cron/weekly-report').status, 401);
  assert.equal(ask('/api/cron/weekly-report', 'GET', { authorization: 'Bearer secret' }).status, 200);
  assert.equal(ask('/api/telegram/webhook', 'POST').status, 401);
});
