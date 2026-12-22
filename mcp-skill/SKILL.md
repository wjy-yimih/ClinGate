---
name: clingate-clinical-coding-guardrails
description: Connect third-party AI coding agents (Cursor, Claude Code, Antigravity, Rovo Dev) to ClinGate via Atlassian MCP to retrieve live IEC 62304 safety classes, ISO 14971 hazard page versions, release- and build-bound verification outcomes, and release gate readiness before editing medical device software.
---

# ClinGate Pre-Code Clinical Guardrails (Atlassian MCP Skill)

Use this skill whenever an engineer works on a Jira ticket for Medical Device Software (SaMD or embedded firmware) governed by **IEC 62304**, **ISO 14971**, and **FDA QMSR (21 CFR Part 820 / ISO 13485 Design Controls — effective Feb 2, 2026; legacy §820.30 & §820.100 mapping)**.

## 1. Shortest Reproducible Setup (Under 2 Minutes)
1. Install **ClinGate** (`rovo:mcp` module `clingate-mcp`, App ID `b5f08bae-171c-420e-b744-4ed9d099f9f3`) onto your Atlassian Cloud site (Jira required; Confluence connected for Design Control docs).
2. In **Atlassian Administration → Apps → Sites → [your site] → Connected apps**, enable **ClinGate Compliance MCP** tools for authorized users.
3. Add Atlassian's official **Forge App MCP endpoint** to your external AI coding client (Cursor, Claude Code, Antigravity, or VS Code MCP):

```json
{
  "mcpServers": {
    "clingate-atlassian": {
      "url": "https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3"
    }
  }
}
```

4. Complete OAuth 2.1 sign-in, select your Atlassian site, verify `tools/list` discovers all **5 ClinGate MCP tools** (`audit-release-gate`, `inspect-issue-guardrails`, `remediate-hazard-drift`, `record-verification-evidence`, `issue-release-certificate` — note Atlassian MCP may suffix the environment such as `_production` or `_development`), and run a read-only probe using a **real Jira key** (for example `PLAT-33518`, never a literal summary tag like `REQ-102`):

```json
{
  "tool": "inspect-issue-guardrails",
  "arguments": {
    "issueKey": "<REAL-JIRA-KEY>",
    "releaseVersion": "CardioPulse-v2.4.0-RC2"
  }
}
```

Verify the returned `issueKey`, `safetyClass`, Confluence `pageId` + `versionNumber`, `driftedDocs`, and `latestVerificationOutcome` match live Jira and Confluence before editing any code.

## 2. Technical Data Boundary Notice
ClinGate enforces a strict non-PHI engineering scope:
- By default, ClinGate restricts Confluence reads to explicitly bound non-PHI engineering space(s) configured in the Cockpit (or **`LINKED_PAGES_ONLY`** when no space is bound — zero arbitrary site-wide page enumeration).
- Structured issue guardrails and brief non-PHI text excerpts returned by MCP tools are delivered to your OAuth-authorized client. **Never store or transmit patient PHI in Jira issues, Confluence docs, or MCP prompts.**

## 3. Complete 5-Tool Reference & Mandatory Pre-Code Workflow ("Build with Clinical Context")

| # | MCP Tool | Verb | Purpose |
| :---: | --- | :---: | --- |
| 1 | `inspect-issue-guardrails` | `GET` | Fetch IEC 62304 safety class, linked ISO 14971 Confluence `pageId`/version, drift alerts, verification status, and coding guardrails for one Jira issue. |
| 2 | `audit-release-gate` | `GET` | Run deterministic 5-pillar IEC 62304/ISO 14971 project audit, returning `verdict`, `canCertify`, `scanCoverage`, `criticalBlockers`, `warnings`, `teamworkGraphMetrics`, and `snapshotFingerprint`. |
| 3 | `remediate-hazard-drift` | `UPDATE` | Append a human ISO 14971 Design Change Impact Review table to a drifted Confluence page (requires explicit human `rationale` ≥ 12 chars and `determination`). |
| 4 | `record-verification-evidence` | `CREATE` | Record objective IEC 62304 test results bound to `releaseVersion`, `buildRef`, `evidenceRef`, and every linked requirement's content revision hash. |
| 5 | `issue-release-certificate` | `CREATE` | Verify `canCertify === true` and `expectedSnapshotHash === snapshotFingerprint` for explicit `releaseVersion`, then archive a Schema v3.1 SHA-256 snapshot in Forge KVS. |

