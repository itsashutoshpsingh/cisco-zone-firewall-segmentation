# Network Segmentation with a Cisco Zone-Based Firewall

A 7 subnet office network held apart by a 12 line core ACL and a two zone firewall; the policy engine replays the report's 5 verification tests as 17 checks and reproduces 16, and the one miss is a conflict inside the report itself.

**Live page:** https://itsashutoshpsingh.github.io/portfolio/live/cisco-zone-firewall-segmentation/

![Animated walkthrough of the live page](media/demo.webp)

## How it works

```mermaid
flowchart LR
  H["Department hosts<br/>7 subnets, one AP each"] --> DR["Department routers"]
  DR --> SW["DIST-SW (3560)"]
  SW --> FW{"R-CORE-FW<br/>ACL DEPT_CONTROL + ZBF"}
  FW -->|permit| SRV["Server room<br/>DHCP, web, email"]
  FW -->|permit| CONF["Conference /29<br/>reachable by all"]
  FW -->|deny| X["Dropped, rule shown"]
  FW -->|"ZBF inside to outside"| ISP["ISP 8.10.1.0/24"]
```

## Screenshots

<p><img src="media/desktop.png" alt="Desktop view" width="70%"> <img src="media/phone.png" alt="Phone view" width="24%"></p>


This is an interactive explorer for a network I designed and documented. The network was built in Cisco Packet Tracer for a fictional company, DesX Zolutions. The page has:

- a topology map of the design, where hovering or focusing a zone shows its subnet, gateway, DHCP pool and role;
- a policy simulator: pick a source, a destination and a service, and the engine runs the real ACL and zone-based firewall rules, draws the packet path and names the rule line that decided;
- a verification replay of the report's own tests;
- searchable addressing and rules tables;
- a 2026 review of what should change, with sources.

No build step, no libraries, no CDNs. The page is plain HTML, CSS and JavaScript, about 170 KB including fonts.

![Simulator at 1440 px](docs/img/explorer-1440.png)

## The original design

- **Segmentation by subnet, no VLANs** (the brief ruled VLANs out). 192.168.10.0/24 is split into fixed blocks.
- **Core:** R-CORE-FW (an ISR) enforces policy. A 3560 distribution switch, DIST-SW, joins every zone router to it on 192.168.10.240/28.
- **Zones:** each department has a Cisco 2911 router, a 2960 access switch, two wired PCs and a WRT300N access point with a test laptop.
- **Server room:** SRV-DHCP, SRV-WEB (192.168.10.211) and SRV-MAIL (192.168.10.212) behind R-SRV. DNS is 192.168.10.210.
- **Conference room:** its own /29, reachable from every department.
- **Internet:** R-ISP on 8.10.1.0/24 (R-CORE-FW 8.10.1.10, R-ISP 8.10.1.2).
- **Routing:** OSPF area 0 inside, a static default to the ISP.

| Zone | Subnet | Gateway | DHCP pool (start, max users) |
|---|---|---|---|
| Design | 192.168.10.0/26 | .1 | 192.168.10.10, 54 |
| Project Mgmt | 192.168.10.64/26 | .65 | 192.168.10.74, 40 |
| HR | 192.168.10.128/27 | .129 | 192.168.10.130, 25 |
| Finance | 192.168.10.160/27 | .161 | 192.168.10.162, 30 |
| IT | 192.168.10.192/28 | .193 | 192.168.10.194, 10 |
| Servers | 192.168.10.208/28 | .209 | 192.168.10.211, 10 |
| Conference | 192.168.10.224/29 | .225 | 192.168.10.226, 6 |
| Infra / core links | 192.168.10.240/28 | .241 (R-CORE-FW) | none |

**Policy on R-CORE-FW.** An extended ACL, DEPT_CONTROL, is applied inbound on g0/0/1. As printed by `show access-lists` on the device:

```
10 permit ip any 8.10.1.0 0.0.0.255
20 permit ip 192.168.10.0 0.0.0.63 192.168.10.64 0.0.0.63      Design -> PM
30 permit ip 192.168.10.64 0.0.0.63 192.168.10.0 0.0.0.63      PM -> Design
40 permit ip 192.168.10.128 0.0.0.31 192.168.10.128 0.0.0.31   HR -> HR
50 permit ip 192.168.10.128 0.0.0.31 192.168.10.208 0.0.0.15   HR -> Servers
60 permit ip 192.168.10.160 0.0.0.31 192.168.10.160 0.0.0.31   Finance -> Finance
70 permit ip 192.168.10.160 0.0.0.31 192.168.10.64 0.0.0.63    Finance -> PM
80 permit ip 192.168.10.160 0.0.0.31 192.168.10.208 0.0.0.15   Finance -> Servers
90 permit ip 192.168.10.192 0.0.0.15 any                       IT -> anywhere
100 permit ip any 192.168.10.208 0.0.0.15                      anyone -> Servers
110 permit ip any 192.168.10.224 0.0.0.7                       anyone -> Conference
120 deny ip any any (4091 matches)
```

