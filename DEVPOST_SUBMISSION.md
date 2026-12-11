# Codegeist 2026 Devpost Submission Draft — ClinGate

## Tagline (max ~100 chars)
IEC 62304 medical device traceability & human release gate unifying Jira, Confluence, Graph, Rovo & MCP.

## Track & Bonus Categories
- **Main Track**: Apps for Specialized Industries (Medical Device Software / MedTech)
- **Primary Bonus Focus**: Best App with Atlassian MCP (`rovo:mcp` + open-source `mcp-skill/SKILL.md` for pre-code clinical guardrails)
- **Also Integrates**: Rovo Agents (`rovo:agent` + `rovo:skill` with `SKILL.md`) & Atlassian Teamwork Graph (`asUser().requestTeamworkGraph()` curated queries + granular `read:graph:*` scopes)
- **Public GitHub Repo (MIT License)**: https://github.com/wjy-yimih/ClinGate
- **Official Atlassian Installation Link (Jira + Confluence)**: https://developer.atlassian.com/console/install/b5f08bae-171c-420e-b744-4ed9d099f9f3?signature=AYABeLsTfUXqikblJpxi7T3dhowAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBdkkhkysg39c3wdi48pFqeAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDCCNwvHlkDMI6iPGmgIBEIA7u%2BCsLcJR6MbjgA1EsbKR%2BF9SKlO3klnMfLte5KBFpzATuaShxgl3O01uL3FbScp5xso2sZ6MfWC56d0AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGSwTLnKQfsk9PP2sQ9QRgeAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM6cW9VM9%2Buma5L4cIAgEQgDsVJbbwedJlfOMGMtaWPFPICjdSEeiqqVAfUY77uE4enbEnB3p8Lo%2FgkGRDQTo75IrGX9fv3apVWb3L9gAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbpfBG%2BoK%2BWBWw6mW3XNUrMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxzjXovatl14JHynIQCARCAO%2BAlRIi4YPqO2JH7%2BdNfk8nyJWh7FXrPCOMhPxqN4OSuGKlvHvSv0n0j97dIAv0zlSKC0oupcH3eBc5EAgAAAAAMAAAQAAAAAAAAAAAAAAAAAH0oPdByGR6tlW7wi59vHtj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJlL%2B8SjOWFEARRSj1JgiwI%2BoS2L1twN8gJyExsUDPH4hPDFwCAA%2BRufzf8GPpuaOe1gPP5YxVezqZiYXn1XIf%2F8WI%3D&product=jira&product=confluence

---

## Inspiration
In medical device software (SaMD and embedded clinical firmware governed by **IEC 62304**, **ISO 14971**, and **FDA QMSR — 21 CFR Part 820 / ISO 13485 Design Controls, effective Feb 2, 2026; legacy §820.30 & §820.100**), release readiness depends on tight design-control traceability — yet engineering context is fractured across tools:
- Software requirements, verifications, and safety CAPAs live in **Jira**;
- ISO 14971 Hazard Analyses, Verification Protocols, and Release SOPs live in **Confluence**;
- Document ownership and reviewer accountability live in **Atlassian Teamwork Graph**;
- Firmware patches are increasingly authored with **AI coding assistants** inside IDEs that have zero visibility into IEC 62304 safety classes or invalidated hazard documents.

When an engineer raises a Class-C firmware bolus limit in Jira (`10.0 → 12.5 mL/hr`), the linked Confluence Hazard Analysis silently drifts out of date — or a verification run that passed on `RC1` fails on `RC2` while Jira still shows `Done`. We built **ClinGate** as a **human-in-the-loop medical device software traceability and release readiness assistant**: *Build with clinical context. Ship with audit-grade confidence.*

## What it does
ClinGate is a **100% native Atlassian Forge** (`Runs on Atlassian` eligible) application scoped strictly to **non-PHI engineering design controls** across Jira, Confluence, Teamwork Graph, Rovo, and Atlassian MCP:

1. **Clinical Release Confidence Cockpit (`jira:projectPage`)**:
   - Computes an explainable, deterministic **0–100 policy score** across 5 IEC 62304 / ISO 14971 pillars (Hazard Coverage 30, Hazard Doc Freshness 25, Verification Closure 25, Safety CAPA Clearance 10, Teamwork Graph Ownership 10; configurable policy threshold ≥ 85).
   - **Fail-Closed Gate Enforcement**: Newer `FAILED`/`CONDITIONAL` test evidence unconditionally supersedes older `PASSED` records or Jira `Done` statuses; *every* linked verification protocol must pass; reopened CAPAs re-block release; truncated/errored scans force `INCOMPLETE_SCAN` and block archiving across UI, Rovo, and MCP.
   - Renders a keyboard-accessible **Interactive 4-Column SVG Traceability Topology** with a **Focus Blocking Chain** filter, Copy Key buttons, and non-destructive **CardioPulse v2.4 Synthetic Demo Seeder**.
