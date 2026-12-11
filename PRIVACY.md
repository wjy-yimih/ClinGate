# ClinGate Privacy Policy

**Last Updated:** December 11, 2026  
**Publisher:** ClinGate Studio  
**Contact:** hanpeichen126@gmail.com

## 1. 100% Native Atlassian Forge Architecture (Zero External App Servers)
ClinGate is built natively on **Atlassian Forge** (`Runs on Atlassian` eligible). All application resolvers, Custom UI assets, self-hosted fonts, and compliance ledgers execute exclusively inside Atlassian Cloud infrastructure. ClinGate sends **zero data to external developer-operated servers**.

## 2. Intended Scope & Enforced Technical Data Boundaries (Non-PHI Engineering Design Controls)
ClinGate is designed strictly for **non-PHI Medical Device Software Engineering Design Controls** (IEC 62304, ISO 14971, FDA QMSR / ISO 13485).
- **Enforced Confluence Space Boundary**: ClinGate does **not** enumerate arbitrary site-wide Confluence spaces by default. When a Jira project is bound to one or more designated non-PHI engineering Confluence space(s) (via the Cockpit space scope selector or synthetic demo seeder), ClinGate reads Confluence pages **only** within those bound space(s). When no Confluence space is bound, ClinGate operates in **`LINKED_PAGES_ONLY`** mode and fetches **only** specific Confluence page IDs explicitly linked from the scoped Jira issues.
- **What ClinGate reads**: Using user-authorized scopes (`asUser()`), ClinGate reads Jira issue summaries, descriptions, statuses, labels, issue links, remote links, scoped Confluence page titles/bodies/versions, and Atlassian Teamwork Graph ownership signals **only within the Jira projects and bound Confluence spaces/pages the signed-in user already has permission to access**.
- **External MCP / Rovo client disclosure**: When a site administrator enables ClinGate's `rovo:mcp` tools in Connected Apps and a user explicitly connects an external MCP client (such as Cursor, Claude Code, or Antigravity) to `https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3` via OAuth 2.1, structured issue guardrails and brief non-PHI text excerpts returned by those tools are delivered to that user-authorized MCP client.
- **No Patient PHI**: Users must restrict ClinGate to confirmed non-PHI engineering projects/spaces and must not enter Protected Health Information (PHI) or patient-identifiable data into Jira issues, Confluence design docs, or MCP prompts.

## 3. Data Stored Inside Your Atlassian Site (`@forge/kvs`)
ClinGate persists the following engineering traceability metadata inside Atlassian's tenant-isolated **Forge Key-Value Storage (`@forge/kvs`)** using independent per-record keys:
- Objective verification evidence events (`clingate:ver:*`: protocol ID, `PASSED`/`FAILED`/`CONDITIONAL` outcome, `releaseVersion`, `buildRef`, `evidenceRef`, summary notes, reviewer display name, timestamp)
- ISO 14971 document review baselines (`clingate:haz:*`: reviewed page version, explicit human determination, rationale, timestamp)
- Safety CAPA mitigation and closure records (`clingate:capa:*`)
- Independently recomputable schema v3.0 SHA-256 Release Readiness Snapshots (`clingate:cert:*`, stored individually per SHA-256 digest with full canonical `evidenceSnapshot`)
- Per-project bound non-PHI Confluence space allowlist (`clingate:project-config:*`) and per-user active project preference (`clingate:user-active:*`, isolated by Atlassian `accountId`)

No data is copied to external third-party databases, sold, or shared outside Atlassian Cloud except as directly requested by the user through an OAuth-authorized MCP client.

## 4. Data Retention & Deletion
All stored records reside inside your Atlassian site's isolated Forge storage namespace. Demo seeding never deletes existing project release snapshots or ledgers. Uninstalling the app removes its Forge storage namespace per Atlassian platform policy.

## 5. Contact
For privacy or security questions, contact: **hanpeichen126@gmail.com**.