A zone-based firewall separates INSIDE (all internal subnets) from OUTSIDE (the ISP). PM-IN-OUT inspects dns, http, https, icmp, smtp and pop3. PM-OUT-IN drops unsolicited inbound traffic.

## Results

The report's verification table (section 3.5) marks all 5 tests as passed. The simulator turns each test into one check per source and destination pair, 17 checks in all, and replays them. Numbers come from `results/verification.json`, written by `scripts/summary.js`.

| Report test | Report says | Checks | First packet, device ACL | Stateless round trip | Planning listing |
|---|---|---|---|---|---|
| 1. Finance → Design/HR/PM | Blocked | 3 | 2 of 3 (Finance → PM allowed by line 70) | 3 of 3 | 2 of 3 |
| 2. IT → Finance/HR/Design | Allowed | 3 | 3 of 3 | 0 of 3 | 3 of 3 |
| 3. Any department → Servers | Allowed | 5 | 5 of 5 | 0 of 5 | 5 of 5 |
| 4. Any department → Conference | Allowed | 5 | 5 of 5 | 0 of 5 | 1 of 5 |
| 5. Unsolicited external → internal | Blocked | 1 | 1 of 1 | 1 of 1 | 1 of 1 |
| **Total** | | **17** | **16 of 17** | **4 of 17** | **12 of 17** |

What this means:

- **First packet, device ACL (16 of 17)** is the best fit. The one miss is Finance → PM: line 70 permits it, but the report's policy table and test table both say it is blocked. The report contradicts itself; no reading of the rules makes both true.
- **Stateless round trip (4 of 17).** All department traffic enters the core on g0/0/1, and an ACL keeps no state, so replies would meet the same list. Line 120 would then drop most answers. The reported results do not fit this model.
- **Planning listing (12 of 17).** The plan permits Conference → any; the device permits any → Conference. Only the device version lets departments reach Conference.

The engine also audits the printed addressing plan and finds 6 items: 8 addresses (192.168.10.232/29) left unallocated, three pools (DESIGN, FIN, CONF) whose start plus max users ends on the broadcast address, the SRV pool starting on SRV-WEB's address, and the CONF pool's DNS printed as 192.168.10.21.

## 2026 update

What should change by today's standards. Each point says what happened and what it changes here. Sources were checked on 1 December 2026.

1. **State actors live inside routers, often with real logins.** A joint advisory (CISA AA25-239A, August 2025, updated 3 September 2025) describes PRC state actors in backbone, provider edge and customer edge routers. They exploited known CVEs (Ivanti CVE-2024-21887, PAN-OS CVE-2024-3400, Cisco IOS XE CVE-2023-20198), then added their own addresses to ACLs, opened SSH on non-standard ports, built GRE and IPsec tunnels and abused SNMP. Cisco Talos (February 2025) found that almost all the Salt Typhoon cases it investigated began with legitimate stolen credentials.
   *Changes here:* replace the single shared admin account (a one-character secret, and one pattern for every other credential) with per-person TACACS+ accounts, command accounting, SSH keys, a VTY access-class and `transport output none`. Keep an approved copy of DEPT_CONTROL and diff the running config against it. End ACLs with `deny ip any any log`.
   Sources: https://www.cisa.gov/news-events/cybersecurity-advisories/aa25-239a · https://blog.talosintelligence.com/salt-typhoon-analysis/
2. **An old switch feature is still a way in.** Cisco Talos (20 August 2025) reported Static Tundra, a Russian state-backed group, exploiting CVE-2018-0171 in Cisco IOS Smart Install on unpatched and end-of-life devices to steal configurations. The FBI warned the same month (I-082025-PSA).
   *Changes here:* the 2960 and 3560 switches run Cisco IOS. Disable Smart Install (`no vstack`), use SNMPv3 only, stay on supported images and track end-of-life dates.
   Sources: https://blog.talosintelligence.com/static-tundra/ · https://www.fbi.gov/investigate/cyber/alerts/2025/russian-government-cyber-actors-targeting-networking-devices-critical-infrastructure
3. **Firewall and VPN appliances keep falling to zero-days.** CISA ED 24-01 (19 January 2024) on Ivanti Connect Secure CVE-2023-46805 and CVE-2024-21887, with a later order to disconnect every federal instance by 2 February 2024. Palo Alto Networks CVE-2024-3400 (April 2024), an OS command injection in PAN-OS GlobalProtect exploited before a fix. CISA ED 25-03 (25 September 2025) on Cisco ASA and Firepower CVE-2025-20333 and CVE-2025-20362, a campaign that modified ROM to survive reboots and upgrades; an April 2026 update required a hard power reset.
   *Changes here:* R-CORE-FW is both the internet edge and the only internal policy point, and the report's future ideas (remote-access VPN on the core, an NGFW upgrade) would add an internet-facing service to it. Split the edge firewall from internal segmentation, keep management and VPN web interfaces off OUTSIDE, patch edge devices first, and keep configs off the box for rebuilds.
   Sources: https://www.cisa.gov/news-events/directives/ed-24-01-mitigate-ivanti-connect-secure-and-ivanti-policy-secure-vulnerabilities · https://security.paloaltonetworks.com/CVE-2024-3400 · https://unit42.paloaltonetworks.com/cve-2024-3400/ · https://www.cisa.gov/news-events/directives/ed-25-03-identify-and-mitigate-potential-compromise-cisco-devices
