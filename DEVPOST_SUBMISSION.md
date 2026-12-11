# Codegeist 2026 Devpost Submission Draft — ClinGate

## Tagline (max ~100 chars)
IEC 62304 medical device release compliance gate unifying Jira, Confluence, Teamwork Graph, Rovo & MCP.

## Track & Bonus Categories
- **Main Track**: Apps for Specialized Industries (Medical Device Software / MedTech)
- **Eligible Technical Bonuses**:
  - Best Agents (`rovo:agent` + `rovo:skill` with `SKILL.md` + 5 deterministic `action`s)
  - Best App with Atlassian MCP (`rovo:mcp` + open-source `mcp-skill/SKILL.md`)
  - Best Apps with Teamwork Graph (`api.asUser().requestTeamworkGraph` curated queries + granular `read:graph:*` scopes)
- **Public GitHub Repo**: https://github.com/wjy-yimih/ClinGate
- **Official Atlassian Installation Link (Jira + Confluence)**: https://developer.atlassian.com/console/install/b5f08bae-171c-420e-b744-4ed9d099f9f3?signature=AYABeLsTfUXqikblJpxi7T3dhowAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBdkkhkysg39c3wdi48pFqeAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDCCNwvHlkDMI6iPGmgIBEIA7u%2BCsLcJR6MbjgA1EsbKR%2BF9SKlO3klnMfLte5KBFpzATuaShxgl3O01uL3FbScp5xso2sZ6MfWC56d0AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGSwTLnKQfsk9PP2sQ9QRgeAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM6cW9VM9%2Buma5L4cIAgEQgDsVJbbwedJlfOMGMtaWPFPICjdSEeiqqVAfUY77uE4enbEnB3p8Lo%2FgkGRDQTo75IrGX9fv3apVWb3L9gAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbpfBG%2BoK%2BWBWw6mW3XNUrMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxzjXovatl14JHynIQCARCAO%2BAlRIi4YPqO2JH7%2BdNfk8nyJWh7FXrPCOMhPxqN4OSuGKlvHvSv0n0j97dIAv0zlSKC0oupcH3eBc5EAgAAAAAMAAAQAAAAAAAAAAAAAAAAAH0oPdByGR6tlW7wi59vHtj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJlL%2B8SjOWFEARRSj1JgiwI%2BoS2L1twN8gJyExsUDPH4hPDFwCAA%2BRufzf8GPpuaOe1gPP5YxVezqZiYXn1XIf%2F8WI%3D&product=jira&product=confluence

---

## Inspiration
In medical device software (SaMD and embedded clinical firmware governed by **IEC 62304**, **ISO 14971**, and **FDA 21 CFR 820.30**), shipping without complete design-control traceability isn't just a process glitch — it can delay FDA 510(k)/PMA clearance by months or create real patient safety hazards.

Yet in modern MedTech engineering teams, critical design context is fractured:
- Software requirements and CAPA defects live in **Jira**;
- ISO 14971 Hazard Analyses, Verification Protocols, and Release SOPs live in **Confluence**;
- Document ownership and reviewer accountability live in **Atlassian Teamwork Graph**;
- Firmware and application code is increasingly written with **AI coding assistants** inside IDEs that have zero visibility into IEC 62304 safety classifications.

When a developer raises a Class-C firmware bolus limit in Jira, the linked Confluence Hazard Analysis silently drifts out of date. Nobody notices until audit week. We built **ClinGate** to turn fragmented organizational context into an automated, deterministic release gate: **Build with clinical context. Ship with audit-grade confidence.**

## What it does
ClinGate is a **100% native Atlassian Forge** release confidence engine (operating strictly on engineering design controls — **zero patient PHI**) spanning Jira, Confluence, Teamwork Graph, Rovo, and Atlassian MCP:

