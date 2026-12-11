---
name: clingate-clinical-coding-guardrails
description: Connect third-party AI coding agents (Cursor, Claude Code, Antigravity, Rovo Dev) to ClinGate via Atlassian MCP to retrieve live IEC 62304 safety classes, ISO 14971 hazard page versions, release-bound verification outcomes, and release gate readiness before editing medical device software.
---

# ClinGate Pre-Code Clinical Guardrails (Atlassian MCP Skill)

Use this skill whenever an engineer works on a Jira ticket for Medical Device Software (SaMD or embedded firmware) governed by **IEC 62304**, **ISO 14971**, and **FDA QMSR (21 CFR Part 820 / ISO 13485 Design Controls — effective Feb 2, 2026; legacy §820.30 & §820.100 mapping)**.

## 1. Prerequisites & Site Admin Setup
1. Install **ClinGate** (`rovo:mcp` module `clingate-mcp`, App ID `b5f08bae-171c-420e-b744-4ed9d099f9f3`) onto your Atlassian Cloud site (Jira required; Confluence connected for Design Control docs).
2. In **Atlassian Administration → Apps → Sites → [your site] → Connected apps**, ensure the site administrator enables **ClinGate Compliance MCP** tools for authorized users.
3. Configure your external AI coding client (Cursor, Claude Code, Antigravity, or VS Code MCP) to connect to Atlassian's official **Forge App MCP endpoint**:

```json
{
  "mcpServers": {
    "clingate-atlassian": {
      "url": "https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3"
    }
  }
}
```

> **Note**: Complete OAuth 2.1 login and select your target Atlassian site when prompted. If your organization exposes enabled Forge tools through Atlassian's unified remote MCP server (`https://mcp.atlassian.com/v2/mcp`), confirm `clingate:*` tools are listed after Connected Apps enablement.

## 2. Technical Data Boundary Notice
ClinGate enforces a strict non-PHI engineering scope:
- By default, ClinGate restricts Confluence reads to explicitly bound non-PHI engineering space(s) configured in the Cockpit (or **Linked Pages Only** when no space is bound — zero arbitrary site-wide page enumeration).
- Structured issue guardrails and short non-PHI text excerpts returned by MCP tools are delivered to your OAuth-authorized client. **Never store or transmit patient PHI in Jira issues, Confluence docs, or MCP prompts.**

## 3. Mandatory Pre-Code Workflow ("Build with Clinical Context")
1. **Verify Read-Only Connection First**:
   - Call `inspect-issue-guardrails(issueKey: "<REAL-JIRA-KEY>", releaseVersion: "<TARGET-RELEASE>")` before modifying any source file.
   - Check `status` (`IN_CLINICAL_SCOPE`, `OUT_OF_CLINICAL_SCOPE`, `OUT_OF_SCAN_SCOPE`, `NOT_FOUND`, `FORBIDDEN`), `safetyClass` (`Class-C`, `Class-B`, `Class-A`, or `Unclassified`), `driftedDocs` (`pageId` + `versionNumber`), and `latestVerificationOutcome` (`PASSED`, `FAILED`, `CONDITIONAL`, `STALE_RELEASE`, `UNBOUND_RELEASE`, `PENDING`).
2. **Enforce Release-Bound Class-C / Class-B Constraints**:
   - Never silently treat `Unclassified` items as `Class-A`.
   - Never assume a prior release's `PASSED` run (e.g. `RC1`) certifies a new release candidate (`RC2`), or that an unbound legacy record without `releaseVersion` is valid.
   - If `driftedDocs` is non-empty, warn the engineer with the exact Confluence `pageId` and `versionNumber` invalidated by the change.
   - If `latestVerificationOutcome` is `FAILED` or `CONDITIONAL`, refuse to assume an older `PASSED` run or Jira `Done` status is still valid.
3. **Log Objective Verification Evidence After Testing** *(never fabricate metrics)*:
   - Only when the engineer provides real test results, call:
     `record-verification-evidence(issueKey, protocolId, outcome, releaseVersion, buildRef, evidenceRef, notes, closeJiraIssue: false)`
   - All of `protocolId`, `outcome`, `releaseVersion`, `buildRef`, traceable `evidenceRef` (≥ 4 chars: CI run URL, bench log, or HIL report ID), and `notes` (≥ 8 chars) are mandatory. Synthetic demo payloads (`DEMO-SYNTHETIC://`) are rejected on non-demo issues.
   - Set `closeJiraIssue: true` only when the engineer explicitly asks to transition the Jira ticket to Done on a `PASSED` result.
4. **Human-in-the-Loop Release Readiness Check**:
   - Call `audit-release-gate(projectKey: "<EXPLICIT-KEY>", releaseVersion: "<TARGET-RELEASE>")` and inspect `verdict`, `canCertify`, `scanCoverage.complete`, `scanCoverage.confluenceScopeMode`, `teamworkGraphMetrics`, `criticalBlockers`, and `warnings`.
   - Only when `canCertify === true` and the human explicitly confirms, call:
     `issue-release-certificate(projectKey, releaseVersion, expectedSnapshotHash, publishToConfluence: false)`
   - Set `publishToConfluence: true` (and optional `spaceId`) only when the human explicitly requests publishing the traceability snapshot to Confluence.