2. **In-Ticket Guardrails (`jira:issuePanel`) & Reverse Confluence Radar (`confluence:contentBylineItem`)**:
   - Inside Jira, engineers see exact IEC 62304 safety class (`Class-C / B / A / Unclassified` — never silently defaulting unknown tickets to `Class-A`), latest test outcome, and active drift warnings (non-clinical tickets cleanly display `OUT OF CLINICAL SCOPE`).
   - Inside Confluence, QA reviewers see reverse Jira traceability, Teamwork Graph provenance, and can record an explicit human ISO 14971 determination (`ACCEPTABLE`, `MITIGATION_REQUIRED`, or `NEEDS_REVIEW`).
3. **Pre-Code Clinical Guardrails via Atlassian MCP (`rovo:mcp` + `mcp-skill/SKILL.md`)**:
   - Exposes all 5 strictly validated actions under `clingate-mcp` so AI coding agents (Cursor, Claude Code, Antigravity) fetch exact Jira keys, Confluence hazard `pageId`/version, and latest verification state before editing code — without ever fabricating test results or clinical rationale.
4. **ClinGate Trace Assistant (`rovo:agent` + `rovo:skill`)**:
   - Shares the exact same deterministic `verdict`, `canCertify`, `scanCoverage`, and `NEEDS_PROJECT` guardrails inside Rovo Chat.
5. **Independently Recomputable SHA-256 Audit Vault (`@forge/kvs`)**:
   - Archives each signed readiness snapshot individually by SHA-256 (`clingate:cert:<project>:<hash>`) alongside its full canonical `evidenceSnapshot` (requirements, Confluence doc versions, verification builds/outcomes, CAPAs), with a live **Recompute & Verify SHA-256** integrity checker and optional Confluence snapshot publication for qualified human QA/RA sign-off.

## How we built it
- **Platform**: 100% Native Atlassian Forge (`nodejs24.x`, ARM64, `Runs on Atlassian` eligible) — zero external app servers, zero external font/CDN egress (`@fontsource` self-hosted).
- **Backend**: Modular Forge resolvers and shared Rovo/MCP orchestrator using cursor-paginated Jira REST API v3 (`/rest/api/3/search/jql` with `nextPageToken`), cursor-paginated Confluence REST API v2 (`/wiki/api/v2/pages` with `_links.next`), atomic curated Teamwork Graph GraphQL queries (`asUser().requestTeamworkGraph`), per-user isolated Forge KVS storage (`@forge/kvs`), and recursive canonical JSON SHA-256 hashing.
- **Frontend**: Forge Custom UI built with React 18, Vite 6, Lucide icons, and custom Swiss biomedical instrumentation SVG components.
- **Adversarial Verification**: Deterministic engine isolated from product SDKs and covered by **13 unit tests (`node --test`)** verifying stale-pass rejection, multi-protocol verification, reopened CAPAs, incomplete scan blocking, recursive SHA-256 sensitivity, and tamper detection.

## Challenges we ran into
- **Preventing False-Green Release Sign-Offs**: Early testing revealed subtle regulatory edge cases — stale `RC1 PASSED` entries masking newer `RC2 FAILED` runs, bare Jira `Done` statuses without objective records, JS `JSON.stringify` array-replacer dropping nested fields from SHA-256 digests, and truncated pagination hiding issues beyond page 1. We hardened the engine to fail closed on every one of these paths and locked each counterexample into our automated test suite.
- **Teamwork Graph Curated Schema & Truthful Status**: Teamwork Graph requires `[company]_[operation]` GraphQL operation names and explicit `read:graph:*` scopes. We implemented atomic parallel queries (`ClinGate_Heartbeat` via `echo`, `ClinGate_UserWorkItems` via `atlassianUserAssignedJiraWorkItems`, `ClinGate_PageOwners` via `confluencePageOwners`, `ClinGate_PageContributors` via `confluencePageContributors`, and `ClinGate_LinkedExternalPRs` via `jiraWorkItemLinkedExternalPullRequests`) and separated `LIVE (N)`, `LIVE (0)`, `403 DENIED`, and `ERROR` states transparently.
- **Strict Zero-Egress CSP & Honest Data Boundaries**: Bundled fonts locally via `@fontsource`, avoided fabricated server defaults, and clearly documented non-PHI engineering scope and user-authorized MCP client data flow across README, Privacy Policy, and Terms of Service.
