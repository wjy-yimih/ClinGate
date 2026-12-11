# ClinGate — 60-Second Judge Testing Guide (Codegeist 2026)

Thank you for evaluating **ClinGate** (*Apps for Specialized Industries — Medical Device Software*)!  
ClinGate is built **100% natively on Atlassian Forge** (zero external servers, zero external font/CDN egress, zero patient PHI).

- **Official Atlassian Installation Link (Jira + Confluence)**: [Install ClinGate onto any Atlassian Cloud site](https://developer.atlassian.com/console/install/b5f08bae-171c-420e-b744-4ed9d099f9f3?signature=AYABeLsTfUXqikblJpxi7T3dhowAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBdkkhkysg39c3wdi48pFqeAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDCCNwvHlkDMI6iPGmgIBEIA7u%2BCsLcJR6MbjgA1EsbKR%2BF9SKlO3klnMfLte5KBFpzATuaShxgl3O01uL3FbScp5xso2sZ6MfWC56d0AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGSwTLnKQfsk9PP2sQ9QRgeAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQM6cW9VM9%2Buma5L4cIAgEQgDsVJbbwedJlfOMGMtaWPFPICjdSEeiqqVAfUY77uE4enbEnB3p8Lo%2FgkGRDQTo75IrGX9fv3apVWb3L9gAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbpfBG%2BoK%2BWBWw6mW3XNUrMAAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAxzjXovatl14JHynIQCARCAO%2BAlRIi4YPqO2JH7%2BdNfk8nyJWh7FXrPCOMhPxqN4OSuGKlvHvSv0n0j97dIAv0zlSKC0oupcH3eBc5EAgAAAAAMAAAQAAAAAAAAAAAAAAAAAH0oPdByGR6tlW7wi59vHtj%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJlL%2B8SjOWFEARRSj1JgiwI%2BoS2L1twN8gJyExsUDPH4hPDFwCAA%2BRufzf8GPpuaOe1gPP5YxVezqZiYXn1XIf%2F8WI%3D&product=jira&product=confluence)
- **Public Source Repository**: https://github.com/wjy-yimih/ClinGate

---

## Fast-Track Verification (Under 3 Minutes)

### Step 1: Open the ClinGate Release Gate Cockpit in Jira
1. Navigate to any Jira project on the site where ClinGate is installed.
2. In the left project sidebar, click **ClinGate Release Gate**.
3. Click **`Seed CardioPulse v2.4 Demo`** in the top command bar.
   - Within ~5 seconds, ClinGate automatically populates your live Jira project and Confluence space with a realistic zero-PHI medical device release (**CardioPulse™ Class-C ECG & Infusion Firmware v2.4.0**):
     - **3 Confluence Design Control Docs**: ISO 14971 Hazard Analysis (`HAZ-01..03`), Verification Protocol (`SVP-2.4`), and Release SOP (`SOP-014`).
     - **7 Linked Jira Issues**: `REQ-101` (Class-C, compliant), `REQ-102` (Class-C, **intentional Hazard Drift + missing verification**), `REQ-103` (Class-B, compliant), `VER-201` & `VER-202` (PASSED), `VER-203` (**open verification blocker**), and `CAPA-09` (**open Class-C safety CAPA**).
4. Observe the live **BLOCKED — NON-COMPLIANT** verdict (**72/100**), the **Interactive 4-Column SVG Traceability Topology**, and the **3 Critical Class-C Blockers**.

### Step 2: Experience Multi-Product Context (Jira Issue Panel + Confluence Radar)
1. Click the **`REQ-102`** node in the Topology Graph and click **Open in Atlassian**.
2. Inside the Jira issue view, open the **ClinGate IEC 62304 Guardrail** panel to see its Class-C clauses, hazard drift alert, and 1-click remediation controls right inside the ticket.
3. Click the linked **ISO 14971 Hazard Analysis** Confluence page and click **ClinGate Traceability Radar** beneath the page title to verify reverse Jira traceability, Teamwork Graph page owners, and drift alerts from inside Confluence.

### Step 3: Remediate via Cockpit UI OR ClinGate Rovo Agent (`rovo:agent` + `rovo:skill`)
You can resolve the 3 Class-C blockers either directly from the Cockpit Action Queue OR by chatting with **ClinGate Trace Assistant** in Rovo Chat:
- Prompt 1: *"Audit our current Jira project for IEC 62304 release readiness"*
- Prompt 2: *"Remediate the drifted Hazard Analysis document for REQ-102"* → Appends an audit-stamped ISO 14971 review table directly into Confluence!
- Prompt 3: *"Record PASSED HIL verification evidence for VER-203 under protocol SVP-2.4-TC09"* → Comments on Jira, transitions `VER-203` to Done, and updates Forge KVS!
- Resolve `CAPA-09` via the Cockpit **Record CAPA Mitigation** action.

### Step 4: Inspect Teamwork Graph & Atlassian MCP (`rovo:mcp`)
1. Open the **Teamwork Graph & Atlassian MCP** tab in the Cockpit to see the live `api.asUser().requestTeamworkGraph()` curated GraphQL telemetry (latency, status, page owners, contributors, user work items, external PRs) and the 5 tools exposed by `clingate-mcp`.
2. See `mcp-skill/SKILL.md` for the companion third-party IDE skill enabling Cursor / Claude Code / Antigravity to enforce Class-C clinical guardrails *before* writing firmware code.

### Step 5: Mint an Immutable SHA-256 Release Certificate
1. Once all 3 blockers are cleared, watch the Ship Confidence Score jump to **98–100/100 — CLEARED TO SHIP**.
2. Click **`Sign & Certify Release`** to compute the deterministic **SHA-256 audit hash**, archive it in Forge KVS (`SHA-256 Audit Vault` tab), and publish a complete **Design History File (DHF) Audit Report** straight to Confluence!
