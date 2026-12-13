# ClinGate — Judge Verification Guide (Codegeist 2026)

Thank you for evaluating **ClinGate** (*Apps for Specialized Industries — Medical Device Software*)!  
ClinGate is a **100% native Atlassian Forge** (`Runs on Atlassian` eligible) human-in-the-loop medical device software traceability and release readiness assistant.

- **Official Atlassian Installation Link (Jira + Confluence)**: [Install ClinGate onto any Atlassian Cloud site](https://developer.atlassian.com/console/install/b5f08bae-171c-420e-b744-4ed9d099f9f3?signature=AYABeLsTfUXqikblJpxi7T3dhowAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBdkkhkysg39c3wdi48pFqeAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDCCNwvHlkDMI6iPGmgIBEIA7u%2BCsLcJR6MbjgA1EsbKR%2BF9SKlO3klnMfLte5KBFpzATuaShxgl3O01uL3FbScp5xso2sZ6MfWC56d0AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGSwTLnKQfsk9PP2sQ9QRgeAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM6cW9VM9%2Buma5L4cIAgEQgDsVJbbwedJlfOMGMtaWPFPICjdSEeiqqVAfUY77uE4enbEnB3p8Lo%2FgkGRDQTo75IrGX9fv3apVWb3L9gAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbpfBG%2BoK%2BWBWw6mW3XNUrMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxzjXovatl14JHynIQCARCAO%2BAlRIi4YPqO2JH7%2BdNfk8nyJWh7FXrPCOMhPxqN4OSuGKlvHvSv0n0j97dIAv0zlSKC0oupcH3eBc5EAgAAAAAMAAAQAAAAAAAAAAAAAAAAAH0oPdByGR6tlW7wi59vHtj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJlL%2B8SjOWFEARRSj1JgiwI%2BoS2L1twN8gJyExsUDPH4hPDFwCAA%2BRufzf8GPpuaOe1gPP5YxVezqZiYXn1XIf%2F8WI%3D&product=jira&product=confluence)
- **Official Forge MCP Endpoint**: `https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3`
- **Public Source Repository (MIT License)**: https://github.com/wjy-yimih/ClinGate

## Prerequisites
- An Atlassian Cloud site with **Jira** (required) and **Confluence** (connected, with at least one writable space).
- Strictly **non-PHI engineering projects/spaces**. By default, ClinGate restricts Confluence reads to explicitly bound non-PHI space(s) or `LINKED_PAGES_ONLY` — never enumerating arbitrary site-wide spaces. The built-in seeder uses **100% synthetic sample data** and preserves all existing project snapshots and ledgers.

---

## Fast-Track Verification (Under 4 Minutes — Clean Path to Green)

### Step 1: Seed & Inspect the 3 Class-C Blockers for `CardioPulse-v2.4.0-RC2`
1. Open any Jira project where ClinGate is installed and click **ClinGate Release Gate** in the project sidebar.
2. Click **`Seed CardioPulse v2.4 Demo`** in the top bar.
   - Pre-flights project & writable Confluence space permissions first (skipping read-only spaces), binds that engineering space to the project scope, and creates **3 synthetic Confluence docs** + **7 linked Jira issues** with **3 exact Class-C blockers**:
     1. **Hazard Drift on `[REQ-102]`**: Bolus upper bound increased (`10.0 → 12.5 mL/hr`) after ISO 14971 `HAZ-02` v1 approval.
     2. **Stale RC1 Verification + Old Spec Revision on `[VER-203]`**: `VER-201` and `VER-202` carry `CardioPulse-v2.4.0-RC2` `PASSED` evidence (`cardiopulse-fw-v2.4.0-rc2@e4f91b0`) bound to current spec revisions, while `VER-203` (`SVP-2.4-TC09`) only carries a historical **`CardioPulse-v2.4.0-RC1`** (`10.0 mL/hr`) pass — proving live that RC1 passes **cannot** certify RC2!
     3. **Open Safety CAPA `[CAPA-09]`**: Unresolved Class-C field safety notice.
3. Verify the **BLOCKED — NON-COMPLIANT** verdict anchored on those **3 Class-C blockers** (**68/100** before Teamwork Graph owner indexing, rising to **74/100** once all 3 seeded docs show live Graph owners — zero artificial Graph floor; verified by automated E2E service test `E2E-6`). Try **Focus Blocking Chain** and keyboard `Tab` + `Enter` on the SVG Topology.

### Step 2: Shortest Reproducible External MCP + Multi-Product Check
1. **Atlassian MCP (`rovo:mcp`) — External IDE Verification**:
   - In **Atlassian Administration → Apps → Sites → [your site] → Connected apps**, enable **ClinGate Compliance MCP**.
   - In Cursor, Claude Code, Antigravity, or VS Code MCP, register `https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3` and complete OAuth 2.1 login selecting your site.
   - Invoke `inspect-issue-guardrails(issueKey: "<YOUR-REQ-102-KEY>", releaseVersion: "CardioPulse-v2.4.0-RC2")`.
   - Confirm the live JSON response matches Jira/Confluence exactly: `safetyClass: "Class-C"`, exact invalidated Confluence `pageId` & `versionNumber`, and `STALE_RELEASE` / `UNVERIFIED_REQUIREMENT` blocking reason.
2. **Jira Issue Panel & Confluence Radar**:
   - Click **`[REQ-102]`** → **Open Source Record in Atlassian** and expand **ClinGate IEC 62304 Guardrail**. (An unrelated non-clinical ticket cleanly shows `OUT OF CLINICAL SCOPE`.)
   - Open the linked **ISO 14971 Hazard Analysis** Confluence page and click **ClinGate Traceability Radar** beneath the title to see reverse Jira traceability and Teamwork Graph provenance.

### Step 3: Remediate All 3 Blockers with Explicit Human Decisions (UI, Rovo, or MCP)
Resolve the 3 blockers in the Cockpit Action Queue (each modal shows **Fill Demo Sample** *only* on active synthetic demo items — never on real engineering tickets — or enter your own values):
1. **Record ISO 14971 Review on `[REQ-102]`**: Select `ACCEPTABLE` (selecting `MITIGATION_REQUIRED` or `NEEDS_REVIEW` keeps drift open!) — appends a review table including the requirement's content revision hash to Confluence, comments on Jira, and updates KVS.
2. **Log Verification Evidence on `[VER-203]`**: Enter protocol `SVP-2.4-TC09`, outcome `PASSED`, releaseVersion `CardioPulse-v2.4.0-RC2`, buildRef `cardiopulse-fw-v2.4.0-rc2@e4f91b0`, traceable `evidenceRef` (≥ 4 chars), and notes (plus optional Jira Done transition). Automatically captures `[REQ-102]`'s exact content revision hash!
3. **Record CAPA Mitigation on `[CAPA-09]`**: Document human mitigation and transition the ticket to Done in Jira (reopening it in Jira re-blocks immediately with zero grace window!).
- **Rovo Chat (`ClinGate Trace Assistant`)**: Ask *"Audit project `<YOUR-PROJECT-KEY>` for release CardioPulse-v2.4.0-RC2"* to verify Rovo returns the identical score, `scanCoverage` (including Jira, Confluence, and KVS ledger completeness), `teamworkGraphMetrics`, and `canCertify`. (Asking Rovo to archive without specifying `releaseVersion` causes it to prompt you for the explicit release label.)

### Step 4: Inspect Teamwork Graph Sampling, Optional Build Lock & Verify Schema v3.1 SHA-256 Snapshot
1. Open **Teamwork Graph & Atlassian MCP** to inspect live `asUser().requestTeamworkGraph()` queries (`ClinGate_Heartbeat`, `ClinGate_UserWorkItems`, `ClinGate_PageOwners`, `ClinGate_PageContributors`, `ClinGate_LinkedExternalPRs`), sampling transparency (`Sampled X/Y docs`), and honest Graph ownership scoring (`SOP 4/4 · Graph Owners 0–6/6`).
2. *(Optional)* Enter `cardiopulse-fw-v2.4.0-rc2@e4f91b0` in the top **Lock Build SHA** input and click **Audit Now** to enforce build-level immutability across all protocols under `RC2`.
3. With all 3 blockers cleared (**94/100** without Graph owners up to **100/100** with owners · **CLEARED FOR HUMAN SIGN-OFF**), click **`Archive Release Snapshot`**.
4. In **SHA-256 Audit Vault**, click **`Recompute & Verify SHA-256`** and **`Inspect Evidence Snapshot`** to verify all three independent checks (`Payload Hash: MATCH`, `Raw Evidence: PRESENT`, `Evidence Fingerprint: MATCH`) covering every requirement, revision hash, per-requirement hazard control link, Confluence version, verification release/build/evidenceRef, and CAPA closure state!

---

## Step 5 (Optional Adversarial Checks — After Archiving)
1. **Substantive Spec Edit Invalidates Prior Verification & Hazard Review**:
   - Edit `[REQ-101]`'s Jira summary/description (e.g., change `< 150ms` to `< 120ms`) and click **Audit Now** — ClinGate **immediately blocks** with BOTH `HAZARD_DRIFT` and `UNVERIFIED_REQUIREMENT` (`STALE_REQ_REVISION`, zero 5-minute window!), and even re-reviewing the Hazard doc alone leaves release blocked until `[VER-201]` is re-verified against the new spec!
2. **Newer `FAILED` Overrides `RC2 PASSED`**:
   - Click **`[VER-201]`** → **Log Verification Evidence** → enter `SVP-2.4-TC01`, outcome **`FAILED`**, releaseVersion **`CardioPulse-v2.4.0-RC2`**, buildRef `cardiopulse-fw-v2.4.0-rc2@regtest`, evidenceRef `HIL-run-999`, and notes → watch the gate drop to **`BLOCKED`** immediately.
   - **Recover back to green**: Log a newer **`PASSED`** record on `[VER-201]` for `SVP-2.4-TC01` and `CardioPulse-v2.4.0-RC2` (with fresh buildRef, `evidenceRef`, and notes).
