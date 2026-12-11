---
name: clingate-clinical-coding-guardrails
description: Connect third-party AI coding agents (Cursor, Claude Code, Antigravity, Rovo Dev) to ClinGate via Atlassian MCP to retrieve live IEC 62304 safety classes, ISO 14971 hazard constraints, and release gate readiness before editing medical device software.
---

# ClinGate Pre-Code Clinical Guardrails (Atlassian MCP Skill)

Use this skill whenever an engineer works on a Jira ticket for Medical Device Software (SaMD or embedded firmware) governed by **IEC 62304**, **ISO 14971**, and **FDA 21 CFR 820.30**.

## Prerequisites
Connect your AI coding client (Cursor, Claude Desktop, Antigravity, or Rovo Dev) to Atlassian's official remote MCP server where **ClinGate** (`rovo:mcp` module `clingate-mcp`) is installed:

```json
{
  "mcpServers": {
    "atlassian": {
      "url": "https://mcp.atlassian.com/v2/mcp"
    }
  }
}
```
Complete the OAuth 2.1 login with your Atlassian account, and ClinGate's 5 tools under tag `clingate` become immediately discoverable.

## Mandatory Pre-Code Workflow ("Build with Clinical Context")
1. **Fetch Safety Guardrails First**: Before modifying any source file for a Jira issue (e.g., `MED-12`), invoke the MCP tool:
   - `inspect-issue-guardrails(issueKey: "MED-12")`
2. **Enforce Class-C / Class-B Constraints**:
   - Inspect the returned `safetyClass`, `iecClauses`, `linkedHazardDocs`, and `driftedDocs`.
   - If `safetyClass === "Class-C"`, ensure deterministic unit boundary checks, hardware/software safety clamp assertions, and zero PHI logging in code changes.
   - If `driftedDocs` is non-empty, warn the engineer immediately that the linked ISO 14971 Hazard Analysis in Confluence is stale and must be re-evaluated before release.
3. **Log Verification Evidence After Testing**:
   - Once HIL, bench, or automated verification passes, invoke:
     `record-verification-evidence(issueKey, protocolId, outcome: "PASSED", buildRef, notes)`
4. **Verify Full Release Gate ("Ship with Audit-Grade Confidence")**:
   - Run `audit-release-gate(projectKey)` to confirm the deterministic Ship Confidence Score is `>= 85` with zero open Class-C blockers.
   - Run `issue-release-certificate(projectKey, releaseVersion, publishToConfluence: true)` to mint the immutable SHA-256 Design History File certificate.