### Step-by-Step Agent Guardrail Protocol

1. **Inspect Before Coding (`inspect-issue-guardrails`)**:
   - Call `inspect-issue-guardrails(issueKey: "<REAL-JIRA-KEY>", releaseVersion: "<TARGET-RELEASE>", targetBuildRef: "<OPTIONAL-BUILD-SHA>")` before modifying any source file.
   - Check `status`, `safetyClass` (`Class-C`, `Class-B`, `Class-A`, `Unclassified`), `revisionHash`, `driftedDocs` (`pageId` + `versionNumber`), and every possible `latestVerificationOutcome`:
     - `PASSED`, `FAILED`, `CONDITIONAL`
     - `PENDING`, `NO_OBJECTIVE_RECORD` (Jira marked `Done` without objective verification record)
     - `STALE_RELEASE`, `UNBOUND_RELEASE`, `STALE_BUILD`, `MISSING_EVIDENCE_REF`
     - `STALE_REQ_REVISION`, `UNBOUND_REQ_REVISION`, `SYNTHETIC_REJECTED`
   - Never silently treat `Unclassified` items as `Class-A`. Never assume an `RC1 PASSED` run, an older build under `RC2`, or a test recorded before a requirement edit is still valid.
   - If `driftedDocs` is non-empty, cite the exact Confluence `pageId` and `versionNumber` invalidated by the change and warn the engineer before coding.

2. **Record Human ISO 14971 Hazard Review (`remediate-hazard-drift`)** *(human approval mandatory)*:
   - Never fabricate clinical risk rationale or auto-accept hazard drift.
   - Only after a qualified human supplies explicit engineering rationale (≥ 12 chars) and residual risk determination (`ACCEPTABLE`, `MITIGATION_REQUIRED`, or `NEEDS_REVIEW`), call:
     `remediate-hazard-drift(pageId, requirementKey, rationale, determination, expectedVersion)`
   - Only `ACCEPTABLE` clears drift for the current requirement revision hash; `MITIGATION_REQUIRED` and `NEEDS_REVIEW` intentionally keep the gate blocked. Pass `expectedVersion` for optimistic locking against concurrent Confluence edits.

3. **Log Objective Verification Evidence After Testing (`record-verification-evidence`)** *(never fabricate metrics)*:
   - Only when the engineer supplies real bench/HIL/CI test results, call:
     `record-verification-evidence(issueKey, protocolId, outcome, releaseVersion, buildRef, evidenceRef, notes, closeJiraIssue: false)`
   - ClinGate automatically captures normalized summary+description content revision hashes for all associated requirements (1-to-1 and 1-to-many) and fails closed if requirement lookup fails (`JIRA_SEARCH_ERROR`). Synthetic demo payloads (`DEMO-SYNTHETIC://`) are rejected on non-demo issues. Keep `closeJiraIssue: false` unless explicitly requested.

4. **Check Release Gate Readiness (`audit-release-gate`)**:
   - Always pass an explicit `projectKey` (avoid relying on remembered project context when a site has multiple projects):
     `audit-release-gate(projectKey: "<EXPLICIT-KEY>", releaseVersion: "<TARGET-RELEASE>", targetBuildRef: "<OPTIONAL-BUILD-SHA>")`
   - Inspect `verdict`, `shipConfidenceScore`, `canCertify`, `scanCoverage`, `teamworkGraphMetrics`, `criticalBlockers`, `warnings`, and **`snapshotFingerprint`**.
   - If `scanCoverage.complete === false` (Jira, Confluence, remote-links, or Forge KVS truncation/errors), report exact incomplete sources and refuse to treat the release as cleared.

5. **Archive Schema v3.1 SHA-256 Snapshot (`issue-release-certificate`)** *(explicit human confirmation mandatory)*:
   - Only when `canCertify === true` AND the human explicitly confirms the exact `releaseVersion` and archiving action, take the **`snapshotFingerprint`** returned by `audit-release-gate` and pass it as **`expectedSnapshotHash`**:
     `issue-release-certificate(projectKey, releaseVersion, targetBuildRef, expectedSnapshotHash: "<snapshotFingerprint from audit-release-gate>", publishToConfluence: false, spaceId)`
   - Passing `expectedSnapshotHash` guarantees fail-closed protection (`SNAPSHOT_MISMATCH`) if any Jira issue, Confluence doc, or verification record changed between preview and archive.
