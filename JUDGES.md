# ClinGate — Judge Verification Guide (Codegeist 2026)

Thank you for evaluating **ClinGate** (*Apps for Specialized Industries — Medical Device Software*)!  
ClinGate is a **100% native Atlassian Forge** (`Runs on Atlassian` eligible) human-in-the-loop medical device software traceability and release readiness assistant.

- **Official Atlassian Installation Link (Jira + Confluence)**: [Install ClinGate onto any Atlassian Cloud site](https://developer.atlassian.com/console/install/b5f08bae-171c-420e-b744-4ed9d099f9f3?signature=AYABeLsTfUXqikblJpxi7T3dhowAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBdkkhkysg39c3wdi48pFqeAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDCCNwvHlkDMI6iPGmgIBEIA7u%2BCsLcJR6MbjgA1EsbKR%2BF9SKlO3klnMfLte5KBFpzATuaShxgl3O01uL3FbScp5xso2sZ6MfWC56d0AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGSwTLnKQfsk9PP2sQ9QRgeAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM6cW9VM9%2Buma5L4cIAgEQgDsVJbbwedJlfOMGMtaWPFPICjdSEeiqqVAfUY77uE4enbEnB3p8Lo%2FgkGRDQTo75IrGX9fv3apVWb3L9gAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbpfBG%2BoK%2BWBWw6mW3XNUrMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxzjXovatl14JHynIQCARCAO%2BAlRIi4YPqO2JH7%2BdNfk8nyJWh7FXrPCOMhPxqN4OSuGKlvHvSv0n0j97dIAv0zlSKC0oupcH3eBc5EAgAAAAAMAAAQAAAAAAAAAAAAAAAAAH0oPdByGR6tlW7wi59vHtj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJlL%2B8SjOWFEARRSj1JgiwI%2BoS2L1twN8gJyExsUDPH4hPDFwCAA%2BRufzf8GPpuaOe1gPP5YxVezqZiYXn1XIf%2F8WI%3D&product=jira&product=confluence)
- **Official Forge MCP Endpoint**: `https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3`
- **Public Source Repository (MIT License)**: https://github.com/wjy-yimih/ClinGate

## Prerequisites
- An Atlassian Cloud site with **Jira** and **Confluence** installed (at least one writable Confluence space).
- Strictly non-PHI engineering projects/spaces. By default, ClinGate restricts Confluence reads to explicitly bound non-PHI space(s) or linked pages only — never enumerating arbitrary site-wide spaces. The built-in seeder uses **100% synthetic sample data** and preserves all existing project snapshots and ledgers.

---

## Fast-Track Verification (Under 4 Minutes — Clean Path to Green)

### Step 1: Seed & Inspect the Blocked `CardioPulse-v2.4.0-RC2` Gate
1. Open any Jira project where ClinGate is installed and click **ClinGate Release Gate** in the project sidebar.
2. Click **`Seed CardioPulse v2.4 Demo`** in the top bar.
   - Pre-flights project & writable Confluence space permissions first (skipping read-only spaces), binds that engineering space to the project scope, and creates **3 synthetic Confluence docs** + **7 linked Jira issues** with **3 intentional Class-C blockers**:
     1. **Hazard Drift on `[REQ-102]`**: Bolus upper bound increased (`10.0 → 12.5 mL/hr`) after ISO 14971 `HAZ-02` v1 approval.
     2. **Stale RC1 Verification on `[VER-203]`**: `VER-201` and `VER-202` already carry `CardioPulse-v2.4.0-RC2` `PASSED` evidence, while `VER-203` (`SVP-2.4-TC09`) only carries a historical **`CardioPulse-v2.4.0-RC1`** `PASSED` record — proving out of the box that RC1 passes **cannot** certify RC2!
     3. **Open Safety CAPA `[CAPA-09]`**: Unresolved Class-C field safety notice.
3. Observe the **BLOCKED — NON-COMPLIANT** verdict (**70/100** before Teamwork Graph owners index, rising up to **76/100** once all 3 docs show live Teamwork Graph owners — zero artificial Graph floor), the **Interactive 4-Column SVG Traceability Topology** (try **Focus Blocking Chain** and keyboard `Tab` + `Enter`), and the **Release Gate Action Queue**.

### Step 2: Experience Multi-Product Context (Jira Issue Panel + Confluence Radar)
1. Click the **`[REQ-102]`** node in the Topology Graph and click **Open Source Record in Atlassian**.
2. Expand **ClinGate IEC 62304 Guardrail** inside the Jira issue to see its Class-C clauses, drift alert, and `STALE_RELEASE` verification status. (Opening an unrelated non-clinical Jira issue cleanly shows `OUT OF CLINICAL SCOPE`.)
3. Open the linked **ISO 14971 Hazard Analysis** Confluence page and click **ClinGate Traceability Radar** beneath the title to see reverse Jira traceability and Teamwork Graph document provenance.

### Step 3: Remediate All 3 Blockers with Explicit Human Decisions (UI, Rovo, or MCP)
Resolve the 3 blockers in the Cockpit Action Queue (each modal shows **Fill Demo Sample** *only* for active synthetic demo items — never on real engineering tickets — or type your own values):
1. **Record ISO 14971 Review on `[REQ-102]`**: Select `ACCEPTABLE` (selecting `MITIGATION_REQUIRED` or `NEEDS_REVIEW` intentionally keeps drift open!) — appends a structured review table to Confluence (also read back directly by Confluence Radar across products), comments on Jira, and updates KVS.
2. **Log Verification Evidence on `[VER-203]`**: Enter protocol `SVP-2.4-TC09`, outcome `PASSED`, releaseVersion `CardioPulse-v2.4.0-RC2`, buildRef, traceable `evidenceRef` (≥ 4 chars), and notes (plus optional Jira Done transition).
3. **Record CAPA Mitigation on `[CAPA-09]`**: Document human mitigation and transition the ticket to Done in Jira (reopening it in Jira re-blocks immediately with zero time window!).
- **Rovo Chat (`ClinGate Trace Assistant`)**: Ask *"Audit project `<YOUR-PROJECT-KEY>` for release CardioPulse-v2.4.0-RC2"* to see the identical deterministic score, `scanCoverage`, `confluenceScopeMode`, `teamworkGraphMetrics`, and `canCertify`.

### Step 4: Inspect Teamwork Graph, Atlassian MCP & Independently Verify Schema v3.0 SHA-256 Snapshot
1. Open **Teamwork Graph & Atlassian MCP** to inspect live `asUser().requestTeamworkGraph()` queries (`ClinGate_Heartbeat`, `ClinGate_UserWorkItems`, `ClinGate_PageOwners`, `ClinGate_PageContributors`, `ClinGate_LinkedExternalPRs`) with honest per-query badges (`LIVE (N)`, `LIVE (0)`, `403 DENIED`, `ERROR`) and honest Graph ownership scoring (`SOP 4/4 · Graph Owners 0–6/6`), plus the official Forge MCP URL (`https://mcp.atlassian.com/forge/b5f08bae-171c-420e-b744-4ed9d099f9f3`) and setup guide in `mcp-skill/SKILL.md`.
2. With all 3 blockers cleared (**94–100/100 · CLEARED FOR HUMAN SIGN-OFF** depending on live Graph owner indexing), click **`Archive Release Snapshot`**.
3. Open **SHA-256 Audit Vault** and click **`Recompute & Verify SHA-256`** and **`Inspect Evidence Snapshot`** to verify all three independent checks (`Payload Hash: MATCH`, `Raw Evidence: PRESENT`, `Evidence Fingerprint: MATCH`) covering every requirement, per-requirement hazard control link, Confluence page version, verification release/build/evidenceRef, and CAPA closure state!

---

## Step 5 (Optional Adversarial Check — After Archiving): Verify Newer `FAILED` Overrides `RC2 PASSED`
Want to test fail-closed regression blocking *after* you reach green?
1. Click **`[VER-201]`** in the Topology Graph → **Log Verification Evidence**.
2. Enter exact protocol **`SVP-2.4-TC01`**, outcome **`FAILED`**, releaseVersion **`CardioPulse-v2.4.0-RC2`**, buildRef `cardiopulse-fw-v2.4.0-rc2@regtest`, evidenceRef `HIL-run-999`, and notes explaining the simulated regression.
3. Observe ClinGate **immediately drop to `BLOCKED`** and disable **Archive Release Snapshot** even though `VER-201` is still `Done` in Jira and previously had an `RC2 PASSED` record!
4. **How to recover back to green**: Log a newer **`PASSED`** record on **`[VER-201]`** for the same protocol **`SVP-2.4-TC01`** and releaseVersion **`CardioPulse-v2.4.0-RC2`** with a fresh buildRef, `evidenceRef`, and notes — ClinGate immediately restores `CLEARED FOR HUMAN SIGN-OFF`.
