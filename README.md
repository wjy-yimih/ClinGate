# ClinGate — IEC 62304 & ISO 14971 Medical Device Software Traceability & Human Release Readiness Engine

> **Jira says `Done`. The infusion firmware changed (`10.0 → 12.5 mL/hr`). The safety evidence is obsolete. ClinGate catches it before release.**

A passing test for yesterday’s build can hide a failure in today’s release candidate. ClinGate connects Jira requirements, Confluence hazard reviews and build-specific tests so QA can see exactly which evidence needs renewal. Human reviewers retain release authority.

**Engineering workflow benchmark.** The target is to eliminate hours of manual Design History File (DHF) spreadsheet reconciliation per release. Compare the time to assemble the same IEC 62304 / FDA QMSR evidence by hand with a ClinGate export. Customer savings have yet to be measured.

**Atlassian Marketplace plan.** Start with medical device teams already using Jira and Confluence. Pilot the workflow with QA leads, measure reconciliation time per release, then submit the Forge app for Marketplace review.

![ClinGate Cover Banner](docs/clingate-cover.jpg)

> **Codegeist 2026 · Apps for Specialized Industries (Medical Device Software / MedTech) · Bonus: Best App with Atlassian MCP**  


[![Demo Video (3:40)](https://img.shields.io/badge/YouTube-3%3A40%20Live%20Demo-FF0000?logo=youtube&logoColor=white)](https://youtu.be/82Cn2sj3ShM)
[![Devpost Submission](https://img.shields.io/badge/Devpost-Codegeist%202026%20Entry-003E54?logo=devpost&logoColor=white)](https://devpost.com/software/clingate)
[![Atlassian MCP Skill](https://img.shields.io/badge/Atlassian%20MCP-Open--Source%20SKILL.md-0052CC)](mcp-skill/SKILL.md)
[![Runs on Atlassian](https://img.shields.io/badge/Forge-100%25%20Native%20Node%2024%20ARM64-00B8D9)](manifest.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-059669.svg)](LICENSE)
[![CI](https://github.com/wjy-yimih/ClinGate/actions/workflows/ci.yml/badge.svg)](https://github.com/wjy-yimih/ClinGate/actions/workflows/ci.yml)

ClinGate runs on native Atlassian Forge (Runs on Atlassian eligible) with no external app servers or CDN dependencies. It supports IEC 62304 and ISO 14971 engineering reviews for SaMD and embedded firmware.

---

## Judge Quickstart

### Part A — 90-Second Core Evaluation (Must-See)

1. **Install Jira + Confluence together.** Open the [Official Production Installation Link](https://developer.atlassian.com/console/install/b5f08bae-171c-420e-b744-4ed9d099f9f3?signature=AYABeLsTfUXqikblJpxi7T3dhowAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBdkkhkysg39c3wdi48pFqeAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDCCNwvHlkDMI6iPGmgIBEIA7u%2BCsLcJR6MbjgA1EsbKR%2BF9SKlO3klnMfLte5KBFpzATuaShxgl3O01uL3FbScp5xso2sZ6MfWC56d0AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGSwTLnKQfsk9PP2sQ9QRgeAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM6cW9VM9%2Buma5L4cIAgEQgDsVJbbwedJlfOMGMtaWPFPICjdSEeiqqVAfUY77uE4enbEnB3p8Lo%2FgkGRDQTo75IrGX9fv3apVWb3L9gAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbpfBG%2BoK%2BWBWw6mW3XNUrMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxzjXovatl14JHynIQCARCAO%2BAlRIi4YPqO2JH7%2BdNfk8nyJWh7FXrPCOMhPxqN4OSuGKlvHvSv0n0j97dIAv0zlSKC0oupcH3eBc5EAgAAAAAMAAAQAAAAAAAAAAAAAAAAAH0oPdByGR6tlW7wi59vHtj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJlL%2B8SjOWFEARRSj1JgiwI%2BoS2L1twN8gJyExsUDPH4hPDFwCAA%2BRufzf8GPpuaOe1gPP5YxVezqZiYXn1XIf%2F8WI%3D&product=jira&product=confluence). In the Atlassian install dialog, **check the Confluence checkbox** alongside Jira, then click **Install** to connect both in one click. Use a Cloud site with a writable, non-PHI engineering space.
2. **Open the Cockpit.** In a Jira project, select **ClinGate Release Gate** → **Seed CardioPulse v2.4 Demo**. The demo creates seven Jira issues and three synthetic Confluence pages. Expand the collapsible **90-Second Guided Evaluation Strip** in the Cockpit header and follow its three steps.

| Step | What to do |
| --- | --- |
| 1. Trace | Click **Focus Blocking Chain**. Follow the changed `REQ-102` limit to the stale `HAZ-02` review, stale `VER-203` RC1 test (missing RC2 evidence) and open `CAPA-09`. |
| 2. Resolve | In the Action Queue, record an `ACCEPTABLE` hazard review, log `PASSED` demo evidence for `CardioPulse-v2.4.0-RC2`, then record containment and close the CAPA. Move it to Done manually in Jira if required. Look for **CLEARED FOR HUMAN SIGN-OFF**. |
| 3. Verify and export | Click **Archive Release Snapshot** (Schema v3.1) → **SHA-256 Audit Vault** → **Recompute & Verify SHA-256**. Download the RTM CSV and open the DHF report. Choose **Print → Save as PDF**. |

**New site?** While Teamwork Graph indexes freshly seeded Confluence page owners, `Graph Owners 0/6` gives **68/100 BLOCKED → 94/100 CLEARED FOR HUMAN SIGN-OFF**. Once indexed, the same before-and-after scores rise automatically to **74/100 → 100/100**. Both resolved scores pass the `>= 85` threshold. ClinGate applies zero artificial score floor. You can finish the evaluation without waiting for indexing.

### Part B — Optional Deep-Dive (Confluence Radar, Rovo Chat & Atlassian MCP Bonus)

- **Confluence Reverse Radar** — Open the seeded **ISO 14971 Hazard Analysis** page and select **ClinGate Traceability Radar** in the byline to see linked Jira issues.
- **Rovo Chat** — Select **ClinGate Trace Assistant**, provide your Jira `projectKey` and ask which evidence supports release readiness.
- **Atlassian MCP bonus** — In **Atlassian Admin → Apps → Connected Apps → ClinGate**, enable **Expose tools to MCP-compatible apps**. Follow [mcp-skill/SKILL.md](mcp-skill/SKILL.md) to connect to `https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3`. Run `inspect-issue-guardrails` with the generated Jira key from **Teamwork Graph & Atlassian MCP**. Demo labels such as `REQ-102` may differ from actual keys.
- **Jira issue panel** — Open the corresponding requirement and expand **ClinGate IEC 62304 Guardrail**.

## Audit-Ready DHF & RTM Export Pack

Choose a one-click export for the requirements traceability matrix (RTM) or release review.

- **Excel-safe RTM CSV** uses a UTF-8 BOM and neutralizes spreadsheet formula injection.
- **Markdown RTM** keeps the traceability table readable in engineering reviews.
- **Design History File (DHF) Release Readiness Report** embeds the SHA-256 fingerprint, five-pillar score breakdown, RTM, CAPAs and a formal **Human QA Release Sign-Off** signature block. Standalone HTML uses `@media print` for print-to-PDF with zero external CDNs. The fingerprint checks integrity. QA signs separately.

Submission on [Devpost](https://devpost.com/software/clingate) · Forge App ID `b5f08bae-171c-420e-b744-4ed9d099f9f3`

---

## Live Verified Product Tour

| Clinical Release Cockpit (`74/100 BLOCKED`) & 4-Column SVG Topology | In-Ticket Jira Guardrail (`jira:issuePanel`) |
| :---: | :---: |
| ![Cockpit Blocked Topology](docs/screenshots/01_cockpit_blocked_topology.png) | ![Jira Issue Guardrail Panel](docs/screenshots/02_jira_issue_panel.png) |
| **Confluence Reverse Traceability Radar (`confluence:contentBylineItem`)** | **Live External Atlassian MCP (`rovo:mcp` OAuth 2.1 + `tools/list`)** |
| ![Confluence Reverse Radar](docs/screenshots/03_confluence_radar.png) | ![Live Atlassian Forge MCP](docs/screenshots/04_live_atlassian_mcp.png) |
| **Rovo Chat (`ClinGate Trace Assistant` + `rovo:skill`)** | **`100/100 CLEARED` + Independent Schema v3.1 SHA-256 Verification** |
| ![Rovo Trace Assistant](docs/screenshots/04b_rovo_trace_assistant.png) | ![Cleared and SHA-256 Verified](docs/screenshots/05_cleared_sha256_verified.png) |

---

## Why ClinGate?
Medical device software releases stall QA/RA sign-off and notified-body audits for one recurring reason: **context drift across tools**.
- An engineer raises a Class-C firmware bolus limit in Jira (`10.0 mL/hr → 12.5 mL/hr`), silently invalidating the linked **ISO 14971 Hazard Analysis** in Confluence.
- A verification run passes on `RC1` and **fails on `RC2`**, or a safety CAPA is **reopened**, yet bare Jira `Done` statuses mask the regression.
- AI coding tools inside IDEs generate firmware patches without knowing a ticket's **IEC 62304 safety class**, which Confluence hazard version was invalidated, or whether the current build failed HIL verification.

ClinGate turns fractured Atlassian context into a strict, human-in-the-loop release readiness gate:
1. **Pre-Code Guardrails via Atlassian MCP (`rovo:mcp` + [mcp-skill/SKILL.md](mcp-skill/SKILL.md))**: External AI coding clients (Cursor, Claude Code, Antigravity, Rovo Dev) connect via `https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3` (OAuth 2.1 + Streamable HTTP) to query all 5 ClinGate tools and inspect deterministic IEC 62304 safety class (`Class-C / B / A / Unclassified`), linked Confluence `pageId` + version, drift state, and release-bound verification outcomes *before* modifying firmware.
2. **Cross-product traceability.** Filter the keyboard-accessible four-column SVG with **Focus Blocking Chain**. Teamwork Graph queries show work items, page owners, contributors and linked pull requests. Status badges distinguish empty results from denied access and errors.
3. **Fail-Closed Deterministic Gate Engine**:
   - **Release-, build-, and requirement-revision-bound verification**: Every verification record written via ClinGate captures `releaseVersion`, `buildRef`, traceable `evidenceRef` (≥ 4 chars), and every linked requirement's normalized summary+description content revision hash (1-to-1 and 1-to-many). Editing a requirement invalidates both Hazard Drift (zero 5-minute bypass) and prior verification immediately — even if the Hazard doc alone is re-reviewed without re-testing — and supplying optional `targetBuildRef` locks immutable builds under the same release label.
   - **Exact key & control-code matching**: Full-token Jira key and `HAZ-XX` extraction prevents substring false-positives (`QA-20` referencing `QA-10` can never falsely verify `QA-1` or `QA-101`).
   - **Zero-window CAPA state machine**: Explicitly separates mitigation-recorded vs closed-in-Jira; any open or reopened CAPA conflicting with prior closure records immediately blocks release with zero time-window grace period.
   - **Fail-closed Jira, Confluence & KVS pagination + non-PHI space boundary**: Short-page-safe Jira (`nextPageToken`), Confluence (`_links.next`), and Forge KVS (`BEGINS_WITH`) scans fail closed (`INCOMPLETE_SCAN`) on limit/budget exhaustion (> 2,000 KVS events), duplicate cursors, empty-page stalls, or read errors. Confluence reads stay strictly within configured non-PHI engineering space(s) or `LINKED_PAGES_ONLY`, and space-scope updates enforce Jira project authorization via `asUser()`.
   - **Concurrency-safe independent KVS storage**: Per-event independent Forge KVS keys (`clingate:ver:*`, `clingate:haz:*`, `clingate:capa:*`, `clingate:cert:*`) with native `BEGINS_WITH` prefix queries prevent concurrent write loss and duplicate retries.
4. **SHA-256 integrity-checked Schema v3.1 snapshots** preserve requirement hashes, hazard page versions, control IDs, reviews, build-specific test evidence and CAPA state in KVS. Verification recomputes SHA-256 over `signedPayload` and `evidenceSnapshot`. Missing or altered fields fail verification. Read failures return `INCOMPLETE_SCAN` and legacy snapshots without raw evidence return `LEGACY_UNVERIFIABLE`.

---

## Architecture (100% Native Atlassian Forge — Runs on Atlassian)

```mermaid
flowchart LR
    IDE["AI Coding Agent (Cursor / Antigravity / Claude Code)\n+ mcp-skill/SKILL.md"] -->|Atlassian MCP OAuth 2.1| MCP["Forge rovo:mcp\n(clingate-mcp · 5 Tools)"]
    USER["Clinical QA / MedTech Engineer"] -->|Rovo Chat| AGENT["Forge rovo:agent\nClinGate Trace Assistant\n+ rovo:skill (SKILL.md)"]
    USER -->|Jira Project / Issue / Confluence| UI["Forge Custom UI (React + Vite)\nCockpit · Issue Guardrail · Confluence Radar"]

    MCP --> ORCH["ClinGate Audit Orchestrator\n& Deterministic IEC 62304 Engine"]
    AGENT --> ORCH
    UI --> ORCH

    ORCH -->|Jira REST v3 /search/jql cursor| JIRA["Jira Cloud\nREQ · VER · CAPA"]
    ORCH -->|Confluence REST v2 cursor| CONF["Confluence Cloud\nISO 14971 Hazards · SVP · SOP"]
    ORCH -->|requestTeamworkGraph| TWG["Atlassian Teamwork Graph\nHeartbeat · Owners · Contributors · User Items · PRs"]
    ORCH -->|@forge/kvs| KVS["Forge KVS Audit Vault\nLedgers · Per-User Context · Individual v3.1 SHA-256 Snapshots"]
```

---

## Deterministic 100-Point Policy Formula (`POLICY_PASS_THRESHOLD = 85`)
ClinGate never lets an LLM guess compliance scores. Every point is computed deterministically in [`src/engine/complianceEngine.js`](src/engine/complianceEngine.js):

| Regulatory Pillar | Max Points | Verification Basis |
| --- | :---: | --- |
| **1. ISO 14971 Hazard Coverage** | 30 | Ratio of scoped requirements linked to Confluence Hazard Analysis document(s) (via Jira remote links, explicit `pageId`, exact Jira key, or `HAZ-XX` control code matching) |
| **2. Hazard Doc Freshness (Zero Drift)** | 25 | Linked Hazard documents have no unreviewed requirement changes after baseline/doc update (zero 5-minute bypass; explicit human `ACCEPTABLE` review bound to requirement revision hash) |
| **3. IEC 62304 Verification Closure** | 25 | *All* linked verification items hold current `PASSED` objective evidence bound to target `releaseVersion`, traceable `evidenceRef`, requirement revision hash, and optional `targetBuildRef` (RC1 passes never certify RC2; newer `FAILED` overrides prior `PASSED`/`Done`) |
| **4. Safety CAPA & Defect Clearance** | 10 | Every safety-critical CAPA is closed (`Done`) in Jira; any open/reopened conflict immediately blocks with zero grace window |
| **5. Governance & Teamwork Graph Ownership** | 10 | Split honestly into SOP/Protocol Governance (0–4 pts) + Teamwork Graph Verified Owners/Contributors (0–6 pts; `0/6` when Graph is unavailable/403 — zero artificial floor) |

**Shared Cross-Channel Gate (`UI`, `Rovo Agent`, `Atlassian MCP`)**:
- `canCertify === true` **only** when `scanCoverage.complete === true`, `score >= 85`, `blockers.length === 0`, and `warnings.length === 0`.
- Safety classes (`Class-C`, `Class-B`, `Class-A`, `Unclassified`) are assigned by deterministic label/keyword rules in `complianceEngine.js` — unknown tickets remain `Unclassified` rather than silently defaulting to `Class-A`.

---

## Local Build, Test & Deploy

**43 automated tests (`node --test`)** cover 20 engine tests, 6 service/pagination/KVS concurrency tests, 11 end-to-end service & security regression suites and 6 DHF/CSV export security & rendering tests.

```bash
# 1. Install backend & frontend dependencies
npm install
npm --prefix static/cockpit install

# 2. Build Custom UI bundle (self-hosted @fontsource fonts, zero external CDN egress)
npm run build:ui

# 3. Run all 43 automated tests
npm test

# 4. Lint, deploy & install onto Atlassian Forge site (Jira + Confluence)
forge lint
forge deploy -e development
forge install -p jira --confirm-scopes
forge install -p confluence --confirm-scopes
```

## Scope, Data Boundary & License
- **Non-PHI Engineering Scope**: ClinGate is intended exclusively for non-PHI engineering design controls. It reads Jira issue fields and Confluence page bodies within the signed-in user's authorized scope and surfaces structured guardrails and brief excerpts to authorized Atlassian & MCP clients. Do not enter patient PHI.
- **Human-in-the-Loop**: ClinGate assists engineering and QA/RA review; qualified humans remain solely responsible for statutory regulatory determinations and final release approval.
- **Integrity vs Digital Signatures**: ClinGate computes canonical SHA-256 digests (`Schema v3.1`) for tamper-evident audit verification; it does not claim 21 CFR Part 11 PKI digital signatures.
- **License**: MIT License ([LICENSE](LICENSE)).
