const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash, randomBytes } = require('node:crypto');

const out = mkdtempSync(join(tmpdir(), 'sales-auth-'));
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), 'src/lib/dashboard-session.ts',
  '--target', 'es2020', '--module', 'commonjs', '--skipLibCheck', '--outDir', out]);
const { accounts } = require(join(out, 'dashboard-accounts.js'));
const { signIn, signedIn, signOut, sessionSeconds } = require(join(out, 'dashboard-session.js'));

test('sessions are private, host-bound, expiring and revocable', async t => {
  process.env.KV_REST_API_URL = 'https://kv.example.test';
  process.env.KV_REST_API_TOKEN = 'test';
  const store = new Map();
  t.mock.method(global, 'fetch', async (url, opts) => {
    if (opts.body) {
      const [cmd, key, value, ex, ttl] = JSON.parse(opts.body);
      assert.deepEqual([cmd, ex, ttl], ['SET', 'EX', sessionSeconds]);
      store.set(key, value);
      return Response.json({result:'OK'});
    }
    const [, cmd, key] = new URL(url).pathname.split('/').map(decodeURIComponent);
    if (cmd === 'del') return Response.json({result: Number(store.delete(key))});
    return Response.json({result:store.get(key) ?? null});
  });
  const host = 'dashboard.example.test';
  const pass = randomBytes(32).toString('base64url');
  accounts.fixture = createHash('sha256').update(pass).digest('hex');
  assert.equal(await signIn(host, 'fixture', 'wrong'), null);
  assert.equal(await signIn(host, 'fixture', accounts.fixture), null);
  assert.equal(await signedIn(host), false);
  const token = await signIn(host, 'fixture', pass);
  assert.equal(await signedIn(host, token), true);
  assert.equal(await signedIn('other.example.test', token), false);
  assert.equal(JSON.stringify([...store]).includes(token), false);
  await signOut(host, token);
  assert.equal(await signedIn(host, token), false);
  const replacement = await signIn(host, 'fixture', pass);
  const [key, value] = [...store][0];
  store.set(key, JSON.stringify({...JSON.parse(value), expires: 0}));
  assert.equal(await signedIn(host, replacement), false);
  store.set(key, value);
  delete accounts.fixture;
  assert.equal(await signedIn(host, replacement), false);
});