1. **Clinical Release Confidence Cockpit (`jira:projectPage`)**:
   - Computes an explainable, deterministic **0–100 Ship Confidence Score** across 5 IEC 62304 / ISO 14971 regulatory pillars (Hazard Coverage 30 pts, Hazard Doc Freshness / Drift 25 pts, Verification Closure 25 pts, Safety CAPA Clearance 10 pts, Teamwork Graph Accountability 10 pts).
   - Renders a bespoke **Interactive 4-Column SVG Traceability Topology** (`ISO 14971 Hazards & SOPs → IEC 62304 Requirements → Verification & CAPA → SHA-256 Release Gate`) with live Node Inspector and 1-click remediation.
   - Includes a **One-Click `CardioPulse v2.4` Demo Seeder** so any team or judge can test the full blocked-to-certified lifecycle in under 60 seconds.
2. **In-Ticket Guardrails (`jira:issuePanel`) & Reverse Confluence Radar (`confluence:contentBylineItem`)**:
   - Engineers viewing a Jira requirement immediately see its IEC 62304 Safety Class (`Class-C / B / A`), mandatory clauses, linked hazard controls, and active drift warnings.
   - QA reviewers viewing a Confluence Hazard Analysis immediately see which Jira changes invalidated the page and can approve an ISO 14971 re-baseline in one click.
3. **ClinGate Trace Assistant (`rovo:agent` + `rovo:skill`)**:
   - Guided by our IEC 62304 `SKILL.md`, the Rovo Agent runs deterministic audits, appends audit-stamped ISO 14971 Design Change Impact Review tables directly to drifted Confluence pages, logs objective HIL test evidence to Jira + Forge KVS, and mints release certificates.
4. **Pre-Code Clinical Guardrails via Atlassian MCP (`rovo:mcp` + `mcp-skill/SKILL.md`)**:
   - Exposes all 5 compliance actions through `rovo:mcp` (`clingate-mcp`) so AI coding agents (Cursor, Claude Code, Antigravity, Rovo Dev) check Class-C hazard constraints *before* modifying medical firmware.
5. **Cryptographic SHA-256 Audit Vault (`@forge/kvs`)**:
   - Once cleared (score ≥ 85 and zero Class-C blockers), ClinGate computes a deterministic **SHA-256 fingerprint** over the canonical compliance snapshot, archives it immutably in Forge KVS, and publishes a formatted **Design History File (DHF) Traceability Report** to Confluence.

## How we built it
- **Platform**: 100% Native Atlassian Forge (`nodejs24.x`, ARM64) — zero external servers, zero third-party CDN egress (fonts self-hosted via `@fontsource`).
- **Backend**: Modular Forge resolvers and shared Rovo/MCP action orchestrator integrating Jira Cloud REST API v3 (`/rest/api/3/search/jql`, issue links, remote links, transitions, comments), Confluence Cloud REST API v2 (`/wiki/api/v2/pages`), Atlassian Teamwork Graph (`api.asUser().requestTeamworkGraph`), `@forge/kvs`, and Node `crypto` SHA-256 signing.
- **Frontend**: Custom UI built with React 18, Vite 6, Lucide icons, and custom Swiss biomedical instrumentation SVG components (precision 270° radial gauge + interactive Bezier traceability topology).
- **Verification**: Deterministic compliance engine separated cleanly from product SDKs and covered by pure Node unit tests (`node --test`).

## Challenges we ran into
- **Teamwork Graph Curated Schema & Granular Scopes**: Modern Teamwork Graph requires `[company]_[operation]` GraphQL operation naming, restricts ad-hoc queries, and silently omits results if intermediate object scopes are missing. We designed resilient atomic parallel curated queries (`ClinGate_Heartbeat` via `echo`, `ClinGate_UserWorkItems` via `atlassianUserAssignedJiraWorkItems`, `ClinGate_PageOwners` via `confluencePageOwners`, `ClinGate_PageContributors` via `confluencePageContributors`, and `ClinGate_LinkedExternalPRs` via `jiraWorkItemLinkedExternalPullRequests`) with explicit `read:graph:*` scopes and real-time latency telemetry (`10/10` queries live).
- **Zero-Egress Strict CSP with High-Craft Typography**: Forge Custom UI blocks external font CDNs by default. Bundling `@fontsource/instrument-sans` and `@fontsource/ibm-plex-mono` directly into Vite's static output gave us laboratory-grade typography with zero external network calls.
- **Preventing LLM Hallucination in Regulated Workflows**: Regulatory compliance cannot rely on free-form AI scoring. Splitting responsibilities — deterministic TypeScript/JS math for scoring & SHA-256 certification, Rovo Agent + Skill for orchestration & remediation workflows — delivered audit-grade reliability.

