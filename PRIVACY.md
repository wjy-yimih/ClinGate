# ClinGate Privacy Policy

**Last Updated:** December 11, 2026  
**Publisher:** ClinGate Studio  
**Contact:** hanpeichen126@gmail.com

## 1. Zero-Egress, 100% Native Atlassian Forge Architecture
ClinGate is built natively on **Atlassian Forge** (`Runs on Atlassian` eligible). All application logic, Custom UI assets, fonts, and compliance ledgers run exclusively within Atlassian Cloud infrastructure. ClinGate sends **zero data to external third-party servers**.

## 2. Zero Patient Health Information (Zero PHI)
ClinGate is designed strictly for **Medical Device Software Engineering Design Controls** (IEC 62304, ISO 14971, FDA 21 CFR 820.30). ClinGate does **not** collect, ingest, process, or store Protected Health Information (PHI), medical records, or patient-identifiable data.

## 3. Data Accessed & Stored Inside Your Atlassian Site
Using user-authorized scopes (`asUser()`), ClinGate accesses only the Jira issues, Confluence design-control pages, and Atlassian Teamwork Graph relationships that the signed-in user already has permission to view.

ClinGate persists the following project design-control metadata inside Atlassian's tenant-isolated **Forge Key-Value Storage (`@forge/kvs`)**:
- Verification protocol evidence records (protocol ID, pass/fail status, build reference, notes, timestamp)
- ISO 14971 document re-baseline timestamps and rationale
- Safety CAPA mitigation summaries
- Deterministic SHA-256 Clinical Release Certificates

No data is copied outside Atlassian Cloud, sold, or shared with third parties.

## 4. Data Retention & Deletion
All stored records reside inside your site's isolated Forge storage namespace and are automatically removed if the app is uninstalled or when project demo data is reset.

## 5. Contact
For privacy or security questions, contact: **hanpeichen126@gmail.com**.
