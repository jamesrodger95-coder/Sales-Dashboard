const { test, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync, symlinkSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash, randomBytes } = require('node:crypto');

const out = mkdtempSync(join(tmpdir(), 'handover-test-'));
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'),
  'src/lib/due.ts', 'src/lib/handover.ts', 'src/lib/handover-parse.ts', 'src/lib/connector-auth.ts',
  '--target', 'es2020', '--module', 'commonjs', '--moduleResolution', 'node', '--esModuleInterop', '--skipLibCheck', '--outDir', out]);
symlinkSync(join(__dirname, '..', 'node_modules'), join(out, 'node_modules'));
const rules = require(join(out, 'due-rules.js'));
const { needsFollowUp, isDueKey } = require(join(out, 'due.js'));
const { toItems } = require(join(out, 'handover-parse.js'));
const store = require(join(out, 'handover.js'));
const auth = require(join(out, 'connector-auth.js'));
const { accounts } = require(join(out, 'dashboard-accounts.js'));
const { james, box } = require(join(out, 'sales-scope.js'));

// A small stand-in for the Redis commands these files use.
process.env.KV_REST_API_URL = 'https://kv.example.test';
process.env.KV_REST_API_TOKEN = 'test';
const db = new Map();
const hash = k => db.get(k) ?? db.set(k, new Map()).get(k);
const commands = {
  SET: (k, v) => { db.set(k, v); return 'OK'; },
  GET: k => db.get(k) ?? null,
  GETDEL: k => { const v = db.get(k) ?? null; db.delete(k); return v; },
  DEL: k => Number(db.delete(k)),
  EXPIRE: () => 1,
  MGET: (...ks) => ks.map(k => db.get(k) ?? null),
  HSET: (k, ...kv) => { for (let i = 0; i < kv.length; i += 2) hash(k).set(kv[i], kv[i + 1]); return 1; },
  HGET: (k, f) => hash(k).get(f) ?? null,
  HDEL: (k, f) => Number(hash(k).delete(f)),
  HVALS: k => [...hash(k).values()],
  ZADD: (k, score, id) => { hash(k).set(id, score); return 1; },
  ZRANGE: (k, max, min) => [...hash(k)].filter(([, s]) => s >= Number(min)).sort((a, b) => b[1] - a[1]).map(([id]) => id),
};
const run = ([name, ...args]) => commands[name](...args);
beforeEach(t => {
  db.clear();
  t.mock.method(global, 'fetch', async (url, opts = {}) => {
    const path = new URL(url).pathname;
    if (path === '/multi-exec') return Response.json(JSON.parse(opts.body).map(c => ({ result: run(c) })));
    if (path === '/') return Response.json({ result: run(JSON.parse(opts.body)) });
    const [, cmd, key] = path.split('/').map(decodeURIComponent);
    return Response.json({ result: cmd === 'set' ? run(['SET', key, opts.body]) : run([cmd.toUpperCase(), key]) });
  });
});

const now = new Date('2026-06-15T10:00:00Z');
const ago = days => new Date(now.getTime() - days * 86400000).toISOString();
const due = (data, ticks = {}) => rules.dueItems({
  leads: [], deals: [], bookings: [], dispatched: new Map(), mfg: new Map(), now, ...data,
  ticks: new Map(Object.entries(ticks)),
});
const lead = (Status, created, extra = {}) => ({ id: '1', Full_Name: 'Dr Test', Email: 'a@example.test', Status, Created_Time: ago(created), Modified_Time: ago(created), ...extra });
const deal = (Stage, created, extra = {}) => ({ id: '9', Deal_Name: 'Dr Order', Stage, Created_Time: ago(created), Modified_Time: ago(created), ...extra });
const steps = items => items.map(i => i.key.split('|')[1]);