---

## 4:30 YouTube Demo Video Script (Shot-by-Shot)

| Time | Visual / Screen Action | Voiceover (Concise & High-Impact) |
| --- | --- | --- |
| **0:00–0:30** | Title card + quick montage of Jira Class-C ticket vs stale Confluence Hazard doc | *"In medical device software, shipping without complete IEC 62304 traceability can stall FDA clearance for months—or risk patient safety. When a Class-C firmware limit changes in Jira, the linked ISO 14971 Hazard Analysis in Confluence silently drifts out of date. Meet **ClinGate**: a 100% native Atlassian Forge compliance gate built to turn fragmented context into audit-grade release confidence."* |
| **0:30–1:15** | Open **ClinGate Release Gate** in Jira → click **`Seed CardioPulse v2.4 Demo`** → show radial gauge dropping to RED **BLOCKED** + click through **Interactive 4-Column SVG Traceability Topology** | *"With one click, ClinGate loads a live zero-PHI medical device release—CardioPulse v2.4. Instantly, our deterministic 5-pillar engine flags 3 critical Class-C blockers: REQ-102 drifted from its Confluence Hazard Analysis, verification VER-203 is still open, and safety CAPA-09 is unmitigated. Notice the interactive SVG topology highlighting the exact red and amber failure paths across Confluence and Jira."* |
| **1:15–2:00** | Click `REQ-102` → open **Jira Issue Panel (`ClinGate IEC 62304 Guardrail`)** → click linked Confluence doc → open **Confluence Content Byline (`ClinGate Traceability Radar`)** | *"Context follows teams wherever they work. Inside Jira, engineers see Class-C regulatory clauses and drift alerts directly in the issue panel. Inside Confluence, QA reviewers see live reverse Jira traces and Teamwork Graph document owners directly from the page byline."* |
| **2:00–3:05** | Open **Rovo Chat** → invoke **ClinGate Trace Assistant** (`rovo:agent` + `rovo:skill`) to audit & remediate Hazard Drift → jump to Confluence to show the newly appended ISO 14971 review table → log verification evidence on `VER-203` & close `CAPA-09` | *"Instead of manual spreadsheet chasing, teams delegate directly to ClinGate Trace Assistant—a Rovo Agent guided by our IEC 62304 Skill. Watch it audit the project, append a structured ISO 14971 Design Change Impact Review straight into Confluence, log HIL bench verification evidence onto VER-203, and clear CAPA-09."* |
| **3:05–3:45** | Open **Teamwork Graph & Atlassian MCP** tab → show live `requestTeamworkGraph()` query telemetry + `clingate-mcp` tools & `mcp-skill/SKILL.md` snippet (plus quick IDE MCP query) | *"Under the hood, ClinGate runs live curated Teamwork Graph queries for document ownership and provenance, and exposes all five compliance actions over Atlassian MCP—so AI coding agents in Cursor or Antigravity check Class-C hazard constraints before writing a single line of firmware."* |
| **3:45–4:15** | Return to Cockpit → Gauge animates to **100/100 CLEARED TO SHIP** → click **`Sign & Certify Release`** → show **SHA-256 Audit Vault** & published Confluence DHF report | *"All blockers cleared—the gate turns green at 100 out of 100. One click computes a deterministic SHA-256 audit fingerprint, seals it in Forge KVS, and publishes a complete Design History File directly to Confluence."* |
| **4:15–4:30** | Clean architecture summary card (100% Forge · Teamwork Graph · Rovo Agent/Skill · Atlassian MCP · Zero PHI) | *"ClinGate—100% native Atlassian Forge, zero PHI, zero external servers. Build with clinical context. Ship with audit-grade confidence."* |
