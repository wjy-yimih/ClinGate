# ClinGate — Judge Verification Guide (Codegeist 2026)

Thank you for evaluating **ClinGate** (*Apps for Specialized Industries — Medical Device Software*)!  
ClinGate is a **100% native Atlassian Forge** (`Runs on Atlassian` eligible) human-in-the-loop medical device software traceability and release readiness assistant.

- **Official Atlassian Installation Link (Jira + Confluence)**: [Install ClinGate onto any Atlassian Cloud site](https://developer.atlassian.com/console/install/b5f08bae-171c-420e-b744-4ed9d099f9f3?signature=AYABeLsTfUXqikblJpxi7T3dhowAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBdkkhkysg39c3wdi48pFqeAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDCCNwvHlkDMI6iPGmgIBEIA7u%2BCsLcJR6MbjgA1EsbKR%2BF9SKlO3klnMfLte5KBFpzATuaShxgl3O01uL3FbScp5xso2sZ6MfWC56d0AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGSwTLnKQfsk9PP2sQ9QRgeAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM6cW9VM9%2Buma5L4cIAgEQgDsVJbbwedJlfOMGMtaWPFPICjdSEeiqqVAfUY77uE4enbEnB3p8Lo%2FgkGRDQTo75IrGX9fv3apVWb3L9gAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbpfBG%2BoK%2BWBWw6mW3XNUrMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxzjXovatl14JHynIQCARCAO%2BAlRIi4YPqO2JH7%2BdNfk8nyJWh7FXrPCOMhPxqN4OSuGKlvHvSv0n0j97dIAv0zlSKC0oupcH3eBc5EAgAAAAAMAAAQAAAAAAAAAAAAAAAAAH0oPdByGR6tlW7wi59vHtj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJlL%2B8SjOWFEARRSj1JgiwI%2BoS2L1twN8gJyExsUDPH4hPDFwCAA%2BRufzf8GPpuaOe1gPP5YxVezqZiYXn1XIf%2F8WI%3D&product=jira&product=confluence)
- **Public Source Repository (MIT License)**: https://github.com/wjy-yimih/ClinGate

## Prerequisites
- An Atlassian Cloud site with **Jira** and **Confluence** installed (at least one writable Confluence space).
- Strictly non-PHI engineering projects/spaces. The built-in seeder uses **100% synthetic sample data** and preserves all existing project snapshots and ledgers.

---

## Fast-Track Verification (Under 4 Minutes)

### Step 1: Open the ClinGate Release Gate Cockpit in Jira
1. Navigate to any Jira project where ClinGate is installed and click **ClinGate Release Gate** in the project sidebar.
2. Click **`Seed CardioPulse v2.4 Demo`** in the top bar.
   - Pre-flights project & Confluence space permissions first, then safely creates **3 synthetic Confluence Design Control docs** and **7 linked Jira issues** with 3 intentional Class-C blockers (simulated 38h hazard drift on the `[REQ-102]` bolus requirement, unverified `[VER-203]`, and open safety `[CAPA-09]`).
3. Observe the live **BLOCKED — NON-COMPLIANT** verdict (**72/100** when newly seeded before Teamwork Graph owner indexing, **74/100** once owners index), the **Interactive 4-Column SVG Traceability Topology** (try **Focus Blocking Chain** and keyboard `Tab` + `Enter`), and the **Release Gate Action Queue**.

### Step 2: Test the Fail-Closed Regression Guardrail (Optional Adversarial Check)
1. Click **`VER-201`** (which passed on `RC1`) in the Topology Graph and click **Log Verification Evidence**.
2. Record a newer **`FAILED`** result for `RC2` (with any protocol ID, build SHA, and notes).
3. Watch ClinGate **immediately supersede the older `PASSED` record & Jira `Done` status** and block release — proving stale passes can never mask a failing release candidate!

### Step 3: Experience Multi-Product Context (Jira Issue Panel + Confluence Radar)
1. Click the **`[REQ-102]`** node in the Topology Graph and click **Open Source Record in Atlassian**.
2. Inside the Jira issue view, expand **ClinGate IEC 62304 Guardrail** to see its Class-C clauses, drift alert, and latest verification state. (Opening an unrelated non-clinical Jira issue cleanly reports `OUT OF CLINICAL SCOPE` rather than a false `BLOCKED`.)
3. Open the linked **ISO 14971 Hazard Analysis** Confluence page and click **ClinGate Traceability Radar** beneath the title to see reverse Jira traceability and Teamwork Graph document provenance.

### Step 4: Remediate with Explicit Human Decisions (UI, Rovo Agent, or MCP)
Resolve the 3 blockers in the Cockpit Action Queue (click **Fill Demo Sample** inside each modal for quick synthetic testing, or type your own rationale & human determination):
1. **Record ISO 14971 Review**: Pick `ACCEPTABLE` (picking `MITIGATION_REQUIRED` or `NEEDS_REVIEW` intentionally keeps drift open!) — appends a review table to Confluence, comments on Jira, and updates KVS.
2. **Log Verification Evidence on `[VER-203]`**: Enter protocol ID, `PASSED`, build SHA, evidence ref, and notes (plus optional Jira Done transition).
3. **Record CAPA Mitigation on `[CAPA-09]`**: Document human mitigation and close CAPA (reopening it in Jira automatically re-blocks release).
- **Rovo Chat (`ClinGate Trace Assistant`)**: Ask *"Audit project `<YOUR-PROJECT-KEY>` for IEC 62304 release readiness"* to see the exact same deterministic score, `scanCoverage`, `canCertify`, and Teamwork Graph summary.

### Step 5: Inspect Live Teamwork Graph, Atlassian MCP & Independently Verify SHA-256 Snapshot
1. Open the **Teamwork Graph & Atlassian MCP** tab to verify live `asUser().requestTeamworkGraph()` curated queries (`ClinGate_Heartbeat`, `ClinGate_UserWorkItems`, `ClinGate_PageOwners`, `ClinGate_PageContributors`, `ClinGate_LinkedExternalPRs`) with truthful per-query badges (`LIVE (N)`, `LIVE (0)`, `403 DENIED`, `ERROR`), plus the 5 `clingate-mcp` tools (`mcp-skill/SKILL.md` documents Connected Apps setup and endpoint config).
2. Once all blockers & warnings are cleared (**98–100/100 · CLEARED FOR HUMAN SIGN-OFF**), click **`Archive Release Snapshot`**.
3. In the **SHA-256 Audit Vault** tab, click **`Recompute & Verify SHA-256`** and **`Inspect Evidence Snapshot`** to verify that every requirement, Confluence doc version, verification build/outcome, and CAPA status is embedded and deterministically recomputable!
