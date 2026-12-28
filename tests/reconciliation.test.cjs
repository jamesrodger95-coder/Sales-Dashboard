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

test('only approved event and owner combinations qualify for sales', () => {
  const { category, james, priyam, box } = require(join(out, 'sales-scope.js'));
  for (const event of ['Virtual Demo', 'Remote Measurement', 'eCommerce WearLoupes','eCommerce WearLoupes Measurement Box',null,'']) {
    assert.equal(category(james,event),null);
    assert.equal(category(priyam,event),null);
  }
  assert.equal(category(james,box),'Core e-commerce');
  assert.equal(category(james,'eCommerce'),'Core e-commerce');
  assert.equal(category(james,'MagniFlex Upgrade'),'Upgrades');
  assert.equal(category(james,'Black Friday'),'Promotions');
  assert.equal(category(priyam,box),'Passive sales');
  for (const e of ['eCommerce','MagniFlex Upgrade','Black Friday',box+' ']) assert.equal(category(priyam,e),null);
  assert.equal(category('someone else',box),null);
});

test('live sales retrieval requests Event, rejects fuzzy matches and never caches half a sync', async t => {
  const { james, priyam, box } = require(join(out, 'sales-scope.js'));
  let fail = true;
  const row = (id, owner, Event, Stage = 'Customer Happy') => ({id, Owner:{id:owner}, Event, Stage});
  t.mock.method(global, 'fetch', async url => {
    if (url.includes('/oauth/')) return Response.json({ access_token: 'fixture' });
    const params = new URL(url).searchParams;
    const criteria = params.get('criteria');
    assert.ok(params.get('fields').split(',').includes('Event'));
    const passive = criteria.includes('Owner:equals:' + priyam);
    if (passive) {
      assert.ok(criteria.includes('Event:equals:' + box));
      if (fail) return new Response(null, {status: 429});
    } else assert.ok(criteria.includes('Owner:equals:' + james));
    const data = passive ?
      [row('a',priyam,box),row('b',priyam,box+' '),row('c',priyam,'eCommerce')] :
      [row('d',james,'Black Friday'),row('e',james,'eCommerce','Customers Not Ordered'),row('f',james,'Remote Measurement')];
    return Response.json({ data, info: {more_records:false} });
  });
  crm.clearZohoCache();
  await assert.rejects(crm.fetchAllJamesDeals(), /429/);
  fail = false;
  const deals = await crm.fetchAllJamesDeals();
  assert.deepEqual(deals.map(d => d.id).sort(), ['a','d','e']);
  assert.equal(await crm.fetchAllJamesDeals(),deals);
  assert.deepEqual(crm.orderBreakdown(deals), {'Core e-commerce':0, Upgrades:0, Promotions:1, 'Passive sales':1});
});

test('booking outcomes count elapsed calendar calls and require a qualifying order', () => {
  const now = new Date('2026-04-11');
  const leads = ['Purchased','Demo Completed','No Show','Purchased','Virtual Demo Completed']
    .map((Status,i) => ({Email:i+'@example.test', Status}));
  const maps = crm.buildEmailMaps(leads, [
    {Email:leads[0].Email, Stage:'In Manufacturing'},
    {Email:leads[3].Email, Stage:'Customers Not Ordered'},
  ]);
  const call = (i,date = '2026-04-10T01:00:00Z') => ({
    summary: 'Demo', start:date, end:date, attendees:[{email:i+'@example.test'}],
  });
  const stats = engine.bookingSummary([call(0),call(1),call(2),call(3),call(0,'2026-04-12T12:00:00Z'),call(5)],maps,now);
  assert.deepEqual(stats.records.map(r => r.status), ['ordered','demo_done','no_show','pending','pending','direct_booking']);
  assert.equal(stats.showedUp, 2);
  assert.equal(stats.convRate, 50);
  assert.equal(stats.noShowItems.length, 1);
});
