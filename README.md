# ClinGate — IEC 62304 & ISO 14971 Clinical Release Confidence Engine

![ClinGate Cover Banner](docs/clingate-cover.jpg)

> **Codegeist 2026 · Apps for Specialized Industries (Medical Device Software / MedTech)**  
> *"Build with clinical context. Ship with audit-grade confidence."*

**ClinGate** is a **100% native Atlassian Forge** release confidence engine for Medical Device Software (SaMD & embedded medical firmware) governed by **IEC 62304**, **ISO 14971**, and **FDA 21 CFR 820.30 Design Controls**.

ClinGate connects **Jira Software Requirements & CAPAs**, **Confluence ISO 14971 Hazard Analyses & Verification Protocols**, **Atlassian Teamwork Graph organizational ownership**, **Rovo Agents (`rovo:agent` + `rovo:skill`)**, and **Atlassian MCP (`rovo:mcp`)** into a single deterministic release gate — operating strictly on **engineering design controls with ZERO patient PHI**.

---

## Why ClinGate?
Medical device software releases fail FDA and notified-body audits for one recurring reason: **context drift across tools**.
- An engineer updates a Class-C firmware requirement in Jira (e.g., raising a closed-loop infusion bolus upper limit from `10.0 mL/hr` to `12.5 mL/hr`), silently invalidating the linked **ISO 14971 Hazard Analysis** in Confluence.
- Verification bench protocols remain unclosed, or a Class-C field safety CAPA sits open while a release tag is cut.
- AI coding tools generate firmware patches without knowing which requirements are **Class-C life-sustaining** or which ISO 14971 hazard clamps must never be weakened.

ClinGate eliminates release-day blind spots across the entire lifecycle:
1. **Build with clinical context (`rovo:mcp` + `mcp-skill/SKILL.md`)**: Coding agents (Cursor, Claude Code, Antigravity, Rovo Dev) query ClinGate over Atlassian MCP before modifying code to retrieve IEC 62304 safety class, linked ISO 14971 hazard limits, and active drift alerts.
2. **Real-time Cross-Product Traceability (`jira:projectPage` + `jira:issuePanel` + `confluence:contentBylineItem` + Teamwork Graph)**: Interactive 4-layer SVG Design Control Topology traces every requirement from Confluence Hazard Control → Jira Requirement → Verification/CAPA → Cryptographic Release Gate, enriched with live `requestTeamworkGraph()` page ownership and contributor provenance.
3. **Autonomous Remediation (`rovo:agent` + `rovo:skill`)**: **ClinGate Trace Assistant** audits releases deterministically, appends structured ISO 14971 Design Change Impact Review tables directly to drifted Confluence pages, logs HIL verification evidence to Jira + Forge KVS, and closes CAPA blockers.
4. **Ship with audit-grade confidence (SHA-256 Audit Vault)**: Once the deterministic **Ship Confidence Score ≥ 85** with **zero open Class-C blockers**, ClinGate mints an immutable **SHA-256 Clinical Release Certificate** in Forge KVS and publishes a full Design History File (DHF) Traceability Report to Confluence.

---

## Architecture (100% Native Atlassian Forge — Runs on Atlassian)

```mermaid
flowchart LR
    IDE["AI Coding Agent (Cursor / Antigravity / Rovo Dev)\n+ mcp-skill/SKILL.md"] -->|Atlassian MCP| MCP["Forge rovo:mcp\n(clingate-mcp)"]
    USER["Clinical QA / MedTech Engineer"] -->|Rovo Chat| AGENT["Forge rovo:agent\nClinGate Regulatory Auditor\n+ rovo:skill (SKILL.md)"]
    USER -->|Jira Project / Issue / Confluence| UI["Forge Custom UI (React + Vite)\nCockpit · Issue Guardrail · Confluence Radar"]

    MCP --> ORCH["ClinGate Audit Orchestrator\n& Deterministic IEC 62304 Engine"]
    AGENT --> ORCH
    UI --> ORCH

    ORCH -->|Jira REST v3 /search/jql| JIRA["Jira Cloud\nREQ · VER · CAPA"]
    ORCH -->|Confluence REST v2| CONF["Confluence Cloud\nISO 14971 Hazards · SVP · SOP"]
    ORCH -->|requestTeamworkGraph| TWG["Atlassian Teamwork Graph\nOwners · Contributors · Linked PRs"]
    ORCH -->|@forge/kvs| KVS["Forge KVS Audit Vault\nVerification Ledger · Baselines · SHA-256 Certs"]
```

---

## Deterministic 100-Point Ship Confidence Formula
ClinGate never lets an LLM invent compliance scores. Every point is computed deterministically in `src/engine/complianceEngine.js`:

| Regulatory Pillar | Max Points | Verification Basis |
| --- | :---: | --- |
| **1. ISO 14971 Hazard Coverage** | 30 | Ratio of software requirements traced to Confluence Hazard Analysis controls |
| **2. Hazard Doc Freshness (Zero Drift)** | 25 | Detects Confluence hazard docs invalidated by subsequent requirement edits |
| **3. IEC 62304 Verification Closure** | 25 | Objective `PASSED` test evidence via closed Jira verification issues or KVS ledger |
| **4. Safety CAPA & Defect Clearance** | 10 | Resolution of open FDA 21 CFR 820.100 safety-critical CAPAs |
| **5. Teamwork Graph Accountability** | 10 | Live `requestTeamworkGraph` document owners, contributors & SOP governance |

**Hard Safety Rule**: Any open **Class-C Critical Blocker** (missing hazard trace, drifted Class-C hazard doc, unverified Class-C requirement, or open Class-C CAPA) forces **`BLOCKED — NON-COMPLIANT`** regardless of numeric score.

---

## Local Build, Test & Deploy

```bash
# 1. Install backend & frontend dependencies
npm install
npm --prefix static/cockpit install

# 2. Build Custom UI bundle (self-hosted fonts, zero external egress)
npm run build:ui

# 3. Run deterministic compliance engine unit tests
npm test

# 4. Lint, deploy & install onto Atlassian Forge site (Jira + Confluence)
forge lint
forge deploy -e development
forge install -p jira --confirm-scopes
forge install -p confluence --confirm-scopes
```

## Privacy & Regulatory Scope
**Zero PHI**: ClinGate inspects software engineering design controls only (requirements, hazard analyses, verification protocols, SOPs, and traceability metadata). No patient health information (PHI) is collected, processed, or stored.
