---
name: clingate-clinical-coding-guardrails
description: Connect third-party AI coding agents (Cursor, Claude Code, Antigravity, Rovo Dev) to ClinGate via Atlassian MCP to retrieve live IEC 62304 safety classes, ISO 14971 hazard page versions, latest verification outcomes, and release gate readiness before editing medical device software.
---

# ClinGate Pre-Code Clinical Guardrails (Atlassian MCP Skill)

Use this skill whenever an engineer works on a Jira ticket for Medical Device Software (SaMD or embedded firmware) governed by **IEC 62304**, **ISO 14971**, and **FDA QMSR (21 CFR Part 820 / ISO 13485 Design Controls; legacy §820.30 & §820.100)**.

## 1. Prerequisites & Site Admin Setup
1. Install **ClinGate** (`rovo:mcp` module `clingate-mcp`, App ID `b5f08bae-171c-420e-b744-4ed9d099f9f3`) onto your Atlassian Cloud site (Jira + Confluence).
2. In **Atlassian Administration → Connected Apps / MCP Tools**, ensure the site administrator enables **ClinGate Compliance MCP** tools for authorized users.
3. Configure your external AI coding client (Cursor, Claude Code, Antigravity, or VS Code MCP) to connect to Atlassian's Forge app MCP endpoint (or unified Atlassian Remote MCP Server where Forge app tools are enabled):

```json
{
  "mcpServers": {
    "clingate-atlassian": {
      "url": "https://mcp.atlassian.com/v1/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3/mcp"
    }
  }
}
```

> **Note**: Complete OAuth 2.1 login and select your target Atlassian site when prompted. If your organization uses the unified remote MCP endpoint (`https://mcp.atlassian.com/v2/mcp`), verify `clingate:*` tools appear in your client's tool list after admin enablement.

## 2. Data Boundary Notice
ClinGate reads Jira issue fields (summary, description, status, links) and Confluence page bodies within your selected non-PHI engineering project/space and returns brief excerpts to the authenticated MCP client. **Never store or transmit patient PHI in engineering tickets or prompts.**

## 3. Mandatory Pre-Code Workflow ("Build with Clinical Context")
1. **Verify Read-Only Connection First**:
   - Call `inspect-issue-guardrails(issueKey: "<REAL-JIRA-KEY>")` before modifying any source file.
   - Check `status` (`IN_CLINICAL_SCOPE`, `OUT_OF_CLINICAL_SCOPE`, `OUT_OF_SCAN_SCOPE`, `NOT_FOUND`, `FORBIDDEN`), `safetyClass` (`Class-C`, `Class-B`, `Class-A`, or `Unclassified`), `driftedDocs` (`pageId` + `versionNumber`), and `latestVerificationOutcome`.
2. **Enforce Class-C / Class-B Constraints**:
   - Never silently treat `Unclassified` items as `Class-A`.
   - If `driftedDocs` is non-empty, warn the engineer with the exact Confluence `pageId` and `versionNumber` invalidated by the change.
   - If `latestVerificationOutcome` is `FAILED` or `CONDITIONAL`, refuse to assume an older `PASSED` run is still valid.
3. **Log Objective Verification Evidence After Testing** *(never fabricate metrics)*:
   - Only when the engineer provides real test results, call:
     `record-verification-evidence(issueKey, protocolId, outcome, buildRef, evidenceRef, notes, closeJiraIssue: false)`
   - Set `closeJiraIssue: true` only when the engineer explicitly asks to transition the Jira ticket to Done on a `PASSED` result.
4. **Human-in-the-Loop Release Readiness Check**:
   - Call `audit-release-gate(projectKey: "<EXPLICIT-KEY>")` and inspect `verdict`, `canCertify`, `scanCoverage.complete`, `criticalBlockers`, and `warnings`.
   - Only when `canCertify === true` and the human explicitly confirms, call:
     `issue-release-certificate(projectKey, releaseVersion, expectedSnapshotHash, publishToConfluence: false)`
   - Set `publishToConfluence: true` (and optional `spaceId`) only when the human explicitly requests publishing the traceability snapshot to Confluence.
