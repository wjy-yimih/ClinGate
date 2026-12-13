# ClinGate — IEC 62304 & ISO 14971 Medical Device Software Traceability & Human Release Readiness Engine

![ClinGate Cover Banner](docs/clingate-cover.jpg)

> **Codegeist 2026 · Apps for Specialized Industries (Medical Device Software / MedTech)**  
> *"Build with clinical context. Ship with audit-grade confidence."*

**ClinGate** is a **100% native Atlassian Forge** (`Runs on Atlassian` eligible) **human-in-the-loop medical device software traceability and release readiness assistant** built for SaMD and embedded medical firmware teams working under **IEC 62304**, **ISO 14971**, and **FDA QMSR (21 CFR Part 820 / ISO 13485 Design Controls — effective Feb 2, 2026; legacy 21 CFR §820.30 & §820.100 mapping)**.

ClinGate unifies **Jira Software Requirements, Verifications & CAPAs**, **Confluence ISO 14971 Hazard Analyses & Verification Protocols**, **Atlassian Teamwork Graph organizational ownership**, **Rovo Agents (`rovo:agent` + `rovo:skill`)**, and **Atlassian MCP (`rovo:mcp`)** — strictly scoped to **non-PHI engineering design controls**.

---

## Why ClinGate?
Medical device software releases stall QA/RA sign-off and notified-body audits for one recurring reason: **context drift across tools**.
- An engineer raises a Class-C firmware bolus limit in Jira (`10.0 mL/hr → 12.5 mL/hr`), silently invalidating the linked **ISO 14971 Hazard Analysis** in Confluence.
- A verification run passes on `RC1` and **fails on `RC2`**, or a safety CAPA is **reopened**, yet bare Jira statuses mask the regression.
- AI coding tools inside IDEs generate firmware patches without knowing a ticket's **IEC 62304 safety class**, which Confluence hazard version was invalidated, or whether the current build failed HIL verification.

ClinGate turns fractured Atlassian context into a strict, human-in-the-loop release gate:
1. **Pre-Code Guardrails via Atlassian MCP (`rovo:mcp` + `mcp-skill/SKILL.md`)**: External AI coding clients (Cursor, Claude Code, Antigravity, Rovo Dev) connect via `https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3` to query ClinGate's 5 tools and retrieve live IEC 62304 safety class (`Class-C / B / A / Unclassified`), linked Confluence `pageId` + version, drift status, and release-bound verification outcomes *before* modifying firmware.
2. **Cross-Product Traceability & Live Teamwork Graph (`jira:projectPage`, `jira:issuePanel`, `confluence:contentBylineItem`)**: Interactive keyboard-accessible 4-column SVG Design Control Topology with a **Focus Blocking Chain** filter, cross-context Confluence HTML review reconciliation, and live `asUser().requestTeamworkGraph()` curated queries (`ClinGate_Heartbeat`, `ClinGate_UserWorkItems`, `ClinGate_PageOwners`, `ClinGate_PageContributors`, `ClinGate_LinkedExternalPRs`) with honest per-query badges (`LIVE (N)`, `LIVE (0)`, `403 DENIED`, `ERROR`) and honest ownership scoring (`SOP 0–4` + `Graph Owners 0–6`, zero artificial floor).
3. **Fail-Closed Deterministic Gate Engine**:
   - **Release-, build-, and spec-revision-bound verification**: Every verification record locks `releaseVersion`, `buildRef`, traceable `evidenceRef` (≥ 4 chars), and every associated requirement's content revision hash (1-to-1 and 1-to-many). Editing a requirement invalidates both Hazard Drift (zero 5-minute bypass) and prior verification immediately — even if the Hazard doc alone is re-reviewed without re-testing — and optional `targetBuildRef` prevents unverified rebuilds under the same release label.
   - **Exact key & control-code matching**: Full-token Jira key and `HAZ-XX` extraction eliminates substring false-positives (`QA-20` referencing `QA-10` can never falsely verify `QA-1` or `QA-101`).
   - **Zero-window CAPA state machine**: Explicitly separates mitigation-recorded vs closed-in-Jira; any open or reopened CAPA conflicting with prior closure records immediately blocks release with zero time-window grace period.
   - **Fail-closed Jira, Confluence & KVS pagination + space privacy boundary**: Short-page-safe Jira (`nextPageToken`), Confluence (`_links.next`), and Forge KVS (`BEGINS_WITH`) scans fail closed (`INCOMPLETE_SCAN`) on limit/budget exhaustion (> 2,000 KVS events), duplicate cursors, empty-page stalls, or read errors. Confluence reads stay strictly within configured non-PHI engineering space(s) or `LINKED_PAGES_ONLY`.
   - **Concurrency-safe independent KVS storage**: Per-event independent Forge KVS keys (`clingate:ver:*`, `clingate:haz:*`, `clingate:capa:*`, `clingate:cert:*`) with native `BEGINS_WITH` prefix queries prevent concurrent write loss and duplicate retries.