4. **Logs must already be off the device.** The NCSC and partners in Australia, Canada, New Zealand and the US published edge device guidance on 4 February 2025, setting minimum standards for forensic visibility. AA25-239A asks for informational-level logs sent over an encrypted channel to a central server, AAA command accounting, NetFlow or IPFIX, the same controls for IPv6 as IPv4, and configurations that are stored, tracked and audited.
   *Changes here:* the report describes no logging, NTP or config backup. Add them, export flows from the core, and give the backup system a narrow account (the advisory notes actors reused config-archive credentials). Mirror the policy for IPv6 if it is ever enabled.
   Sources: https://www.ncsc.gov.uk/news/cyber-agencies-unveil-new-guidelines-to-secure-edge-devices-from-increasing-threat · https://www.ncsc.gov.uk/guidance/guidance-on-digital-forensics-protective-monitoring
5. **Zero trust: stop trusting a subnet.** NIST SP 800-207 (August 2020) moves defences from network perimeters to users, assets and resources, with no trust granted by network location.
   *Changes here:* DEPT_CONTROL uses `permit ip` for whole subnets and the firewall has one INSIDE zone. Move to one stateful ZBF zone per department with service-specific rules. That needs each department router on its own core interface, which also removes the shared OSPF segment problem below. The report already proposes identity-based policy; 802.1X is the practical start.
   Source: https://csrc.nist.gov/pubs/sp/800/207/final
6. **Wireless.** The Wi-Fi Alliance's WPA3-Enterprise 192-bit mode uses GCMP-256, allows only EAP-TLS and needs client certificates.
   *Changes here:* each WRT300N runs WPA2-Personal with one shared passphrase, all on one pattern. Move to enterprise access points with WPA3-Enterprise and 802.1X, and give Conference visitors a separate guest SSID.
   Sources: https://www.wi-fi.org/system/files/WPA3%20and%20Wi-Fi%20Enhanced%20Open%20Deployment%20Guide%20v1.1.pdf · https://www.wi-fi.org/system/files/WPA3%20Specification%20v3.5.pdf

The page shows original and hardened configuration side by side for the management plane, segmentation, switches and logging, and wireless. The hardened blocks are illustrative IOS syntax and were not tested in Packet Tracer.

## What went wrong, and limits

- **It is a Packet Tracer lab** (version 9.0.0), not hardware. The report itself notes ICMP oddities under its zone-based firewall.
- **No VLANs, by brief.** Every zone router meets the core on one shared segment. With OSPF on it, zone routers would normally learn each other as direct next hops, so traffic between departments could skip R-CORE-FW and its ACL. The report says all inter-department traffic crosses the core, but its `show ip route` on R-CORE-FW shows only connected routes and its `show ip ospf neighbor` there lists only the ISP router. The simulator follows the stated design.
- **Two versions of the ACL.** The planning listing and the device output differ (line 10, and the direction of the Conference rule). The simulator uses the device output by default.
- **Finance → PM** is permitted by line 70 but reported as blocked.
- **Return traffic.** A stateless ACL should drop most replies; the reported results only fit a first-packet model.
- **Other inconsistencies in the report:** the ISP link is given as both 8.10.1.0/24 and an 8.10.1.8/30; two static defaults are described but one appears in the routing table; an OSPF adjacency with R-ISP appears although the edge is meant to be static only; DNS 192.168.10.210 is said to run on SRV-WEB, whose address is given as 192.168.10.211; SRV-DHCP's own address is not given.
- **What the simulator does not model:** OSPF, ARP, NAT translations, DHCP relay, wireless association, whether a server listens on a port, ACL counters and Packet Tracer quirks. Sources are evaluated per subnet; every rule is aligned to subnet boundaries, so any host in a subnet gets the same answer.
- **Credentials.** The report prints lab passwords and passphrases. This repository does not repeat them.
- **Source checking.** Most 2026 claims were checked with a web scraping tool against the primary pages. Its credits ran out part way, so the NIST, Wi-Fi Alliance, Talos Salt Typhoon and ED 25-03 date details were checked through web search results instead of a full page read.

## Run it locally

Requires Node.js 22 or later for the tests. The page needs only a browser.

```sh
npm test                      # node --test: engine, verification replay, summary sync
node scripts/summary.js       # rebuilds results/summary.json and results/verification.json
python3 -m http.server 8000 --directory docs   # then open http://localhost:8000
```

Optional browser check (needs Playwright with Chromium): `node scripts/check-page.js`. It loads the page at 1440, 390, 320 and 1920 px, checks for console errors and horizontal scroll, runs simulator cases and the replay, and writes screenshots to `docs/img/`.

The engine is `docs/assets/policy.js`. It works in the browser as `window.Zonewall` and in Node with `require`.

## Licence

MIT, © Ashutosh Pal Singh. The Carlito font is under the SIL Open Font Licence (`docs/assets/fonts/LICENSE-carlito.txt`).