test('a lead shows only its latest message, and nothing once that is ticked', () => {
  assert.deepEqual([0, 1, 3, 9, 23, 24, 31, 61].map(d => steps(due({ leads: [lead('First Contact Made', d)] }))[0]),
    [undefined, 'lead-1', 'lead-2', 'lead-7', 'lead-10', 'lead-24', 'lead-end', undefined]);
  const [item] = due({ leads: [lead('First Contact Made', 5)] });
  assert.equal(item.daysLate, 1);
  assert.equal(due({ leads: [lead('First Contact Made', 5)] }, { '1|lead-4': { at: ago(0) } }).length, 0);
});

test('a lead with a future booking is moved on instead of being chased', () => {
  const booking = { id: 'b', name: 'Dr Test', email: 'A@example.test', phone: null, start: ago(-10) };
  assert.deepEqual(steps(due({ leads: [lead('First Contact Made', 5)], bookings: [booking] })), ['booked']);
  assert.deepEqual(steps(due({ leads: [lead('No Show', 1)], bookings: [booking] })), ['booked']);
  assert.deepEqual(steps(due({ leads: [lead('First Contact Made', 5)], bookings: [{ ...booking, start: ago(1) }] })), ['lead-4']);
});

test('no-show messages follow the first message, and an old no-show does not hide a new one', () => {
  const l = [lead('No Show', 40, { Modified_Time: ago(0) })];
  assert.deepEqual(steps(due({ leads: l })), ['no-show-0']);
  assert.deepEqual(steps(due({ leads: l }, { '1|no-show-0': { at: ago(1) } })), ['no-show-1']);
  assert.deepEqual(steps(due({ leads: l }, { '1|no-show-0': { at: ago(90) } })), ['no-show-0']);
});

test('measurement chasers count from the guide when it was ticked, otherwise the order date', () => {
  const d = [deal('Awaiting Measurements', 13)];
  assert.deepEqual(steps(due({ deals: d })), ['measure-12']);
  assert.deepEqual(steps(due({ deals: d }, { '9|measure-0': { at: ago(4) } })), ['measure-3']);
});

test('reviews count from delivery, and Order Arrived is not treated as delivered', () => {
  const at = (stage, days) => steps(due({ deals: [deal(stage, 200)], dispatched: new Map([['9', ago(days)]]) }));
  assert.deepEqual(at('Loupes Fit', 33), ['review-4w']);
  assert.deepEqual(at('Customer Happy', 61), ['review-8w']);
  assert.deepEqual(at('Customer Happy', 32), []);
  assert.deepEqual(at('Order Arrived', 33), []);
  assert.deepEqual(at('First Repair Raised', 33), []);
  assert.deepEqual(at('Order Refunded', 33), []);
  assert.deepEqual(at('Order Dispatched to Customer', 2), ['tracking']);
});

test('yearly re-contact covers this month in earlier years only', () => {
  const at = iso => due({ leads: [lead('No Contact From Customer', 0, { Created_Time: iso })] }).length;
  assert.deepEqual(['2025-06-02', '2023-06-30', '2026-06-01', '2025-07-01'].map(at), [1, 1, 0, 0]);
});

test('every tick the rules look at is fetched', () => {
  const data = {
    leads: [lead('', 1, { id: '1' }), lead('First Contact Made', 5, { id: '2' }), lead('No Show', 1, { id: '3' }), lead('No Contact', 0, { id: '4', Created_Time: '2024-06-05' })],
    deals: [deal('Awaiting Measurements', 5, { id: '5' }), deal('Order Arrived', 2, { id: '6' }), deal('Loupes Fit', 40, { id: '7' })],
    bookings: [{ id: 'b', name: 'x', email: '', phone: null, start: ago(-1) }], now,
  };
  const keys = new Set(rules.tickKeys(data));
  const items = due({ ...data, dispatched: new Map([['7', ago(33)]]) });
  assert.equal(items.length, 8);
  for (const i of items) { assert.ok(keys.has(i.key), i.key); assert.ok(isDueKey(i.key), i.key); }
});

