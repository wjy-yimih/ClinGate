# ClinGate — IEC 62304 & ISO 14971 Medical Device Software Traceability & Human Release Readiness Engine

![ClinGate Cover Banner](docs/clingate-cover.jpg)

> **Codegeist 2026 · Apps for Specialized Industries (Medical Device Software / MedTech) · Bonus: Best App with Atlassian MCP**  
> *"Build with clinical context. Ship with audit-grade confidence."*

[![Demo Video (3:40)](https://img.shields.io/badge/YouTube-3%3A40%20Live%20Demo-FF0000?logo=youtube&logoColor=white)](https://youtu.be/82Cn2sj3ShM)
[![Devpost Submission](https://img.shields.io/badge/Devpost-Codegeist%202026%20Entry-003E54?logo=devpost&logoColor=white)](https://devpost.com/software/clingate)
[![Atlassian MCP Skill](https://img.shields.io/badge/Atlassian%20MCP-Open--Source%20SKILL.md-0052CC)](mcp-skill/SKILL.md)
[![Runs on Atlassian](https://img.shields.io/badge/Forge-100%25%20Native%20Node%2024%20ARM64-00B8D9)](manifest.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-059669.svg)](LICENSE)

**ClinGate** is a **100% native Atlassian Forge** (`Runs on Atlassian` eligible, zero external servers or CDN egress) **human-in-the-loop medical device software traceability and release readiness assistant** built for SaMD and embedded medical firmware teams working under **IEC 62304**, **ISO 14971**, and **FDA QMSR (21 CFR Part 820 / ISO 13485 Design Controls — effective Feb 2, 2026; legacy 21 CFR §820.30 & §820.100 mapping)**.

ClinGate unifies **Jira Software Requirements, Verifications & CAPAs**, **Confluence ISO 14971 Hazard Analyses & Verification Protocols**, **Atlassian Teamwork Graph organizational provenance**, **Rovo Agents (`rovo:agent` + `rovo:skill`)**, and **Atlassian MCP (`rovo:mcp`)** — strictly scoped to **non-PHI engineering design controls**.

---

## 3-Minute Judge Quickstart (Reproduce End-to-End)

1. **Prerequisites**: An Atlassian Cloud site with **Jira + Confluence** enabled and **at least one writable Confluence space** (for best speed, use a dedicated small engineering space; bound-space scans cap at 250 pages per space).
2. **Install ClinGate (Production)**: Use the Official Production Installation Link submitted on [Devpost](https://devpost.com/software/clingate) (Forge App ID: `b5f08bae-171c-420e-b744-4ed9d099f9f3`) and authorize Jira + Confluence.
3. **Open the Release Gate Cockpit**: Open any Jira project → click **ClinGate Release Gate** in the left navigation → click **Seed CardioPulse v2.4 Demo**.
   - Non-destructively creates 3 synthetic Confluence Design Control docs + 7 linked Jira issues (assigned real Jira keys like `PLAT-33517`, not literal `REQ-102` / `VER-203`), preserving any prior KVS snapshots.
   - Immediately computes **3 Class-C blockers** (`74/100 BLOCKED` with Teamwork Graph owners/contributors, or `68/100 BLOCKED` if Graph has 0 indexed signals): **REQ-102** bolus clamp change (`10.0 → 12.5 mL/hr`) invalidating ISO 14971 `HAZ-02`, stale `RC1 PASSED` verification on **VER-203** failing `RC2`, and open Class-C **CAPA-09**.
4. **Inspect All 4 Native Atlassian Surfaces + Live MCP**:
   - **Jira Issue Panel**: Open the seeded `REQ-102` Jira issue → expand **ClinGate IEC 62304 Guardrail**.
   - **Confluence Reverse Radar**: Open the seeded `ISO 14971 Hazard Analysis` page → click **ClinGate Traceability Radar** in the page byline.
   - **Atlassian MCP (`rovo:mcp`)**: Enable **ClinGate Compliance MCP** under *Atlassian Admin → Apps → Connected apps*, connect an MCP client to `https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3` (full setup in [mcp-skill/SKILL.md](mcp-skill/SKILL.md)), and run `inspect-issue-guardrails` using the **generated Jira key** shown in the Cockpit's *Teamwork Graph & Atlassian MCP* tab.
   - **Rovo Chat**: Open Rovo → select **ClinGate Trace Assistant** → pass your explicit Jira `projectKey` and ask for current release readiness.
5. **Remediate to `100/100 CLEARED` & Independently Recompute SHA-256**:
   - Resolve the 3 blockers from the Cockpit Action Queue (record an explicit `ACCEPTABLE` ISO 14971 review, log `CardioPulse-v2.4.0-RC2` `PASSED` verification evidence, and record CAPA containment + close the CAPA issue in Jira — if your custom Jira workflow does not expose a direct Done transition, transition the CAPA to Done manually in Jira).
   - Click **Archive Release Snapshot** → open **SHA-256 Audit Vault** → click **Recompute & Verify SHA-256** to verify full Schema v3.1 canonical hash integrity.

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
2. **Cross-Product Traceability & Live Teamwork Graph (`jira:projectPage`, `jira:issuePanel`, `confluence:contentBylineItem`)**: Interactive keyboard-accessible 4-column SVG Design Control Topology with a **Focus Blocking Chain** filter, cross-context Confluence HTML review reconciliation, and live `asUser().requestTeamworkGraph()` curated queries (`ClinGate_Heartbeat`, `ClinGate_UserWorkItems`, `ClinGate_PageOwners`, `ClinGate_PageContributors`, `ClinGate_LinkedExternalPRs`) with transparent per-query status badges (`LIVE (N)`, `LIVE (0)`, `403 DENIED`, `ERROR`) and honest provenance scoring (`SOP 0–4` + `Graph Owners/Contributors 0–6`, zero artificial floor).
3. **Fail-Closed Deterministic Gate Engine**:
   - **Release-, build-, and requirement-revision-bound verification**: Every verification record written via ClinGate captures `releaseVersion`, `buildRef`, traceable `evidenceRef` (≥ 4 chars), and every linked requirement's normalized summary+description content revision hash (1-to-1 and 1-to-many). Editing a requirement invalidates both Hazard Drift (zero 5-minute bypass) and prior verification immediately — even if the Hazard doc alone is re-reviewed without re-testing — and supplying optional `targetBuildRef` locks immutable builds under the same release label.
   - **Exact key & control-code matching**: Full-token Jira key and `HAZ-XX` extraction prevents substring false-positives (`QA-20` referencing `QA-10` can never falsely verify `QA-1` or `QA-101`).
   - **Zero-window CAPA state machine**: Explicitly separates mitigation-recorded vs closed-in-Jira; any open or reopened CAPA conflicting with prior closure records immediately blocks release with zero time-window grace period.
   - **Fail-closed Jira, Confluence & KVS pagination + non-PHI space boundary**: Short-page-safe Jira (`nextPageToken`), Confluence (`_links.next`), and Forge KVS (`BEGINS_WITH`) scans fail closed (`INCOMPLETE_SCAN`) on limit/budget exhaustion (> 2,000 KVS events), duplicate cursors, empty-page stalls, or read errors. Confluence reads stay strictly within configured non-PHI engineering space(s) or `LINKED_PAGES_ONLY`, and space-scope updates enforce Jira project authorization via `asUser()`.
   - **Concurrency-safe independent KVS storage**: Per-event independent Forge KVS keys (`clingate:ver:*`, `clingate:haz:*`, `clingate:capa:*`, `clingate:cert:*`) with native `BEGINS_WITH` prefix queries prevent concurrent write loss and duplicate retries.
4. **Independently Recomputable Schema v3.1 SHA-256 Release Readiness Snapshots**: Once `canCertify === true` (`scanCoverage.complete`, policy score ≥ 85, zero blockers, zero warnings), ClinGate archives an individual KVS snapshot embedding the complete canonical `evidenceSnapshot` (every requirement + revision hash, per-requirement hazard link with `hazardPageId`, `pageVersion`, `controlIds`, and `reviewRecord`, verification `releaseVersion`/`buildRef`/`evidenceRef`, and CAPA state). **Recompute & Verify SHA-256** independently re-hashes both `signedPayload` and `evidenceSnapshot`, failing closed on missing/tampered fields, reporting `INCOMPLETE_SCAN` if KVS scan errors prevent locating a snapshot, and flagging legacy v1.0 snapshots lacking embedded raw evidence (`LEGACY_UNVERIFIABLE`).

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

```bash
# 1. Install backend & frontend dependencies
npm install
npm --prefix static/cockpit install

# 2. Build Custom UI bundle (self-hosted @fontsource fonts, zero external CDN egress)
npm run build:ui

# 3. Run deterministic compliance engine, service hardening & E2E workflow tests (37 tests)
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