4. **Independently Recomputable Schema v3.0 SHA-256 Release Readiness Snapshots**: Once `canCertify === true` (`scanCoverage.complete`, policy score ≥ 85, zero blockers, zero warnings), ClinGate archives an individual KVS snapshot embedding every requirement, per-requirement hazard control link (`hazardPageId`, `pageVersion`, `controlIds`, `reviewRecord`), verification release/build/evidenceRef, and CAPA state. `Recompute & Verify SHA-256` fails closed whenever raw `evidenceSnapshot` is missing or altered, and marks legacy v1.0 snapshots as unverifiable.

---

## Architecture (100% Native Atlassian Forge — Runs on Atlassian)

```mermaid
flowchart LR
    IDE["AI Coding Agent (Cursor / Antigravity / Claude Code)\n+ mcp-skill/SKILL.md"] -->|Atlassian MCP OAuth 2.1| MCP["Forge rovo:mcp\n(clingate-mcp)"]
    USER["Clinical QA / MedTech Engineer"] -->|Rovo Chat| AGENT["Forge rovo:agent\nClinGate Trace Assistant\n+ rovo:skill (SKILL.md)"]
    USER -->|Jira Project / Issue / Confluence| UI["Forge Custom UI (React + Vite)\nCockpit · Issue Guardrail · Confluence Radar"]

    MCP --> ORCH["ClinGate Audit Orchestrator\n& Deterministic IEC 62304 Engine"]
    AGENT --> ORCH
    UI --> ORCH

    ORCH -->|Jira REST v3 /search/jql cursor| JIRA["Jira Cloud\nREQ · VER · CAPA"]
    ORCH -->|Confluence REST v2 cursor| CONF["Confluence Cloud\nISO 14971 Hazards · SVP · SOP"]
    ORCH -->|requestTeamworkGraph| TWG["Atlassian Teamwork Graph\nHeartbeat · Owners · Contributors · User Items · PRs"]
    ORCH -->|@forge/kvs| KVS["Forge KVS Audit Vault\nLedgers · Per-User Context · Individual SHA-256 Snapshots"]
```

---

## Deterministic 100-Point Policy Formula (Project Policy Threshold ≥ 85)
ClinGate never lets an LLM guess compliance scores. Every point is computed deterministically in `src/engine/complianceEngine.js`:

| Regulatory Pillar | Max Points | Verification Basis |
| --- | :---: | --- |
| **1. ISO 14971 Hazard Coverage** | 30 | Ratio of scoped requirements traced to Confluence Hazard Analysis controls |
| **2. Hazard Doc Freshness (Zero Drift)** | 25 | Linked Hazard docs have no unreviewed edits and an explicit human `ACCEPTABLE` decision |
| **3. IEC 62304 Verification Closure** | 25 | *All* linked verification items hold current `PASSED` evidence bound to the target `releaseVersion` + traceable `evidenceRef` (RC1 passes never certify RC2; newer `FAILED` overrides prior `PASSED`/`Done`) |
| **4. Safety CAPA & Defect Clearance** | 10 | Every safety-critical CAPA is closed (`Done`) in Jira; any open/reopened conflict immediately blocks with zero grace window |
| **5. Governance & Teamwork Graph Ownership** | 10 | Split honestly into SOP/Protocol Governance (0–4 pts) + Verified Teamwork Graph Owners (0–6 pts; `0/6` when Graph is unavailable/403 — zero artificial floor) |

**Shared Cross-Channel Gate (`UI`, `Rovo Agent`, `Atlassian MCP`)**:
- `canCertify === true` **only** when `scanCoverage.complete === true`, `score >= 85`, `blockers.length === 0`, and `warnings.length === 0`.

---

## Local Build, Test & Deploy

```bash
# 1. Install backend & frontend dependencies
npm install
npm --prefix static/cockpit install

# 2. Build Custom UI bundle (self-hosted fonts, zero external CDN egress)
npm run build:ui

# 3. Run deterministic compliance engine, service hardening & E2E workflow tests (31 tests)
npm test

# 4. Lint, deploy & install onto Atlassian Forge site (Jira + Confluence)
forge lint
forge deploy -e development
forge install -p jira --confirm-scopes
forge install -p confluence --confirm-scopes
```

## Scope, Data Boundary & License
- **Non-PHI Engineering Scope**: ClinGate is intended exclusively for non-PHI engineering design controls. It reads Jira issue fields and Confluence page bodies within the signed-in user's authorized scope and surfaces brief excerpts to authorized Atlassian & MCP clients. Do not enter patient PHI.
- **Human-in-the-Loop**: ClinGate assists engineering and QA/RA review; qualified humans remain solely responsible for statutory regulatory determinations and final release approval.
- **License**: MIT License ([LICENSE](LICENSE)).
