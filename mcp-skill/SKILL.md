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

4. Complete OAuth 2.1 sign-in, select your Atlassian site, verify tool discovery lists `clingate:*` tools, and run your first read-only probe:
   `inspect-issue-guardrails(issueKey: "<REAL-JIRA-KEY>", releaseVersion: "CardioPulse-v2.4.0-RC2")`
   Verify the returned Jira key, Confluence `pageId` + `versionNumber`, and missing/stale protocol match live Jira and Confluence.

## 2. Technical Data Boundary Notice
ClinGate enforces a strict non-PHI engineering scope:
- By default, ClinGate restricts Confluence reads to explicitly bound non-PHI engineering space(s) configured in the Cockpit (or **`LINKED_PAGES_ONLY`** when no space is bound — zero arbitrary site-wide page enumeration).
- Structured issue guardrails and brief non-PHI text excerpts returned by MCP tools are delivered to your OAuth-authorized client. **Never store or transmit patient PHI in Jira issues, Confluence docs, or MCP prompts.**

## 3. Mandatory Pre-Code Workflow ("Build with Clinical Context")
1. **Verify Read-Only Connection First**:
   - Call `inspect-issue-guardrails(issueKey: "<REAL-JIRA-KEY>", releaseVersion: "<TARGET-RELEASE>", targetBuildRef: "<OPTIONAL-BUILD-SHA>")` before modifying any source file.
   - Check `status`, `safetyClass`, `revisionHash`, `driftedDocs` (`pageId` + `versionNumber`), and `latestVerificationOutcome` (`PASSED`, `FAILED`, `CONDITIONAL`, `STALE_RELEASE`, `UNBOUND_RELEASE`, `STALE_BUILD`, `STALE_REQ_REVISION`, `UNBOUND_REQ_REVISION`, `PENDING`).
2. **Enforce Release-, Build-, and Spec-Revision Guardrails**:
   - Never silently treat `Unclassified` items as `Class-A`.
   - Never assume an `RC1 PASSED` run, an older build under `RC2`, or a test recorded before a requirement edit is still valid.
   - If `driftedDocs` is non-empty, cite the exact Confluence `pageId` and `versionNumber` invalidated by the change.
   - If `scanCoverage.complete === false` (including Jira, Confluence, or Forge KVS ledger truncation/errors), report exact incomplete sources and refuse to treat the release as cleared.
3. **Log Objective Verification Evidence After Testing** *(never fabricate metrics)*:
   - Only when the engineer provides real test results, call:
     `record-verification-evidence(issueKey, protocolId, outcome, releaseVersion, buildRef, evidenceRef, notes, closeJiraIssue: false)`
   - Automatically captures exact content revision hashes for all associated requirements (1-to-1 and 1-to-many). Synthetic demo payloads (`DEMO-SYNTHETIC://`) are rejected on non-demo issues.
4. **Human-in-the-Loop Release Readiness Check**:
   - Call `audit-release-gate(projectKey: "<EXPLICIT-KEY>", releaseVersion: "<TARGET-RELEASE>", targetBuildRef: "<OPTIONAL-BUILD-SHA>")` and inspect `verdict`, `canCertify`, `scanCoverage`, `teamworkGraphMetrics`, `criticalBlockers`, and `warnings`.
   - Only when `canCertify === true` and the human explicitly provides `releaseVersion` and confirms archiving, call:
     `issue-release-certificate(projectKey, releaseVersion, targetBuildRef, expectedSnapshotHash, publishToConfluence: false)`
