'use strict';
// Builds results/summary.json and results/verification.json from the policy engine.
// Run: node scripts/summary.js
const fs = require('node:fs');
const path = require('node:path');
const Z = require('../docs/assets/policy.js');

function buildSummary() {
  const first = Z.replay();
  const round = Z.replay({ roundTrip: true });
  const userSubnets = Z.ZONES.filter((z) => z.id !== 'infra').length;
  const passedInReport = Z.VERIFICATION.filter((v) => v.reported === v.expected).length;
  return {
    project: 'cisco-zone-firewall-segmentation',
    headline: `A ${userSubnets} subnet office network held apart by a ${Z.DEVICE_ACL.length} line core ACL and a two zone firewall; the policy engine replays the report's ${Z.VERIFICATION.length} verification tests as ${first.total} checks and reproduces ${first.matched}, and the one miss is a conflict inside the report itself.`,
    metrics: [
      { label: 'Verification tests the report marks passed', value: `${passedInReport} of ${Z.VERIFICATION.length}` },
      { label: 'Checks reproduced by the engine', value: `${first.matched} of ${first.total}` },
      { label: 'Checks a stateless round trip would pass', value: `${round.matched} of ${round.total}` },
      { label: 'Department and service subnets', value: String(userSubnets) },
      { label: 'Core ACL lines (DEPT_CONTROL)', value: String(Z.DEVICE_ACL.length) },
      { label: 'Firewall zones (ZBF)', value: '2' },
      { label: 'DHCP pools', value: String(Z.ZONES.filter((z) => z.pool).length) },
      { label: 'Wireless access points', value: String(Z.ZONES.filter((z) => z.ssid).length) },
      { label: 'Addressing findings from the audit', value: String(Z.audit().length) },
    ],
    charts: [],
  };
}

if (require.main === module) {
  const out = path.join(__dirname, '..', 'results');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(buildSummary(), null, 2) + '\n');
  const verification = { firstPacket: Z.replay(), statelessRoundTrip: Z.replay({ roundTrip: true }), planningListing: Z.replay({ ruleset: 'plan' }), audit: Z.audit() };
  fs.writeFileSync(path.join(out, 'verification.json'), JSON.stringify(verification, null, 2) + '\n');
  console.log(buildSummary().headline);
}

module.exports = { buildSummary };
