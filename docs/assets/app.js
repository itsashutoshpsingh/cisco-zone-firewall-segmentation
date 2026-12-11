/* zonewall page script: map, simulator, verification replay and tables. */
(function () {
  'use strict';
  const Z = window.Zonewall;
  const $ = (s, el = document) => el.querySelector(s);
  const NS = 'http://www.w3.org/2000/svg';
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = window.matchMedia('(max-width: 640px)');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const zone = (id) => Z.ZONES.find((z) => z.id === id);
  const SHORT = { design: 'DESIGN', pm: 'PM', hr: 'HR', fin: 'FIN', it: 'IT', srv: 'SRV', conf: 'CONF' };

  // ---------- Map layouts ----------
  // wide: report-like (server room top left, conference top right, departments below)
  // tall: two columns with a vertical core segment, for narrow screens
  const LAYOUTS = {
    wide: {
      w: 850, h: 594, fz: 17, fs: 13, fl: 11, bus: false,
      top: { isp: [425, 36], net: [292, 36], core: [425, 124], dist: [425, 216] }, boundary: [275, 80, 575], blabelEnd: true,
      boxes: { srv: [9, 14, 250, 232], conf: [591, 14, 250, 232], design: [9, 304, 160, 282], pm: [177, 304, 160, 282], hr: [345, 304, 160, 282], fin: [513, 304, 160, 282], it: [681, 304, 160, 282] },
    },
    tall: {
      w: 400, h: 1078, fz: 17, fs: 13, fl: 12, bus: true,
      top: { isp: [200, 36], net: [318, 36], core: [200, 122], dist: [200, 204] }, boundary: [24, 80, 376],
      boxes: { srv: [8, 248, 176, 196], conf: [216, 248, 176, 196], design: [8, 456, 176, 196], pm: [216, 456, 176, 196], hr: [8, 664, 176, 196], fin: [216, 664, 176, 196], it: [8, 872, 176, 196] },
    },
  };

  function buildGraph(L) {
    const N = {};
    const links = [];
    const add = (id, type, x, y, o = {}) => { N[id] = { id, type, x, y, ...o }; };
    add('isp', 'router', ...L.top.isp, { label: 'R-ISP', side: 'right', info: 'isp' });
    add('net', 'cloud', ...L.top.net, { label: '8.8.8.8', side: 'right', info: 'net' });
    add('core', 'firewall', ...L.top.core, { label: 'R-CORE-FW', side: 'right', info: 'core' });
    add('dist', 'dist', ...L.top.dist, { label: 'DIST-SW', side: 'right', info: 'dist' });
    links.push(['isp', 'net', 'wifi'], ['core', 'isp'], ['dist', 'core']);
    let busEnd = L.top.dist[1];
    for (const [zid, [x, y, w, h]] of Object.entries(L.boxes)) {
      const ch = h - 50; // content height above the header
      const at = (fx, fy) => [x + w * fx, y + 10 + ch * fy];
      const left = L.bus && x + w / 2 < L.w / 2;
      const rx = zid === 'srv' && !L.bus ? 0.82 : zid === 'conf' && !L.bus ? 0.18 : 0.5;
      add(`${zid}-r`, 'router', ...at(rx, 0.1), { zone: zid, label: zone(zid).router, side: left ? 'left' : 'right' });
      add(`${zid}-sw`, 'switch', ...at(0.5, 0.42), { zone: zid, label: `SW-${SHORT[zid]}`, side: 'right' });
      links.push([`${zid}-sw`, `${zid}-r`]);
      if (L.bus) {
        const r = N[`${zid}-r`];
        add(`${zid}-tap`, 'tap', L.w / 2, r.y);
        links.push([`${zid}-r`, `${zid}-tap`]);
        busEnd = Math.max(busEnd, r.y);
      } else links.push([`${zid}-r`, 'dist']);
      if (zid === 'srv') {
        [['srv-dhcp', 'SRV-DHCP', 0.2], ['srv-web', 'SRV-WEB', 0.5], ['srv-mail', 'SRV-MAIL', 0.8]].forEach(([id, label, fx]) => {
          add(id, 'server', ...at(fx, 0.8), { zone: zid, label: label.slice(4), title: label, side: 'below' });
          links.push([id, 'srv-sw']);
        });
      } else if (zid === 'conf') {
        add('conf-pc1', 'pc', ...at(0.16, 0.74), { zone: zid, title: 'PC-CONF1 (wired presentation PC)' });
        add('conf-ap', 'ap', ...at(0.84, 0.62), { zone: zid, title: 'AP-CONF (WRT300N, SSID DESX-CONF)' });
        links.push(['conf-pc1', 'conf-sw'], ['conf-ap', 'conf-sw']);
        ['conf-pc2', 'conf-l2', 'conf-l3', 'conf-l4'].forEach((id, i) => {
          add(id, 'laptop', ...at(0.42 + i * 0.16, 0.97), { zone: zid, title: `Laptop CONF${i + 1} (Wi-Fi)` });
          links.push([id, 'conf-ap', 'wifi']);
        });
      } else {
        const s = SHORT[zid];
        add(`${zid}-pc1`, 'pc', ...at(0.18, 0.72), { zone: zid, title: `PC 1 in ${zone(zid).name} (wired)` });
        add(`${zid}-pc2`, 'pc', ...at(0.44, 0.72), { zone: zid, title: `PC 2 in ${zone(zid).name} (wired)` });
        add(`${zid}-ap`, 'ap', ...at(0.8, 0.6), { zone: zid, title: `AP-${s} (WRT300N, SSID DESX-${s})` });
        add(`${zid}-lap`, 'laptop', ...at(0.8, 0.97), { zone: zid, title: `Laptop in ${zone(zid).name} (Wi-Fi, WPC300N)` });
        links.push([`${zid}-pc1`, `${zid}-sw`], [`${zid}-pc2`, `${zid}-sw`], [`${zid}-ap`, `${zid}-sw`], [`${zid}-lap`, `${zid}-ap`, 'wifi']);
      }
    }
    if (L.bus) { add('bus-end', 'tap', L.w / 2, busEnd); links.push(['dist', 'bus-end']); }
    return { N, links };
  }

  const ICONS = `
  <symbol id="i-router" viewBox="-15 -15 30 30"><circle r="12" style="fill:var(--surface)" stroke="currentColor" stroke-width="2.2"/><path d="M-6.5 0h13M0-6.5v13M4 -3l2.5 3-2.5 3M-4 -3l-2.5 3 2.5 3" fill="none" stroke="currentColor" stroke-width="1.8"/></symbol>
  <symbol id="i-firewall" viewBox="-18 -14 36 28"><rect x="-16" y="-12" width="32" height="24" rx="3" fill="currentColor"/><path d="M-16-4h32M-16 4h32M-6-12v8M6-4v8M-6 4v8" style="stroke:var(--surface)" stroke-width="1.6"/></symbol>
  <symbol id="i-dist" viewBox="-20 -11 40 22"><rect x="-18" y="-9" width="36" height="18" rx="3" style="fill:var(--surface)" stroke="currentColor" stroke-width="2.2"/><path d="M-10-3h18l-3-2.5M10 3h-18l3 2.5" fill="none" stroke="currentColor" stroke-width="1.7"/></symbol>
  <symbol id="i-switch" viewBox="-16 -9 32 18"><rect x="-14" y="-7" width="28" height="14" rx="2.5" style="fill:var(--surface)" stroke="currentColor" stroke-width="2"/><path d="M-7-2.5h13l-2.5-2M7 2.5h-13l2.5 2" fill="none" stroke="currentColor" stroke-width="1.5"/></symbol>
  <symbol id="i-ap" viewBox="-13 -13 26 26"><circle cy="5" r="3.5" fill="currentColor"/><path d="M-6.5-1a9 9 0 0 1 13 0M-10.5-5.5a15 15 0 0 1 21 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></symbol>
  <symbol id="i-pc" viewBox="-11 -11 22 22"><rect x="-9" y="-8" width="18" height="12.5" rx="1.5" style="fill:var(--surface)" stroke="currentColor" stroke-width="1.8"/><path d="M-4.5 8h9M0 4.5V8" stroke="currentColor" stroke-width="1.8"/></symbol>
  <symbol id="i-laptop" viewBox="-11 -9 22 18"><rect x="-7" y="-6" width="14" height="9" rx="1.2" style="fill:var(--surface)" stroke="currentColor" stroke-width="1.7"/><path d="M-10 5.5h20" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></symbol>
  <symbol id="i-server" viewBox="-9 -13 18 26"><rect x="-7" y="-11" width="14" height="22" rx="2" style="fill:var(--surface)" stroke="currentColor" stroke-width="1.8"/><path d="M-4-5h8M-4 0h8M-4 5h8" stroke="currentColor" stroke-width="1.5"/></symbol>
  <symbol id="i-cloud" viewBox="-16 -12 32 24"><path d="M-10 8h19a6.5 6.5 0 0 0 .5-13 8.5 8.5 0 0 0-16-1.5A6.5 6.5 0 0 0-10 8z" style="fill:var(--surface)" stroke="currentColor" stroke-width="1.9"/></symbol>`;
  const SIZE = { router: 30, firewall: 36, dist: 40, switch: 30, ap: 24, pc: 22, laptop: 22, server: 22, cloud: 34 };

  const INFO = {
    core: { title: 'R-CORE-FW (ISR) · core firewall router', rows: [['Outside', '<span class="ip">g0/0/0 8.10.1.10/24</span>, zone OUTSIDE'], ['Inside', '<span class="ip">g0/0/1 192.168.10.241</span> on 192.168.10.240/28, zone INSIDE'], ['ACL', 'DEPT_CONTROL inbound on g0/0/1, 12 lines'], ['ZBF', 'PM-IN-OUT inspects dns, http, https, icmp, smtp, pop3; PM-OUT-IN drops'], ['NAT', 'NAT_INSIDE permits 192.168.10.0/24'], ['Route', 'Default <span class="ip">0.0.0.0/0 via 8.10.1.2</span>']] },
    isp: { title: 'R-ISP · simulated internet provider', rows: [['Address', '<span class="ip">g0/0/0 8.10.1.2/24</span>'], ['Link', '8.10.1.0/24 to R-CORE-FW 8.10.1.10'], ['Route back', '<span class="ip">192.168.10.0/24 via 8.10.1.10</span> (static)']] },
    net: { title: 'Public test IP', rows: [['Address', '<span class="ip">8.8.8.8</span>'], ['Report', 'ICMP reachable "when NAT + ZBF permits"; ping anomalies to public IPs recorded as a lab limitation']] },
    dist: { title: 'DIST-SW (3560-24PS) · distribution switch', rows: [['Role', 'Layer 2 aggregation of every zone router and the core'], ['Segment', '<span class="ip">192.168.10.240/28</span>, OSPF area 0'], ['Next hops', 'Report: .242 to .248 for the zone routers']] },
  };
  function zoneInfo(z) {
    const rows = [['Subnet', `<span class="ip">${z.subnet}</span>`], ['Usable', `<span class="ip">${z.usable}</span>`], ['Gateway', `<span class="ip">${z.gateway}</span> on ${z.router}`]];
    if (z.pool) rows.push(['DHCP pool', `${z.pool.name}: from <span class="ip">${z.pool.start}</span>, mask <span class="ip">${z.pool.mask}</span>, max ${z.pool.max} users`], ['DNS', `<span class="ip">${z.pool.dns}</span>`]);
    if (z.ssid) rows.push(['Wi-Fi', `${z.ssid}, WPA2-Personal (AES) on a WRT300N`]);
    rows.push(['Role', esc(z.role)]);
    return { title: `${z.name} zone`, rows };
  }

  let graph = null;
  let layout = null;
  let svg = null;
  let last = null; // last evaluation result, redrawn after a layout change

  function el(tag, attrs, parent) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }

  function renderMap() {
    layout = narrow.matches ? LAYOUTS.tall : LAYOUTS.wide;
    graph = buildGraph(layout);
    const L = layout;
    const host = $('#map');
    host.innerHTML = '';
    svg = el('svg', { viewBox: `0 0 ${L.w} ${L.h}`, role: 'img', 'aria-labelledby': 'map-t', focusable: 'false' }, host);
    el('title', { id: 'map-t' }, svg).textContent = 'DesX Zolutions topology: R-ISP and the internet above the firewall boundary, R-CORE-FW, DIST-SW, the server room, conference room and five department zones.';
    const defs = el('defs', {}, svg);
    defs.innerHTML = ICONS;

    // Zone boxes (focusable)
    const zl = el('g', {}, svg);
    for (const [zid, [x, y, w, h]] of Object.entries(L.boxes)) {
      const z = zone(zid);
      const g = el('g', { class: 'zone', tabindex: '0', 'data-info': zid, 'aria-label': `${z.name} zone, ${z.subnet}, gateway ${z.gateway}. Focus shows details.` }, zl);
      el('rect', { class: 'box', x, y, width: w, height: h, rx: 10 }, g);
      el('text', { class: 'zname', x: x + 12, y: y + h - 26, 'font-size': L.fz }, g).textContent = z.name;
      el('text', { class: 'znet', x: x + 12, y: y + h - 9, 'font-size': L.fs }, g).textContent = z.subnet;
    }
    // Firewall boundary between OUTSIDE and INSIDE
    const [bx1, by, bx2] = L.boundary;
    el('line', { class: 'boundary', x1: bx1, y1: by, x2: bx2, y2: by }, svg);
    const bl = L.blabelEnd ? { x: bx2, 'text-anchor': 'end' } : { x: bx1 };
    el('text', { class: 'blabel', ...bl, y: by - 6, 'font-size': L.fl }, svg).textContent = 'OUTSIDE';
    el('text', { class: 'blabel', ...bl, y: by + 15, 'font-size': L.fl }, svg).textContent = 'INSIDE';

    // Links
    const ll = el('g', {}, svg);
    for (const [a, b, kind] of graph.links) {
      const A = graph.N[a], B = graph.N[b];
      el('line', { class: `link${kind ? ' ' + kind : ''}`, x1: A.x, y1: A.y, x2: B.x, y2: B.y }, ll);
    }
    el('g', { id: 'route-layer' }, svg);

    // Nodes
    const nl = el('g', {}, svg);
    for (const n of Object.values(graph.N)) {
      if (n.type === 'tap') continue;
      const hub = ['core', 'isp', 'dist', 'net'].includes(n.id);
      const g = el('g', { class: `node${n.id === 'core' ? ' core' : ''}${hub ? ' hub' : ''}`, id: `n-${n.id}`, 'data-info': n.info || n.zone || '' }, nl);
      if (hub) {
        g.setAttribute('tabindex', '0');
        g.setAttribute('aria-label', `${INFO[n.id].title}. Focus shows details.`);
        el('circle', { class: 'ring', cx: n.x, cy: n.y, r: 24 }, g);
      }
      el('title', {}, g).textContent = n.title || n.label;
      const s = SIZE[n.type];
      el('use', { href: `#i-${n.type}`, x: n.x - s / 2, y: n.y - s / 2, width: s, height: s }, g);
      if (n.label && n.side) {
        const off = s / 2 + 5;
        const t = el('text', { class: `nlabel${hub ? ' strong' : ''}`, 'font-size': L.fl }, g);
        if (n.side === 'below') { t.setAttribute('x', n.x); t.setAttribute('y', n.y + s / 2 + L.fl + 2); t.setAttribute('text-anchor', 'middle'); }
        else { t.setAttribute('x', n.side === 'left' ? n.x - off : n.x + off); t.setAttribute('y', n.y + 4); if (n.side === 'left') t.setAttribute('text-anchor', 'end'); }
        t.textContent = n.label;
      }
    }

    const show = (e) => { const t = e.target.closest('[data-info]'); if (t && t.dataset.info) showInfo(t.dataset.info); };
    svg.addEventListener('mouseover', show);
    svg.addEventListener('focusin', show);
    if (last) drawRoute(last, false);
  }

  function showInfo(key) {
    const z = zone(key);
    const d = z ? zoneInfo(z) : INFO[key];
    if (!d) return;
    $('#info').innerHTML = `<h3>${esc(d.title)}</h3><dl>${d.rows.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
    svg.querySelectorAll('.zone').forEach((g) => g.classList.toggle('sel', g.dataset.info === key));
  }

  // Insert Wi-Fi hops and, on the narrow layout, the vertical core segment.
  function expand(path) {
    const out = [];
    for (let i = 0; i < path.length; i++) {
      const a = path[i], b = path[i + 1];
      out.push(a);
      if (!b) break;
      const A = graph.N[a], B = graph.N[b];
      if (A.type === 'laptop' && B.type === 'switch') out.push(`${A.zone}-ap`);
      if (A.type === 'switch' && B.type === 'laptop') out.push(`${B.zone}-ap`);
      if (layout.bus && A.type === 'router' && b === 'dist') out.push(`${A.zone}-tap`);
      if (layout.bus && a === 'dist' && B.type === 'router') out.push(`${B.zone}-tap`);
    }
    return out;
  }

  let anim = 0;
  function drawRoute(res, animate) {
    cancelAnimationFrame(anim);
    const layer = $('#route-layer', svg);
    layer.innerHTML = '';
    svg.querySelectorAll('.node.hot').forEach((n) => n.classList.remove('hot'));
    const ids = expand(res.path);
    const pts = ids.map((id) => graph.N[id]).filter(Boolean);
    const cls = res.verdict === 'PERMIT' ? 'permit' : 'deny';
    const line = el('polyline', { class: `route ${cls}`, points: pts.map((p) => `${p.x},${p.y}`).join(' ') }, layer);
    ids.forEach((id) => { const n = svg.getElementById(`n-${id}`); if (n) n.classList.add('hot'); });
    const drawBlock = () => {
      if (!res.stopAt) return;
      const c = graph.N[res.stopAt];
      const bx = c.x - 30, by = c.y - 22;
      el('circle', { class: 'blockbg', cx: bx, cy: by, r: 10 }, layer);
      el('path', { class: 'block', d: `M${bx - 4.5} ${by - 4.5}l9 9M${bx + 4.5} ${by - 4.5}l-9 9` }, layer);
    };
    const len = line.getTotalLength ? line.getTotalLength() : 0;
    if (!animate || reduced.matches || !len) { drawBlock(); return; }
    line.style.strokeDasharray = `${len}`;
    line.style.strokeDashoffset = `${len}`;
    const dot = el('circle', { class: 'packet', r: 6, cx: pts[0].x, cy: pts[0].y }, layer);
    const dur = Math.min(1400, 260 + len * 1.1);
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - k, 2);
      const p = line.getPointAtLength(len * e);
      dot.setAttribute('cx', p.x);
      dot.setAttribute('cy', p.y);
      line.style.strokeDashoffset = `${len * (1 - e)}`;
      if (k < 1) anim = requestAnimationFrame(step);
      else { dot.remove(); line.style.strokeDasharray = ''; line.style.strokeDashoffset = ''; drawBlock(); }
    };
    anim = requestAnimationFrame(step);
  }

  // ---------- Simulator ----------
  const form = $('#sim');
  function fillSelect(sel, ids, groups) {
    sel.innerHTML = groups.map(([label, test]) => {
      const opts = ids.filter((id) => test(Z.ENDPOINTS[id])).map((id) => `<option value="${id}">${esc(Z.ENDPOINTS[id].label)}</option>`).join('');
      return opts ? `<optgroup label="${label}">${opts}</optgroup>` : '';
    }).join('');
  }
  const GROUPS = [['Departments and rooms', (e) => !['srv', 'outside'].includes(e.zone)], ['Server room', (e) => e.zone === 'srv'], ['Outside (ISP side)', (e) => e.zone === 'outside']];
  fillSelect(form.src, Z.SOURCES, GROUPS);
  fillSelect(form.dst, Z.DESTINATIONS, GROUPS);
  form.svc.innerHTML = Object.entries(Z.SERVICES).map(([id, s]) => `<option value="${id}">${esc(s.label)}</option>`).join('');
  form.src.value = 'design'; form.dst.value = 'srv-web'; form.svc.value = 'http';

  function syncDst() {
    const out = Z.ENDPOINTS[form.src.value].zone === 'outside';
    [...form.dst.options].forEach((o) => { o.disabled = out && Z.ENDPOINTS[o.value].zone === 'outside'; });
    if (form.dst.selectedOptions[0].disabled) form.dst.value = 'srv-web';
  }

  function ruleRowId(res) {
    const d = res.decidedBy;
    if (d.kind === 'acl') return `rule-${res.ruleset}-${d.id}`;
    if (d.kind === 'zbf') return `rule-zbf-${d.id}`;
    return null;
  }

  function renderResult(res, heading) {
    const cls = res.verdict === 'PERMIT' ? 'permit' : 'deny';
    const d = res.decidedBy;
    const s = Z.ENDPOINTS[res.src], t = Z.ENDPOINTS[res.dst];
    const where = d.kind === 'local' ? `${d.device} subnet, no firewall` : `${d.device} · ${d.list}${d.kind === 'acl' ? ` · line ${d.id}` : ''}${d.reply ? ' (on the reply)' : ''}`;
    const extra = d.acl ? `<p class="decided">The ACL let it through first: line ${esc(d.acl.id)}, <span class="mono">${esc(d.acl.text)}</span>.</p>` : '';
    const rid = ruleRowId(res);
    $('#result').innerHTML = `
      ${heading ? `<p class="decided"><strong>${esc(heading)}</strong></p>` : ''}
      <p class="decided">${esc(s.label)} → ${esc(t.label)} · ${esc(Z.SERVICES[res.service].label)}</p>
      <span class="verdict ${cls}">${res.verdict}</span>
      <p class="decided">Decided by ${esc(where)}</p>
      <code class="ruleline ${cls}">${esc(d.text)}</code>
      ${extra}
      <ol class="steps">${res.steps.map((st) => `<li>${esc(st.text)}${st.verdict ? ` <span class="tag ${st.verdict === 'PERMIT' ? 'permit' : 'deny'}">${st.verdict}</span>` : ''}</li>`).join('')}</ol>
      ${res.notes.length ? `<div class="notes">${res.notes.map((n) => `<p>${esc(n)}</p>`).join('')}</div>` : ''}
      ${rid ? `<p class="decided"><a href="#${rid}">See this rule in the rules table</a></p>` : ''}`;
    document.querySelectorAll('#rtable tr.hit').forEach((r) => r.classList.remove('hit'));
    [rid, d.acl ? `rule-${res.ruleset}-${d.acl.id}` : null].forEach((id) => { const r = id && document.getElementById(id); if (r) r.classList.add('hit'); });
  }

  function simulate(opts, animate = true, heading) {
    const res = Z.evaluate(opts);
    last = res;
    drawRoute(res, animate);
    renderResult(res, heading);
    return res;
  }
  const formOpts = () => ({ src: form.src.value, dst: form.dst.value, service: form.svc.value, ruleset: form.ruleset.value, roundTrip: form.model.value === 'round' });
  form.addEventListener('submit', (e) => { e.preventDefault(); simulate(formOpts()); });
  form.addEventListener('change', (e) => { if (e.target === form.src) syncDst(); simulate(formOpts()); });

  // ---------- Verification ----------
  const vbody = $('#vtable tbody');
  const label = (id) => Z.ENDPOINTS[id].label.replace(/ \(.*\)$/, '').replace(/ host$/, '');
  const VMODES = { 'device-first': { ruleset: 'device', roundTrip: false }, 'device-round': { ruleset: 'device', roundTrip: true }, 'plan-first': { ruleset: 'plan', roundTrip: false } };
  const vmode = () => VMODES[document.querySelector('input[name="vmode"]:checked').value];

  function vRow(r, i, done) {
    const cells = done
      ? `<td><span class="pill ${r.engine === 'Allowed' ? 'permit' : 'deny'}">${r.engine}</span></td><td class="mono">${/^P?\d+$/.test(r.rule) ? 'line ' : ''}${esc(r.rule)}</td><td>${r.match ? '<span class="ok">✓ Yes</span>' : '<span class="no">✗ No</span>'}</td>`
      : '<td>…</td><td>…</td><td>…</td>';
    return `<tr data-i="${i}" class="${done && !r.match ? 'miss' : ''}"><td>${r.row}. ${esc(r.test)}</td><td>${esc(label(r.src))} → ${esc(label(r.dst))} · ${esc(Z.SERVICES[r.service].label.split(' ')[0])}</td><td>${r.expected}</td>${cells}<td><button type="button" class="btn ghost" data-show="${i}">Show<span class="sr-only"> check ${i + 1} on the map</span></button></td></tr>`;
  }
  let vdata = null;
  function renderV(doneUpTo) {
    vbody.innerHTML = vdata.rows.map((r, i) => vRow(r, i, i < doneUpTo)).join('');
  }
  function vSummary() {
    $('#vsum').textContent = `${vdata.matched} of ${vdata.total} checks match the report.`;
  }
  function loadV() { vdata = Z.replay(vmode()); renderV(vdata.total); vSummary(); }
  document.querySelectorAll('input[name="vmode"]').forEach((r) => r.addEventListener('change', loadV));
  vbody.addEventListener('click', (e) => {
    const b = e.target.closest('[data-show]');
    if (!b) return;
    const r = vdata.rows[Number(b.dataset.show)];
    const m = vmode();
    form.src.value = r.src; syncDst(); form.dst.value = r.dst; form.svc.value = r.service;
    form.ruleset.value = m.ruleset; form.model.value = m.roundTrip ? 'round' : 'first';
    $('#explorer').scrollIntoView({ behavior: reduced.matches ? 'auto' : 'smooth' });
    simulate({ ...r, ...m }, true, `Report test ${r.row}: ${r.test}`);
  });

  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  $('#replay').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    vdata = Z.replay(vmode());
    const m = vmode();
    renderV(0);
    $('#vsum').textContent = 'Replaying…';
    if (!reduced.matches) $('#explorer').scrollIntoView({ behavior: 'smooth' });
    for (let i = 0; i < vdata.rows.length; i++) {
      const r = vdata.rows[i];
      simulate({ src: r.src, dst: r.dst, service: r.service, ...m }, true, `Replay ${i + 1} of ${vdata.total} · report test ${r.row}: ${r.test}`);
      renderV(i + 1);
      vbody.children[i].classList.add('live');
      await sleep(reduced.matches ? 0 : 900);
    }
    renderV(vdata.total);
    vSummary();
    btn.disabled = false;
  });

  // ---------- Tables ----------
  const atBody = $('#atable tbody');
  atBody.innerHTML = Z.ZONES.map((z) => `<tr><th scope="row">${esc(z.name)}</th><td class="mono">${z.subnet}</td><td class="mono">${z.usable}</td><td class="mono">${z.gateway}<br><span>${z.router}</span></td><td>${z.pool ? `${z.pool.name}: from <span class="mono">${z.pool.start}</span>, max ${z.pool.max}` : 'n/a'}</td><td class="mono">${z.pool ? z.pool.dns : 'n/a'}</td><td>${z.ssid || 'n/a'}</td><td>${esc(z.role)}</td></tr>`).join('')
    + `<tr><th scope="row">ISP link</th><td class="mono">${Z.ISP.subnet}</td><td class="mono">R-CORE-FW ${Z.ISP.core} · R-ISP ${Z.ISP.isp}</td><td class="mono">default via ${Z.ISP.isp}</td><td>…</td><td>…</td><td>…</td><td>Internet simulation; public test IP ${Z.ISP.test}</td></tr>`;
  $('#audit').innerHTML = Z.audit().map((f) => `<li>${esc(f.text)}</li>`).join('');

  const MEANING = {
    10: ['Any internal subnet → ISP link 8.10.1.0/24', 'Not in the planning listing. 8.8.8.8 is outside this range.'],
    20: ['Design → PM', 'Allowed pair in the brief.'], 30: ['PM → Design', 'Allowed pair in the brief.'],
    40: ['HR → HR', 'Cannot match: same-subnet traffic never reaches the core.'], 50: ['HR → Servers', ''],
    60: ['Finance → Finance', 'Cannot match: same-subnet traffic never reaches the core.'],
    70: ['Finance → PM', 'Conflicts with the report\'s policy and test tables, which say Finance → PM is blocked.'],
    80: ['Finance → Servers', ''], 90: ['IT → anywhere', 'Support and admin requirement.'],
    100: ['Anyone → Servers', 'Web, email and DNS shared services.'],
    110: ['Anyone → Conference', 'The planning listing has Conference → any instead.'],
    120: ['Everything else', '4091 matches in the device output.'],
  };
  const rows = [];
  Z.DEVICE_ACL.forEach((r) => rows.push([`rule-device-${r.id}`, 'R-CORE-FW · DEPT_CONTROL (device)', r.id, r.text, ...MEANING[r.seq], r.action]));
  rows.push(['rule-zbf-PM-IN-OUT', 'R-CORE-FW · ZBF INSIDE → OUTSIDE', 'PM-IN-OUT', 'inspect dns, http, https, icmp, smtp, pop3; class-default drop', 'Inside users reach the internet for these services; replies return through state', '', 'permit']);
  rows.push(['rule-zbf-PM-OUT-IN', 'R-CORE-FW · ZBF OUTSIDE → INSIDE', 'PM-OUT-IN', 'drop', 'Unsolicited inbound traffic is dropped', '', 'deny']);
  rows.push(['rule-std-nat', 'R-CORE-FW · standard ACL NAT_INSIDE', '10', 'permit 192.168.10.0 0.0.0.255', 'Source list for NAT', '', 'permit']);
  rows.push(['rule-std-1', 'R-CORE-FW · standard ACL 1', '10', 'permit 192.168.10.0 0.0.0.255', 'Same range; its use is not stated in the report', '', 'permit']);
  Z.PLAN_ACL.forEach((r) => rows.push([`rule-plan-${r.id}`, 'Planning listing (not on the device as written)', r.id, r.text, r.comment, '', r.action]));
  $('#rtable tbody').innerHTML = rows.map(([id, where, line, text, meaning, note, action]) => `<tr id="${id}"><td>${esc(where)}</td><td class="mono">${esc(line)}</td><td class="mono"><span class="pill ${action === 'deny' ? 'deny' : 'permit'}">${action === 'deny' ? 'DENY' : 'PERMIT'}</span> ${esc(text)}</td><td>${esc(meaning)}</td><td>${esc(note)}</td></tr>`).join('');

  function searchable(input, table, count) {
    const run = () => {
      const q = input.value.trim().toLowerCase();
      let n = 0;
      const all = table.tBodies[0].rows;
      for (const r of all) { const hit = !q || r.textContent.toLowerCase().includes(q); r.hidden = !hit; if (hit) n++; }
      count.textContent = `${n} of ${all.length} rows`;
    };
    input.addEventListener('input', run);
    run();
  }
  searchable($('#addr-q'), $('#atable'), $('#addr-count'));
  searchable($('#rule-q'), $('#rtable'), $('#rule-count'));

  // ---------- Stats and start ----------
  const rep = Z.replay();
  $('[data-stat="subnets"]').textContent = String(Z.ZONES.filter((z) => z.id !== 'infra').length);
  $('[data-stat="acl"]').textContent = String(Z.DEVICE_ACL.length);
  $('[data-stat="repro"]').textContent = `${rep.matched} of ${rep.total}`;

  // Links into a folded Details block open it first, so the target is visible.
  document.addEventListener('click', (e) => { const a = e.target.closest('a[href^="#"]'); const t = a && document.getElementById(a.hash.slice(1)); const d = t && t.closest('details'); if (d) d.open = true; });

  renderMap();
  narrow.addEventListener('change', renderMap);
  loadV();
  syncDst();
  simulate(formOpts(), false);
})();
