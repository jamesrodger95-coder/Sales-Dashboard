const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');

const out = mkdtempSync(join(tmpdir(), 'dashboard-test-'));
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, [require.resolve('typescript/bin/tsc'), 'src/lib/data-engine.ts',
  '--target', 'es2020', '--module', 'commonjs', '--skipLibCheck', '--outDir', out]);
const crm = require(join(out, 'zoho-client.js'));
const engine = require(join(out, 'data-engine.js'));
const calendar = require(join(out, 'google-calendar.js'));

test('a failed page is not cached, parallel readers share a complete split history', async t => {
  const year = new Date().getUTCFullYear() - 1;
  const start = Date.UTC(year, 0, 1);
  const rows = Array.from({ length: 3400 }, (_, id) => ({
    id: String(id), Created_Time: new Date(start + id * 9000000).toISOString(),
  }));
  let fail = true, firstPages = 0;
  t.mock.method(global, 'fetch', async url => {
    if (url.includes('/oauth/')) return Response.json({ access_token: 'fixture' });
    const params = new URL(url).searchParams;
    const [from, to] = params.get('criteria').match(/\d{4}-[^)]+/g).map(Date.parse);
    const page = Number(params.get('page'));
    if (from === start && to === Date.UTC(year+1, 0, 1) && page === 1) firstPages++;
    if (page === 2 && fail) return new Response(null, {status: 429});
    const matches = rows.filter(r => Date.parse(r.Created_Time) >= from && Date.parse(r.Created_Time) < to);
    if (!matches.length) return new Response(null, {status: 204});
    return Response.json({ data: matches.slice((page-1)*200, page*200), info: { more_records: matches.length > page*200 } });
  });
  await assert.rejects(crm.fetchAllJamesLeads(), /429/);
  fail = false;
  const [a,b] = await Promise.all([crm.fetchAllJamesLeads(), crm.fetchAllJamesLeads()]);
  assert.equal(a, b);
  assert.equal(firstPages, 2);
  assert.equal(new Set(a.map(r => r.id)).size, rows.length);
});

test('calendar follows tokens beyond 500 events', async t => {
  t.mock.method(global, 'fetch', async url => {
    if (url.includes('oauth2')) return Response.json({ access_token: 'fixture', expires_in: 3600 });
    if (new URL(url).searchParams.get('pageToken') === 'a+b') return Response.json({ items: [{id:'last'}] });
    return Response.json({items: Array.from({length:500}, () => ({})), nextPageToken:'a+b'});
  });
  const events = await calendar.fetchCalendarEvents('2025-01-01', '2026-01-01');
  assert.equal(events.length, 501);
  assert.equal(events[500].id, 'last');
});

test('non-orders do not overwrite earlier sales and duplicate leads use latest creation', () => {
  const old = { Email: 'Test@example.com', Created_Time:'2024-01-01', Stage:'Order Refunded' };
  const recent = { Email: 'test@example.com ', Created_Time:'2025-01-01', Stage:'Customers Not Ordered' };
  const maps = crm.buildEmailMaps([recent, old], [old, recent]);
  assert.equal(maps.leadsByEmail.get('test@example.com'), recent);
  assert.equal(maps.ordersByEmail.get('test@example.com'), old);
  assert.equal(crm.buildEmailMaps([], [recent]).ordersByEmail.size, 0);
});

test('pipeline reflects active prescription stages and recent leads only', () => {
  const leads = ['Warm Lead','High NPS Lead','Booked In','Lost Lead','No Show'].map(Status => ({Status, Modified_Time:new Date().toISOString()}));
  leads.push({Status:'Virtual Demo Booked', Modified_Time:'2001-01-01'});
  const deals = ['Awaiting Prescription','Prescription Processing Required','UB Order Placed','Customers Not Ordered','UB Shipped','Customer Happy'].map(Stage => ({Stage, Total_Order_Value:'25'}));
  const counts = engine.getPipelineCounts(leads, deals);
  assert.equal(counts.activePipelineValue, 75);
  assert.equal(counts.activeLeads, 3);
  assert.equal(counts.leadStages['No Show'], 1);
});
