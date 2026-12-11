/*
 * zonewall policy engine.
 * Data and rules come from the DesX Zolutions design report. Works in the
 * browser (window.Zonewall) and in Node (require).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Zonewall = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- Addressing plan (report sections 4, 5 and 6) ----------
  const DNS = '192.168.10.210';
  const ZONES = [
    { id: 'design', name: 'Design', subnet: '192.168.10.0/26', usable: '192.168.10.1 to 192.168.10.62', gateway: '192.168.10.1', router: 'R-DESIGN', ssid: 'DESX-DESIGN',
      pool: { name: 'DESIGN', start: '192.168.10.10', mask: '255.255.255.192', max: 54, dns: DNS }, role: 'Two PCs + AP today; /26 gives headroom' },
    { id: 'pm', name: 'Project Mgmt', subnet: '192.168.10.64/26', usable: '192.168.10.65 to 192.168.10.126', gateway: '192.168.10.65', router: 'R-PM', ssid: 'DESX-PM',
      pool: { name: 'PM', start: '192.168.10.74', mask: '255.255.255.192', max: 40, dns: DNS }, role: 'Similar scale to Design' },
    { id: 'hr', name: 'HR', subnet: '192.168.10.128/27', usable: '192.168.10.129 to 192.168.10.158', gateway: '192.168.10.129', router: 'R-HR', ssid: 'DESX-HR',
      pool: { name: 'HR', start: '192.168.10.130', mask: '255.255.255.224', max: 25, dns: DNS }, role: 'Smaller user base; /27 is efficient' },
    { id: 'fin', name: 'Finance', subnet: '192.168.10.160/27', usable: '192.168.10.161 to 192.168.10.190', gateway: '192.168.10.161', router: 'R-FIN', ssid: 'DESX-FIN',
      pool: { name: 'FIN', start: '192.168.10.162', mask: '255.255.255.224', max: 30, dns: DNS }, role: 'Sensitive zone; own /27' },
    { id: 'it', name: 'IT', subnet: '192.168.10.192/28', usable: '192.168.10.193 to 192.168.10.206', gateway: '192.168.10.193', router: 'R-IT', ssid: 'DESX-IT',
      pool: { name: 'IT', start: '192.168.10.194', mask: '255.255.255.240', max: 10, dns: DNS }, role: 'Fewer endpoints; lab gear possible' },
    { id: 'srv', name: 'Servers', subnet: '192.168.10.208/28', usable: '192.168.10.209 to 192.168.10.222', gateway: '192.168.10.209', router: 'R-SRV', ssid: null,
      pool: { name: 'SRV', start: '192.168.10.211', mask: '255.255.255.240', max: 10, dns: DNS }, role: 'Server room isolation: SRV-DHCP, SRV-WEB, SRV-MAIL' },
    { id: 'conf', name: 'Conference', subnet: '192.168.10.224/29', usable: '192.168.10.225 to 192.168.10.230', gateway: '192.168.10.225', router: 'R-CONF', ssid: 'DESX-CONF',
      // The report prints the CONF pool DNS as 192.168.10.21; kept as printed.
      pool: { name: 'CONF', start: '192.168.10.226', mask: '255.255.255.248', max: 6, dns: '192.168.10.21' }, role: '4 laptops + 1 wired PC + spare; reachable by every department' },
    { id: 'infra', name: 'Infra / core links', subnet: '192.168.10.240/28', usable: '192.168.10.241 to 192.168.10.254', gateway: '192.168.10.241', router: 'R-CORE-FW', ssid: null,
      pool: null, role: 'Core and routed uplinks, OSPF next hops (shared segment on DIST-SW)' },
  ];
  const ISP = { subnet: '8.10.1.0/24', core: '8.10.1.10', isp: '8.10.1.2', test: '8.8.8.8' };

  // ---------- Endpoints the simulator offers ----------
  // Departments are evaluated at subnet level: every ACL line is aligned to a
  // subnet boundary, so any host in the subnet gets the same answer.
  const ENDPOINTS = {};
  for (const z of ZONES) {
    if (z.id === 'infra' || z.id === 'srv') continue;
    ENDPOINTS[z.id] = { id: z.id, label: `${z.name} host (${z.subnet})`, zone: z.id, prefix: z.subnet, node: `${z.id}-pc1`, dstNode: `${z.id}-pc2` };
  }
  Object.assign(ENDPOINTS, {
    'srv-web': { id: 'srv-web', label: 'SRV-WEB intranet (192.168.10.211)', zone: 'srv', prefix: '192.168.10.211/32', node: 'srv-web' },
    'srv-mail': { id: 'srv-mail', label: 'SRV-MAIL (192.168.10.212)', zone: 'srv', prefix: '192.168.10.212/32', node: 'srv-mail' },
    'srv-dns': { id: 'srv-dns', label: 'DNS service (192.168.10.210)', zone: 'srv', prefix: '192.168.10.210/32', node: 'srv-web',
      note: 'The report puts DNS 192.168.10.210 on SRV-WEB, whose own address it gives as 192.168.10.211.' },
    'srv-dhcp': { id: 'srv-dhcp', label: 'SRV-DHCP (server subnet 192.168.10.208/28)', zone: 'srv', prefix: '192.168.10.208/28', node: 'srv-dhcp',
      note: 'The report does not give SRV-DHCP its own address; any host in 192.168.10.208/28 gets this result. DHCP relay is not described, so this models a unicast request to the server subnet.' },
    'isp': { id: 'isp', label: 'R-ISP (8.10.1.2)', zone: 'outside', prefix: '8.10.1.2/32', node: 'isp' },
    'net': { id: 'net', label: 'Public test IP (8.8.8.8)', zone: 'outside', prefix: '8.8.8.8/32', node: 'net' },
  });
  const SOURCES = ['design', 'pm', 'hr', 'fin', 'it', 'conf', 'srv-web', 'isp'];
  const DESTINATIONS = ['design', 'pm', 'hr', 'fin', 'it', 'conf', 'srv-web', 'srv-mail', 'srv-dns', 'srv-dhcp', 'isp', 'net'];

  // ZBF names (report Task 3): PM-IN-OUT inspects these; everything else is class-default drop.
  const SERVICES = {
    icmp: { label: 'ICMP echo (ping)', zbf: 'icmp' },
    http: { label: 'HTTP tcp/80', zbf: 'http' },
    https: { label: 'HTTPS tcp/443', zbf: 'https' },
    dns: { label: 'DNS udp/53', zbf: 'dns' },
    smtp: { label: 'SMTP tcp/25', zbf: 'smtp' },
    pop3: { label: 'POP3 tcp/110', zbf: 'pop3' },
    dhcp: { label: 'DHCP udp/67', zbf: null },
    ssh: { label: 'SSH tcp/22', zbf: null },
  };

  // ---------- Rules ----------
  // DEPT_CONTROL as printed by `show access-lists` on R-CORE-FW (report section 9 screenshot).
  const DEVICE_ACL = [
    [10, 'permit', 'any', '8.10.1.0 0.0.0.255'],
    [20, 'permit', '192.168.10.0 0.0.0.63', '192.168.10.64 0.0.0.63'],
    [30, 'permit', '192.168.10.64 0.0.0.63', '192.168.10.0 0.0.0.63'],
    [40, 'permit', '192.168.10.128 0.0.0.31', '192.168.10.128 0.0.0.31'],
    [50, 'permit', '192.168.10.128 0.0.0.31', '192.168.10.208 0.0.0.15'],
    [60, 'permit', '192.168.10.160 0.0.0.31', '192.168.10.160 0.0.0.31'],
    [70, 'permit', '192.168.10.160 0.0.0.31', '192.168.10.64 0.0.0.63'],
    [80, 'permit', '192.168.10.160 0.0.0.31', '192.168.10.208 0.0.0.15'],
    [90, 'permit', '192.168.10.192 0.0.0.15', 'any'],
    [100, 'permit', 'any', '192.168.10.208 0.0.0.15'],
    [110, 'permit', 'any', '192.168.10.224 0.0.0.7'],
    [120, 'deny', 'any', 'any'],
  ].map(([seq, action, src, dst]) => ({ id: String(seq), seq, action, src, dst, text: `${seq} ${action} ip ${src} ${dst}` }));

  // The "commands I used" listing in the same section. It differs from the device output.
  const PLAN_ACL = [
    ['permit', '192.168.10.0 0.0.0.63', '192.168.10.64 0.0.0.63', 'Design ↔ PM'],
    ['permit', '192.168.10.64 0.0.0.63', '192.168.10.0 0.0.0.63', 'Design ↔ PM'],
    ['permit', '192.168.10.128 0.0.0.31', '192.168.10.128 0.0.0.31', 'HR internal + servers'],
    ['permit', '192.168.10.128 0.0.0.31', '192.168.10.208 0.0.0.15', 'HR internal + servers'],
    ['permit', '192.168.10.160 0.0.0.31', '192.168.10.64 0.0.0.63', 'Finance ↔ PM and self + servers'],
    ['permit', '192.168.10.160 0.0.0.31', '192.168.10.160 0.0.0.31', 'Finance ↔ PM and self + servers'],
    ['permit', '192.168.10.160 0.0.0.31', '192.168.10.208 0.0.0.15', 'Finance ↔ PM and self + servers'],
    ['permit', '192.168.10.192 0.0.0.15', 'any', 'IT → All'],
    ['permit', '192.168.10.224 0.0.0.7', 'any', 'Conference → All (shared)'],
    ['permit', 'any', '192.168.10.208 0.0.0.15', 'Servers (for visibility to allowed sources)'],
    ['deny', 'any', 'any', 'Block everything else'],
  ].map(([action, src, dst, comment], i) => ({ id: `P${i + 1}`, seq: null, action, src, dst, comment, text: `${action} ip ${src} ${dst}` }));

  const RULESETS = { device: DEVICE_ACL, plan: PLAN_ACL };
  const ZBF = {
    inOut: { policy: 'PM-IN-OUT', inspect: ['dns', 'http', 'https', 'icmp', 'smtp', 'pop3'] },
    outIn: { policy: 'PM-OUT-IN', action: 'drop' },
  };

  // ---------- Address maths ----------
  const ipToInt = (ip) => ip.split('.').reduce((a, o) => ((a << 8) | Number(o)) >>> 0, 0);
  const parsePrefix = (p) => { const [ip, len] = p.split('/'); return { addr: ipToInt(ip), len: Number(len) }; };
  const maskOf = (len) => (len === 0 ? 0 : (0xffffffff << (32 - len)) >>> 0);
  // ACL term "a.b.c.d w.x.y.z" or "any" -> prefix. All terms in the report are contiguous wildcards.
  function termToPrefix(term) {
    if (term === 'any') return { addr: 0, len: 0 };
    const [ip, wild] = term.split(' ');
    const w = ipToInt(wild);
    const len = 32 - Math.log2(w + 1);
    if (!Number.isInteger(len)) throw new Error(`non-contiguous wildcard: ${term}`);
    return { addr: ipToInt(ip), len };
  }
  // True when the whole endpoint prefix sits inside the ACL term.
  function covers(term, prefix) {
    const t = termToPrefix(term);
    const p = parsePrefix(prefix);
    return t.len <= p.len && ((p.addr & maskOf(t.len)) >>> 0) === ((t.addr & maskOf(t.len)) >>> 0);
  }

  function firstMatch(ruleset, srcPrefix, dstPrefix) {
    const rules = RULESETS[ruleset];
    if (!rules) throw new Error(`unknown ruleset: ${ruleset}`);
    for (const r of rules) if (covers(r.src, srcPrefix) && covers(r.dst, dstPrefix)) return r;
    return null; // implicit deny; unreachable here because both lists end in deny ip any any
  }

  const zoneById = (id) => ZONES.find((z) => z.id === id);
  const listName = (rs) => (rs === 'plan' ? 'DEPT_CONTROL (planning listing)' : 'DEPT_CONTROL');

  // ---------- Evaluation ----------
  // opts: { src, dst, service, ruleset: 'device'|'plan', roundTrip: bool }
  function evaluate(opts) {
    const { src: sId, dst: dId, service = 'icmp', ruleset = 'device', roundTrip = false } = opts;
    const src = ENDPOINTS[sId];
    const dst = ENDPOINTS[dId];
    const svc = SERVICES[service];
    if (!src || !dst || !svc) throw new Error('unknown source, destination or service');
    const res = { src: sId, dst: dId, service, ruleset, roundTrip, verdict: null, decidedBy: null, path: [], stopAt: null, steps: [], notes: [] };
    if (dst.note) res.notes.push(dst.note);
    const srcOut = src.zone === 'outside';
    const dstOut = dst.zone === 'outside';
    const srcZone = zoneById(src.zone);
    const dstZone = zoneById(dst.zone);
    const leg = (zoneId, hostNode) => zoneId === 'srv' ? [hostNode, 'srv-sw', 'srv-r'] : [hostNode, `${zoneId}-sw`, `${zoneId}-r`];

    if (srcOut && dstOut) throw new Error('both ends are outside; nothing to evaluate');

    if (srcOut) {
      res.path = ['isp', 'core'];
      res.stopAt = 'core';
      res.verdict = 'DENY';
      res.decidedBy = { device: 'R-CORE-FW', kind: 'zbf', list: 'ZBF zone pair OUTSIDE → INSIDE', id: ZBF.outIn.policy, text: `policy ${ZBF.outIn.policy}: drop (unsolicited inbound)` };
      res.steps.push({ node: 'isp', text: `${src.label} opens a new ${svc.label} session towards ${dst.label}.` });
      res.steps.push({ node: 'core', text: `R-CORE-FW g0/0/0 is in zone OUTSIDE. Zone pair OUTSIDE → INSIDE uses ${ZBF.outIn.policy}, which drops traffic that is not a reply to an inspected inside session.`, verdict: 'DENY' });
      return res;
    }

    if (!dstOut && src.zone === dst.zone) {
      const dn = dst.dstNode || dst.node;
      res.path = [src.node, src.zone === 'srv' ? 'srv-sw' : `${src.zone}-sw`, dn];
      res.verdict = 'PERMIT';
      res.decidedBy = { device: srcZone.router, kind: 'local', list: 'Same subnet', id: 'local', text: `same subnet ${srcZone.subnet}: switched locally, never reaches R-CORE-FW` };
      res.steps.push({ node: res.path[1], text: `Both ends are in ${srcZone.subnet}. The access switch delivers the frame directly; no router or firewall is involved.`, verdict: 'PERMIT' });
      const selfLine = RULESETS[ruleset].find((r) => r.src === r.dst && covers(r.src, srcZone.subnet));
      if (selfLine) res.notes.push(`ACL line ${selfLine.id} (${selfLine.text}) permits this subnet to itself, but that traffic never crosses the core, so the line cannot match.`);
      return res;
    }

    // Inside source: leg up to the core, then DEPT_CONTROL inbound on g0/0/1.
    const up = leg(src.zone, src.node);
    res.steps.push({ node: up[0], text: `${src.label} sends ${svc.label} to ${dst.label} via its gateway ${srcZone.gateway} (${srcZone.router}).` });
    res.steps.push({ node: 'dist', text: `${srcZone.router} forwards over the 192.168.10.240/28 core segment through DIST-SW to R-CORE-FW g0/0/1.` });
    const rule = firstMatch(ruleset, src.prefix, dst.prefix);
    const aclDecision = { device: 'R-CORE-FW', kind: 'acl', list: `${listName(ruleset)} in, g0/0/1`, id: rule.id, text: rule.text };
    if (rule.action === 'deny') {
      res.path = [...up, 'dist', 'core'];
      res.stopAt = 'core';
      res.verdict = 'DENY';
      res.decidedBy = aclDecision;
      res.steps.push({ node: 'core', text: `Inbound ACL ${listName(ruleset)}: first match is line ${rule.id}, "${rule.text}".`, verdict: 'DENY' });
      return res;
    }
    res.steps.push({ node: 'core', text: `Inbound ACL ${listName(ruleset)}: first match is line ${rule.id}, "${rule.text}".`, verdict: 'PERMIT' });

    if (dstOut) {
      res.path = [...up, 'dist', 'core', 'isp'];
      if (dId === 'net') res.path.push('net');
      if (svc.zbf && ZBF.inOut.inspect.includes(svc.zbf)) {
        res.verdict = 'PERMIT';
        res.decidedBy = { device: 'R-CORE-FW', kind: 'zbf', list: 'ZBF zone pair INSIDE → OUTSIDE', id: ZBF.inOut.policy, text: `policy ${ZBF.inOut.policy}: inspect ${svc.zbf}`, acl: aclDecision };
        res.steps.push({ node: 'core', text: `Zone pair INSIDE → OUTSIDE, ${ZBF.inOut.policy}: ${svc.zbf} is inspected, so the session is allowed and its replies return through the firewall state. NAT_INSIDE (192.168.10.0/24) translates the source.`, verdict: 'PERMIT' });
        res.steps.push({ node: res.path[res.path.length - 1], text: `Leaves g0/0/0 (8.10.1.10) towards ${dst.label}.` });
        if (dId === 'net') res.notes.push('The report lists 8.8.8.8 as a public test IP "reachable when NAT + ZBF permits" and records transient ping anomalies to public IPs as a Packet Tracer limitation. It gives no verified result for this flow.');
      } else {
        res.path = [...up, 'dist', 'core'];
        res.stopAt = 'core';
        res.verdict = 'DENY';
        res.decidedBy = { device: 'R-CORE-FW', kind: 'zbf', list: 'ZBF zone pair INSIDE → OUTSIDE', id: ZBF.inOut.policy, text: `policy ${ZBF.inOut.policy}: class-default drop (${svc.label} is not inspected)`, acl: aclDecision };
        res.steps.push({ node: 'core', text: `Zone pair INSIDE → OUTSIDE, ${ZBF.inOut.policy}: ${svc.label} is not in the inspect list (dns, http, https, icmp, smtp, pop3), so class-default drops it.`, verdict: 'DENY' });
      }
      if (roundTrip) res.notes.push('Replies from OUTSIDE return through ZBF state on g0/0/0; no inbound ACL is described there, so round-trip mode gives the same answer.');
      return res;
    }

    const down = leg(dst.zone, dst.dstNode || dst.node).reverse();
    res.path = [...up, 'dist', 'core', 'dist', ...down];
    res.verdict = 'PERMIT';
    res.decidedBy = aclDecision;
    res.steps.push({ node: down[down.length - 1], text: `R-CORE-FW routes back out g0/0/1 through DIST-SW to ${dstZone.router} and on to ${dst.label}.` });

    if (roundTrip) {
      // The ACL is stateless and the reply also enters g0/0/1, so it is checked too.
      const back = firstMatch(ruleset, dst.prefix, src.prefix);
      res.reply = { id: back.id, text: back.text, action: back.action };
      if (back.action === 'deny') {
        res.verdict = 'DENY';
        res.stopAt = 'core';
        res.decidedBy = { ...aclDecision, id: back.id, text: back.text, reply: true };
        res.steps.push({ node: 'core', text: `Reply from ${dst.label} enters g0/0/1 and meets ${listName(ruleset)} again: first match is line ${back.id}, "${back.text}". The request got through, the answer does not.`, verdict: 'DENY' });
      } else {
        res.steps.push({ node: 'core', text: `Reply enters g0/0/1: first match is line ${back.id}, "${back.text}".`, verdict: 'PERMIT' });
      }
    }
    return res;
  }

  // ---------- The report's verification table (section 3.5) ----------
  const DEPTS = ['design', 'pm', 'hr', 'fin', 'it'];
  const VERIFICATION = [
    { row: 1, test: 'Finance → Design/HR/PM', expected: 'Blocked', reported: 'Blocked', checks: ['design', 'hr', 'pm'].map((d) => ({ src: 'fin', dst: d, service: 'icmp' })) },
    { row: 2, test: 'IT → Finance/HR/Design', expected: 'Allowed', reported: 'Allowed', checks: ['fin', 'hr', 'design'].map((d) => ({ src: 'it', dst: d, service: 'icmp' })) },
    { row: 3, test: 'Any Department → Servers', expected: 'Allowed', reported: 'Allowed', checks: DEPTS.map((s) => ({ src: s, dst: 'srv-web', service: 'icmp' })) },
    { row: 4, test: 'Any Department → Conference Subnet', expected: 'Allowed', reported: 'Allowed', checks: DEPTS.map((s) => ({ src: s, dst: 'conf', service: 'icmp' })) },
    { row: 5, test: 'Unsolicited External → Internal', expected: 'Blocked', reported: 'Blocked', checks: [{ src: 'isp', dst: 'srv-web', service: 'http' }] },
  ];

  function replay({ ruleset = 'device', roundTrip = false } = {}) {
    const rows = [];
    for (const v of VERIFICATION) {
      for (const c of v.checks) {
        const r = evaluate({ ...c, ruleset, roundTrip });
        const engine = r.verdict === 'PERMIT' ? 'Allowed' : 'Blocked';
        rows.push({ row: v.row, test: v.test, ...c, expected: v.expected, engine, rule: r.decidedBy.id, ruleText: r.decidedBy.text, match: engine === v.expected });
      }
    }
    return { ruleset, roundTrip, total: rows.length, matched: rows.filter((r) => r.match).length, rows };
  }

  // ---------- Consistency checks on the addressing plan ----------
  const intToIp = (n) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
  function audit() {
    const findings = [];
    const nets = ZONES.map((z) => ({ z, ...parsePrefix(z.subnet) }));
    for (let i = 0; i < nets.length; i++) for (let j = i + 1; j < nets.length; j++) {
      const a = nets[i], b = nets[j], len = Math.min(a.len, b.len);
      if (((a.addr & maskOf(len)) >>> 0) === ((b.addr & maskOf(len)) >>> 0)) findings.push({ zone: a.z.id, kind: 'overlap', text: `${a.z.subnet} overlaps ${b.z.subnet}` });
    }
    const used = nets.reduce((s, n) => s + 2 ** (32 - n.len), 0);
    if (used < 256) findings.push({ zone: null, kind: 'unallocated', text: `${256 - used} addresses of 192.168.10.0/24 are not allocated (192.168.10.232/29).` });
    for (const n of nets) {
      const z = n.z;
      const bcast = (n.addr | (~maskOf(n.len) >>> 0)) >>> 0;
      if (ipToInt(z.gateway) !== n.addr + 1) findings.push({ zone: z.id, kind: 'gateway', text: `${z.name} gateway is not the first usable address` });
      if (!z.pool) continue;
      const start = ipToInt(z.pool.start);
      const last = start + z.pool.max - 1;
      if (last >= bcast) findings.push({ zone: z.id, kind: 'pool-size', text: `${z.pool.name} pool: start ${z.pool.start} + ${z.pool.max} users ends at ${intToIp(last)}, which is ${last === bcast ? 'the broadcast address' : 'outside the subnet'} of ${z.subnet}.` });
      if (z.pool.dns !== DNS) findings.push({ zone: z.id, kind: 'dns', text: `${z.pool.name} pool DNS is printed as ${z.pool.dns}; every other pool uses ${DNS}.` });
    }
    const srv = zoneById('srv');
    if (srv.pool.start === '192.168.10.211') findings.push({ zone: 'srv', kind: 'pool-overlap', text: 'SRV pool starts at 192.168.10.211, the address the report gives SRV-WEB.' });
    return findings;
  }

  return { ZONES, ISP, ENDPOINTS, SOURCES, DESTINATIONS, SERVICES, DEVICE_ACL, PLAN_ACL, ZBF, VERIFICATION, evaluate, replay, audit, covers, firstMatch };
});
