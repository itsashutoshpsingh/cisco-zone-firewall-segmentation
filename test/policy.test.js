'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Z = require('../docs/assets/policy.js');
const { buildSummary } = require('../scripts/summary.js');

const ev = (src, dst, service = 'icmp', extra = {}) => Z.evaluate({ src, dst, service, ...extra });

test('device ACL is the 12 lines printed by show access-lists', () => {
  assert.equal(Z.DEVICE_ACL.length, 12);
  assert.deepEqual(Z.DEVICE_ACL.map((r) => r.seq), [10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120]);
  assert.equal(Z.DEVICE_ACL.filter((r) => r.action === 'permit').length, 11);
  assert.equal(Z.DEVICE_ACL[6].text, '70 permit ip 192.168.10.160 0.0.0.31 192.168.10.64 0.0.0.63');
  assert.equal(Z.DEVICE_ACL[11].text, '120 deny ip any any');
  assert.equal(Z.PLAN_ACL.length, 11);
});

test('wildcard matching', () => {
  assert.ok(Z.covers('any', '8.8.8.8/32'));
  assert.ok(Z.covers('192.168.10.160 0.0.0.31', '192.168.10.160/27'));
  assert.ok(!Z.covers('192.168.10.160 0.0.0.31', '192.168.10.128/27'));
  assert.ok(Z.covers('192.168.10.208 0.0.0.15', '192.168.10.211/32'));
  assert.ok(!Z.covers('192.168.10.208 0.0.0.15', '192.168.10.192/28'));
  assert.ok(!Z.covers('192.168.10.224 0.0.0.7', '192.168.10.0/24'), 'a wider prefix is not covered');
});

test('first-packet replay reproduces 16 of 17 checks; the miss is Finance to PM via line 70', () => {
  const r = Z.replay();
  assert.equal(r.total, 17);
  assert.equal(r.matched, 16);
  const misses = r.rows.filter((x) => !x.match);
  assert.deepEqual(misses.map((x) => [x.src, x.dst, x.rule, x.engine]), [['fin', 'pm', '70', 'Allowed']]);
  // Every other report row is reproduced in full.
  for (const row of [2, 3, 4, 5]) assert.ok(r.rows.filter((x) => x.row === row).every((x) => x.match), `row ${row}`);
  assert.ok(r.rows.filter((x) => x.row === 1 && x.dst !== 'pm').every((x) => x.match));
});

test('stateless round-trip replay only fits 4 of 17 checks', () => {
  const r = Z.replay({ roundTrip: true });
  assert.equal(r.matched, 4);
  assert.deepEqual(r.rows.filter((x) => x.match).map((x) => `${x.src}>${x.dst}`), ['fin>design', 'fin>hr', 'fin>pm', 'isp>srv-web']);
});

test('planning listing fails most of the conference row the device ACL passes', () => {
  const r = Z.replay({ ruleset: 'plan' });
  assert.equal(r.matched, 12);
  // Only IT still reaches Conference, through its own IT → any line.
  assert.deepEqual(r.rows.filter((x) => x.row === 4 && x.match).map((x) => x.src), ['it']);
  assert.equal(ev('conf', 'design', 'icmp', { ruleset: 'plan' }).decidedBy.id, 'P9');
  assert.equal(ev('conf', 'design').decidedBy.id, '120');
});

test('individual decisions', () => {
  assert.equal(ev('design', 'pm').decidedBy.id, '20');
  assert.equal(ev('pm', 'design').decidedBy.id, '30');
  assert.equal(ev('hr', 'srv-mail', 'smtp').decidedBy.id, '50');
  assert.equal(ev('fin', 'srv-dhcp', 'dhcp').decidedBy.id, '80');
  assert.equal(ev('design', 'srv-dns', 'dns').decidedBy.id, '100');
  assert.equal(ev('pm', 'fin').verdict, 'DENY');
  assert.equal(ev('srv-web', 'design').decidedBy.id, '120');
  // Same subnet never reaches the core.
  const local = ev('hr', 'hr');
  assert.equal(local.verdict, 'PERMIT');
  assert.equal(local.decidedBy.kind, 'local');
  assert.ok(!local.path.includes('core'));
});

test('outside traffic follows ACL then ZBF', () => {
  const web = ev('design', 'isp', 'http');
  assert.equal(web.verdict, 'PERMIT');
  assert.equal(web.decidedBy.acl.id, '10');
  assert.equal(web.decidedBy.id, 'PM-IN-OUT');
  assert.equal(ev('design', 'isp', 'ssh').verdict, 'DENY');
  // 8.8.8.8 is outside line 10, so only IT (line 90) gets past the ACL.
  assert.equal(ev('design', 'net').decidedBy.id, '120');
  assert.equal(ev('it', 'net').verdict, 'PERMIT');
  const inbound = ev('isp', 'srv-web', 'http');
  assert.equal(inbound.verdict, 'DENY');
  assert.equal(inbound.decidedBy.id, 'PM-OUT-IN');
  assert.deepEqual(inbound.path, ['isp', 'core']);
});

test('denied paths stop at the core firewall', () => {
  const r = ev('fin', 'design');
  assert.equal(r.stopAt, 'core');
  assert.equal(r.path[r.path.length - 1], 'core');
});

test('addressing audit finds the plan slips in the report', () => {
  const kinds = Z.audit().map((f) => `${f.kind}:${f.zone}`);
  assert.deepEqual(kinds.sort(), ['dns:conf', 'pool-overlap:srv', 'pool-size:conf', 'pool-size:design', 'pool-size:fin', 'unallocated:null'].sort());
});

test('every source and destination pair evaluates without error', () => {
  for (const s of Z.SOURCES) for (const d of Z.DESTINATIONS) for (const svc of Object.keys(Z.SERVICES)) {
    if (Z.ENDPOINTS[s].zone === 'outside' && Z.ENDPOINTS[d].zone === 'outside') continue;
    const r = ev(s, d, svc);
    assert.ok(['PERMIT', 'DENY'].includes(r.verdict));
    assert.ok(r.path.length >= 2);
  }
});

test('results/summary.json is in sync with the engine', () => {
  const file = path.join(__dirname, '..', 'results', 'summary.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), buildSummary());
});