test('follow-ups cover measurement box orders under any owner, but other events only for James', () => {
  const at = (id, Event) => needsFollowUp({ Owner: { id }, Event });
  assert.equal(at('someone', box), true);
  assert.equal(at(james, 'Virtual Demo'), true);
  assert.equal(at(james, 'Remote Measurement'), true);
  assert.equal(at('someone', 'Virtual Demo'), false);
  assert.equal(at(james, 'Trade Show'), false);
});

test('sorting never loses a line or keeps an unknown owner', () => {
  const items = toItems({
    items: [{ category: 'action', customer: 'Dr A', text: 'Call back', owner: 'nobody', due: 'soon', unclear: '', lines: [2] }],
    ignored_lines: [1],
  }, ['Hi all', 'Dr A call back', 'Dr B kit missing']);
  assert.equal(items.length, 2);
  assert.deepEqual([items[0].owner, items[0].due], [null, null]);
  assert.equal(items[1].text, 'Dr B kit missing');
  assert.ok(items[1].flag);
});

test('a handover needs owners, saves once, and open items can be finished and reopened', async () => {
  const draft = await store.saveDraft('claire', {
    author: 'claire', shiftDate: '2026-06-15', source: 'dashboard', original: 'update',
    items: [{ category: 'done', text: 'Sent tracking' }, { category: 'action', text: 'Check kit', customer: 'Dr A' }],
  });
  await assert.rejects(store.confirmDraft('claire', draft.id, draft.items, '2026-06-15'), /1 item needs an owner/);
  assert.ok(await store.getDraft('claire'));
  const items = draft.items.map(i => i.category === 'action' ? { ...i, owner: 'althea' } : i);
  await store.confirmDraft('claire', draft.id, items, '2026-06-15');
  await assert.rejects(store.confirmDraft('claire', draft.id, items, '2026-06-15'), /already saved/);

  const [open, ...others] = await store.listOpen('althea');
  assert.equal(others.length, 0);
  assert.deepEqual([open.text, open.from], ['Check kit', 'claire']);
  await store.completeItem(open.id, 'althea');
  assert.equal((await store.listOpen()).length, 0);
  await assert.rejects(store.completeItem(open.id, 'paul'), /already finished/);
  await store.reopenItem(open.id);
  assert.equal((await store.updateItem(open.id, { owner: 'paul' })).owner, 'paul');
  assert.equal((await store.listHandovers()).length, 1);
});

test('connector codes work once, need the right verifier, and end with the dashboard key', async () => {
  const host = 'dashboard.example.test';
  const redirectUri = auth.REDIRECT_URIS[0];
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const code = async () => (await auth.approveRequest(host, await auth.saveRequest(host, { redirectUri, challenge, state: 's' }), 'claire')).code;

  assert.equal(await auth.exchangeCode(host, await code(), randomBytes(32).toString('base64url'), redirectUri), null);
  assert.equal(await auth.exchangeCode(host, await code(), verifier, 'https://evil.example.test/'), null);
  assert.equal(await auth.exchangeCode('other.example.test', await code(), verifier, redirectUri), null);
  const once = await code();
  const tokens = await auth.exchangeCode(host, once, verifier, redirectUri);
  assert.equal(await auth.exchangeCode(host, once, verifier, redirectUri), null);
  assert.equal(await auth.connectorUser(host, `Bearer ${tokens.access_token}`), 'claire');
  assert.equal(await auth.connectorUser(host, `Bearer ${tokens.refresh_token}`), null);
  assert.equal(JSON.stringify([...db]).includes(tokens.access_token), false);

  const next = await auth.refreshTokens(host, tokens.refresh_token);
  assert.notEqual(next.refresh_token, tokens.refresh_token);
  const original = accounts.claire;
  accounts.claire = 'replaced';
  assert.equal(await auth.connectorUser(host, `Bearer ${next.access_token}`), null);
  assert.equal(await auth.refreshTokens(host, next.refresh_token), null);
  accounts.claire = original;
});
