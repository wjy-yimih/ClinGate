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
> **Jira says `Done`. The infusion firmware changed (`10.0 → 12.5 mL/hr`). The safety evidence is obsolete. ClinGate catches it before release.**

A passing test for yesterday’s build can hide a failure in today’s release candidate. ClinGate connects Jira requirements, Confluence hazard reviews and build-specific tests so QA can see exactly which evidence needs renewal. Human reviewers retain release authority.

**Engineering workflow benchmark.** The target is to eliminate hours of manual Design History File (DHF) spreadsheet reconciliation per release. Compare the time to assemble the same IEC 62304 / FDA QMSR evidence by hand with a ClinGate export. Customer savings have yet to be measured.

**Atlassian Marketplace plan.** Start with medical device teams already using Jira and Confluence. Pilot the workflow with QA leads, measure reconciliation time per release, then submit the Forge app for Marketplace review.

## Judge Quickstart

### Part A — 90-Second Core Evaluation (Must-See)

1. **Install Jira + Confluence together.** Open the [Official Production Installation Link](https://developer.atlassian.com/console/install/b5f08bae-171c-420e-b744-4ed9d099f9f3?signature=AYABeLsTfUXqikblJpxi7T3dhowAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBdkkhkysg39c3wdi48pFqeAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDCCNwvHlkDMI6iPGmgIBEIA7u%2BCsLcJR6MbjgA1EsbKR%2BF9SKlO3klnMfLte5KBFpzATuaShxgl3O01uL3FbScp5xso2sZ6MfWC56d0AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGSwTLnKQfsk9PP2sQ9QRgeAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM6cW9VM9%2Buma5L4cIAgEQgDsVJbbwedJlfOMGMtaWPFPICjdSEeiqqVAfUY77uE4enbEnB3p8Lo%2FgkGRDQTo75IrGX9fv3apVWb3L9gAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbpfBG%2BoK%2BWBWw6mW3XNUrMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxzjXovatl14JHynIQCARCAO%2BAlRIi4YPqO2JH7%2BdNfk8nyJWh7FXrPCOMhPxqN4OSuGKlvHvSv0n0j97dIAv0zlSKC0oupcH3eBc5EAgAAAAAMAAAQAAAAAAAAAAAAAAAAAH0oPdByGR6tlW7wi59vHtj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJlL%2B8SjOWFEARRSj1JgiwI%2BoS2L1twN8gJyExsUDPH4hPDFwCAA%2BRufzf8GPpuaOe1gPP5YxVezqZiYXn1XIf%2F8WI%3D&product=jira&product=confluence). In the Atlassian install dialog, **check the Confluence checkbox** alongside Jira, then click **Install** to connect both in one click. Use a Cloud site with a writable, non-PHI engineering space.
2. **Open the Cockpit.** In a Jira project, select **ClinGate Release Gate** → **Seed CardioPulse v2.4 Demo**. The demo creates seven Jira issues and three synthetic Confluence pages. Expand the collapsible **90-Second Guided Evaluation Strip** in the Cockpit header and follow its three steps.

| Step | What to do |
| --- | --- |
| 1. Trace | Click **Focus Blocking Chain**. Follow the changed `REQ-102` limit to the stale `HAZ-02` review, stale `VER-203` RC1 test (missing RC2 evidence) and open `CAPA-09`. |
| 2. Resolve | In the Action Queue, record an `ACCEPTABLE` hazard review, log `PASSED` demo evidence for `CardioPulse-v2.4.0-RC2`, then record containment and close the CAPA. Move it to Done manually in Jira if required. Look for **CLEARED FOR HUMAN SIGN-OFF**. |
| 3. Verify and export | Click **Archive Release Snapshot** (Schema v3.1) → **SHA-256 Audit Vault** → **Recompute & Verify SHA-256**. Download the RTM CSV and open the DHF report. Choose **Print → Save as PDF**. |

**New site?** While Teamwork Graph indexes freshly seeded Confluence page owners, `Graph Owners 0/6` gives **68/100 BLOCKED → 94/100 CLEARED FOR HUMAN SIGN-OFF**. Once indexed, the same before-and-after scores rise automatically to **74/100 → 100/100**. Both resolved scores pass the `>= 85` threshold. ClinGate applies zero artificial score floor. You can finish the evaluation without waiting for indexing.

### Part B — Optional Deep-Dive (Confluence Radar, Rovo Chat & Atlassian MCP Bonus)

- **Confluence Reverse Radar** — Open the seeded **ISO 14971 Hazard Analysis** page and select **ClinGate Traceability Radar** in the byline to see linked Jira issues.
- **Rovo Chat** — Select **ClinGate Trace Assistant**, provide your Jira `projectKey` and ask which evidence supports release readiness.
- **Atlassian MCP bonus** — In **Atlassian Admin → Apps → Connected Apps → ClinGate**, enable **Expose tools to MCP-compatible apps**. Follow [mcp-skill/SKILL.md](https://github.com/wjy-yimih/ClinGate/blob/main/mcp-skill/SKILL.md) to connect to `https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3`. Run `inspect-issue-guardrails` with the generated Jira key from **Teamwork Graph & Atlassian MCP**. Demo labels such as `REQ-102` may differ from actual keys.
- **Jira issue panel** — Open the corresponding requirement and expand **ClinGate IEC 62304 Guardrail**.

## Audit-Ready DHF & RTM Export Pack

Choose a one-click export for the requirements traceability matrix (RTM) or release review.

- **Excel-safe RTM CSV** uses a UTF-8 BOM and neutralizes spreadsheet formula injection.
- **Markdown RTM** keeps the traceability table readable in engineering reviews.
- **Design History File (DHF) Release Readiness Report** embeds the SHA-256 fingerprint, five-pillar score breakdown, RTM, CAPAs and a formal **Human QA Release Sign-Off** signature block. Standalone HTML uses `@media print` for print-to-PDF with zero external CDNs. The fingerprint checks integrity. QA signs separately.

## What it does
ClinGate is a **100% native Atlassian Forge** (`Runs on Atlassian` eligible) application scoped strictly to **non-PHI engineering design controls** across Jira, Confluence, Teamwork Graph, Rovo, and Atlassian MCP:

1. **Clinical Release Confidence Cockpit (`jira:projectPage`)**:
   - Computes an explainable, deterministic **0–100 policy score** across 5 IEC 62304 / ISO 14971 pillars (Hazard Coverage 30, Hazard Doc Freshness 25, Verification Closure 25, Safety CAPA Clearance 10, Governance & Teamwork Graph Ownership 10 — SOP 0–4 + Graph Owners/Contributors 0–6; strict policy pass threshold ≥ 85).
   - **Evidence expires on change.** Verification binds the release, build, evidence reference and every linked requirement revision. An edit immediately invalidates hazard review and test evidence. Open or reopened CAPAs block clearance. Incomplete Jira, Confluence or KVS pagination returns `INCOMPLETE_SCAN`.
   - **Non-PHI scope.** Only authorized project users can configure bound engineering spaces or `LINKED_PAGES_ONLY`. Missing Graph signals earn zero points.
   - Renders a keyboard-accessible **Interactive 4-Column SVG Traceability Topology** with a **Focus Blocking Chain** filter, Copy Key buttons, and non-destructive **CardioPulse v2.4 Synthetic Demo Seeder**.
2. **In-Ticket Guardrails (`jira:issuePanel`) & Reverse Confluence Radar (`confluence:contentBylineItem`)**:
   - Inside Jira, engineers see deterministic rule-derived IEC 62304 safety class (`Class-C / B / A / Unclassified` — never silently defaulting unknown tickets to `Class-A`), latest test outcome, and active drift warnings (non-clinical tickets cleanly display `OUT OF CLINICAL SCOPE`).
   - Inside Confluence, QA reviewers see reverse Jira traceability (failing closed on Jira errors or unselected multi-project ambiguity instead of falsely showing `SYNCHRONIZED`), Teamwork Graph provenance, and can record an explicit human ISO 14971 determination (`ACCEPTABLE`, `MITIGATION_REQUIRED`, or `NEEDS_REVIEW`).
3. **Pre-Code Clinical Guardrails via Atlassian MCP (`rovo:mcp` + `mcp-skill/SKILL.md`)**:
   - Exposes all 5 strictly validated actions at `https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3` so AI coding agents (Cursor, Claude Code, Antigravity) fetch exact Jira keys, Confluence hazard `pageId`/version, and release-bound verification state before editing code — without ever fabricating test results or clinical rationale.
4. **ClinGate Trace Assistant (`rovo:agent` + `rovo:skill`)**:
   - Shares the exact same deterministic `verdict`, `canCertify`, `scanCoverage`, `confluenceScopeMode`, `teamworkGraphMetrics`, and `NEEDS_PROJECT` guardrails inside Rovo Chat.
5. **Independently Recomputable Schema v3.1 SHA-256 Audit Vault (`@forge/kvs`)**:
   - Independent KVS keys preserve concurrent events and SHA-256 integrity-checked snapshots. Each snapshot includes requirement revisions, hazard page versions, controls, reviews, tests and CAPAs. Verification rejects missing or altered evidence, reports incomplete reads as `INCOMPLETE_SCAN` and marks older snapshots without raw evidence `LEGACY_UNVERIFIABLE`.

## How we built it
- **Platform**: 100% Native Atlassian Forge (`nodejs24.x`, ARM64, `Runs on Atlassian` eligible) — zero external app servers, zero external font/CDN egress (`@fontsource` self-hosted).
- **Backend** — Forge resolvers, Rovo and MCP share one policy engine. It follows Jira REST v3 and Confluence REST v2 cursors, queries Teamwork Graph as the user and hashes canonical JSON in per-user Forge KVS storage.
- **Frontend**: Forge Custom UI built with React 18, Vite 6, Lucide icons, and custom Swiss biomedical instrumentation SVG components.
- **43 automated tests (`node --test`)** cover 20 engine tests, 6 service/pagination/KVS concurrency tests, 11 end-to-end service & security regression suites and 6 DHF/CSV export security & rendering tests.

## Challenges we ran into
- **Preventing False-Green Release Sign-Offs**: Early testing revealed subtle regulatory edge cases — stale `RC1 PASSED` entries masking newer `RC2 FAILED` runs, bare Jira `Done` statuses without objective records, JS `JSON.stringify` array-replacer dropping nested fields from SHA-256 digests, and truncated pagination hiding issues beyond page 1. We hardened the engine to fail closed on every one of these paths and locked each counterexample into our automated test suite.
- **Teamwork Graph Curated Schema & Truthful Status**: Teamwork Graph requires `[company]_[operation]` GraphQL operation names and explicit `read:graph:*` scopes. We implemented atomic parallel queries (`ClinGate_Heartbeat` via `echo`, `ClinGate_UserWorkItems` via `atlassianUserAssignedJiraWorkItems`, `ClinGate_PageOwners` via `confluencePageOwners`, `ClinGate_PageContributors` via `confluencePageContributors`, and `ClinGate_LinkedExternalPRs` via `jiraWorkItemLinkedExternalPullRequests`) and separated `LIVE (N)`, `LIVE (0)`, `403 DENIED`, and `ERROR` states transparently.
- **Strict Zero-Egress CSP & Honest Data Boundaries**: Bundled fonts locally via `@fontsource`, avoided fabricated server defaults, and clearly documented non-PHI engineering scope and user-authorized MCP client data flow across README, Privacy Policy, and Terms of Service.
