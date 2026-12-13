import {
  getProjectDetails,
  createIssue,
  linkIssues,
  addRemoteLinkToIssue,
  transitionIssueToDone
} from './jiraClient.js';
import {
  listConfluenceSpaces,
  createConfluencePage
} from './confluenceClient.js';
import {
  setDemoState,
  setUserActiveProjectMeta,
  saveVerificationRecord,
  saveHazardBaseline,
  getProjectConfig,
  setProjectConfig
} from './kvsStore.js';
import { computeRequirementRevisionHash } from '../engine/complianceEngine.js';

export const DEMO_TARGET_RELEASE = 'CardioPulse-v2.4.0-RC2';
export const DEMO_TARGET_BUILD = 'cardiopulse-fw-v2.4.0-rc2@e4f91b0';

/**
 * Seeds a synthetic, zero-PHI Medical Device Software (CardioPulse v2.4) clinical release scenario
 * into the user's Jira project & Confluence space WITHOUT wiping existing project certificates or ledgers.
 * - Pre-flights Jira project & writable Confluence space access (skipping read-only spaces) BEFORE writing KVS.
 * - Binds the chosen engineering Confluence space in project config to enforce strict non-PHI space scoping.
 * - Binds every seeded verification record to exact requirementRevisions + releaseVersion + unified RC2 buildRef.
 * - Seeds VER-203 with historical RC1 PASSED evidence (and historical 10.0 mL/hr revision) so ClinGate
 *   immediately demonstrates live why RC1 passes cannot certify RC2 after the 10.0 -> 12.5 mL/hr change.
 * - Records initial ACCEPTABLE baselines for REQ-101 & REQ-103 (with exact requirement revision hashes) while
 *   leaving REQ-102 intentionally drifted -> yields exact 3 Class-C blockers (68/100 before Graph owners, 74/100 with owners).
 */
export async function seedCardioPulseDemo({
  projectKey,
  siteUrl = '',
  accountId = null,
  userDisplayName = 'Clinical QA Lead',
  deps = {}
}) {
  const _getProjectDetails = deps.getProjectDetails || getProjectDetails;
  const _listConfluenceSpaces = deps.listConfluenceSpaces || listConfluenceSpaces;
  const _createConfluencePage = deps.createConfluencePage || createConfluencePage;
  const _createIssue = deps.createIssue || createIssue;
  const _linkIssues = deps.linkIssues || linkIssues;
  const _addRemoteLinkToIssue = deps.addRemoteLinkToIssue || addRemoteLinkToIssue;
  const _transitionIssueToDone = deps.transitionIssueToDone || transitionIssueToDone;
  const _saveVerificationRecord = deps.saveVerificationRecord || saveVerificationRecord;
  const _saveHazardBaseline = deps.saveHazardBaseline || saveHazardBaseline;
  const _setDemoState = deps.setDemoState || setDemoState;
  const _setUserActiveProjectMeta = deps.setUserActiveProjectMeta || setUserActiveProjectMeta;
  const _getProjectConfig = deps.getProjectConfig || getProjectConfig;
  const _setProjectConfig = deps.setProjectConfig || setProjectConfig;

  // 1. Pre-flight: verify Jira project & Confluence spaces exist BEFORE touching any KVS keys
  const [projectDetails, spaces] = await Promise.all([
    _getProjectDetails(projectKey),
    _listConfluenceSpaces()
  ]);

  if (!projectDetails) {
    throw new Error(`Jira project "${projectKey}" could not be read. Verify project key and permissions.`);
  }

  const candidateSpaces = [
    ...spaces.filter((s) => s.type === 'global' && s.status === 'current'),
    ...spaces.filter((s) => s.type !== 'global' && s.status === 'current'),
    ...spaces.filter((s) => s.status !== 'current')
  ];

  if (candidateSpaces.length === 0) {
    throw new Error(
      'No writable Confluence space found on this site. Please create at least one Confluence space before seeding the CardioPulse demo.'
    );
  }

  const now = new Date();
  const batchId = `${now.toISOString().slice(11, 19).replace(/:/g, '')}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;

  // 2. Probe writable space by creating the first synthetic ISO 14971 Hazard Analysis document
  let targetSpace = null;
  let hazardPage = null;
  let lastSpaceErr = null;

  for (const space of candidateSpaces) {
    try {
      hazardPage = await _createConfluencePage({
        spaceId: space.id,
        title: `[ClinGate ${batchId}] ISO 14971 Hazard Analysis — CardioPulse v2.4 (HAZ-01..03)`,
        storageHtml: `
      <p><strong>Synthetic Demo Dataset (Batch ${batchId}):</strong> CardioPulse™ Class-C ECG Telemetry &amp; Closed-Loop Infusion Controller (Firmware v2.4.0)</p>
      <p><strong>Regulatory Scope:</strong> ISO 14971:2019, IEC 62304:2006+AMD1:2015 &amp; FDA QMSR (21 CFR 820 / ISO 13485) — Synthetic Non-PHI Engineering Design Controls Only</p>
      <h2>Hazard Control Matrix</h2>
      <table>
        <thead>
          <tr><th>Hazard ID</th><th>Hazardous Situation</th><th>IEC 62304 Class</th><th>Risk Control Measure</th><th>Linked Requirement</th></tr>
        </thead>
        <tbody>
          <tr><td><strong>HAZ-01</strong></td><td>Delayed Ventricular Arrhythmia Alarm (&gt; 150ms)</td><td>Class-C</td><td>Real-time DMA interrupt prioritization + hardware watchdog alarm fallback</td><td>REQ-101</td></tr>
          <tr><td><strong>HAZ-02</strong></td><td>Closed-Loop Bolus Over-Infusion above 10.0 mL/hr baseline</td><td>Class-C</td><td>Dual-channel firmware bolus rate clamp (currently baselined at 10.0 mL/hr — requires re-review if upper bound increases!)</td><td>REQ-102</td></tr>
          <tr><td><strong>HAZ-03</strong></td><td>Corrupted BLE Telemetry Frame Causing False Display</td><td>Class-B</td><td>IEEE CRC-32 frame validation with silent drop &amp; re-transmit counter</td><td>REQ-103</td></tr>
        </tbody>
      </table>
    `
      });
      targetSpace = space;
      break;
    } catch (err) {
      lastSpaceErr = err;
    }
  }

  if (!targetSpace || !hazardPage) {
    throw (
      lastSpaceErr ||
      new Error('Unable to create Confluence design control pages in any available space (check Confluence write permissions).')
    );
  }

  const svpPage = await _createConfluencePage({
    spaceId: targetSpace.id,
    title: `[ClinGate ${batchId}] IEC 62304 Software Verification Protocol — CardioPulse v2.4 (SVP-2.4)`,
    storageHtml: `
      <p><strong>Protocol ID:</strong> SVP-2.4 (Synthetic Demo Batch ${batchId}) | <strong>Standard:</strong> IEC 62304 §5.7 Software Verification</p>
      <ul>
        <li><strong>SVP-2.4-TC01 (REQ-101):</strong> Hardware-in-the-Loop (HIL) simulated ventricular tachycardia injection — alarm latency must remain &lt; 150ms across 10,000 cycles (RC2 PASSED).</li>
        <li><strong>SVP-2.4-TC04 (REQ-103):</strong> Automated BLE 5.3 fuzz harness injecting single- and multi-bit flips — 100% CRC-32 rejection verified (RC2 PASSED).</li>
        <li><strong>SVP-2.4-TC09 (REQ-102):</strong> Closed-loop bolus safety boundary test at 12.5 mL/hr fault injection — <em>ONLY RC1 PASSED (10.0 mL/hr); RC2 RE-VERIFICATION REQUIRED</em>.</li>
      </ul>
    `
  });

  const sopPage = await _createConfluencePage({
    spaceId: targetSpace.id,
    title: `[ClinGate ${batchId}] Clinical Release SOP & Class-C Change Control Policy (SOP-014)`,
    storageHtml: `
      <p><strong>Document ID:</strong> SOP-014 | <strong>FDA QMSR (21 CFR 820 / ISO 13485 Design Controls; legacy §820.30)</strong></p>
      <p>No Class-C firmware release may exit human design review until:</p>
      <ol>
        <li>100% of Class-C requirements trace to an up-to-date ISO 14971 Hazard Analysis with an explicit human ACCEPTABLE decision matching current requirement content revision (zero Hazard Drift).</li>
        <li>100% of required verification protocols record current PASSED objective evidence bound to the target releaseVersion, build SHA, traceable evidenceRef, and current requirement content revision.</li>
        <li>All open or reopened Class-C safety CAPAs contain verified containment and are confirmed closed (Done) in Jira.</li>
        <li>An independently recomputable SHA-256 Release Readiness Snapshot is archived for human sign-off.</li>
      </ol>
    `
  });

  const hazardUrl = siteUrl
    ? `${siteUrl}/wiki${hazardPage._links?.webui || `/pages/${hazardPage.id}`}`
    : `https://atlassian.net/wiki/pages/${hazardPage.id}`;
  const svpUrl = siteUrl
    ? `${siteUrl}/wiki${svpPage._links?.webui || `/pages/${svpPage.id}`}`
    : `https://atlassian.net/wiki/pages/${svpPage.id}`;

  // 3. Create 7 synthetic Jira Issues in the target project
  const req101Summary = '[REQ-101] Real-Time Ventricular Arrhythmia Alarm Latency < 150ms';
  const req101Desc = `Synthetic Demo Batch: ${batchId}\nIEC 62304 Safety Class: Class-C (Life-Sustaining)\nLinked Hazard Control: HAZ-01 (Confluence pageId:${hazardPage.id})\nVerification Protocol: SVP-2.4-TC01\n\nFirmware interrupt pipeline shall trigger audible and central-station arrhythmia alerts within 150ms of QRS detection threshold crossing.`;
  const req101 = await _createIssue({
    projectKey,
    projectDetails,
    summary: req101Summary,
    descriptionText: req101Desc,
    labels: ['iec-62304', 'class-c', 'clingate-demo', 'haz-01']
  });

  const req102Summary = '[REQ-102] Closed-Loop Bolus Rate Limiter Firmware Upper Bound (12.5 mL/hr)';
  const req102Desc = `Synthetic Demo Batch: ${batchId}\nIEC 62304 Safety Class: Class-C (Life-Sustaining)\nLinked Hazard Control: HAZ-02 (Confluence pageId:${hazardPage.id})\nVerification Protocol: SVP-2.4-TC09\n\nDESIGN CHANGE NOTICE: Clinical firmware upper bolus rate clamp was raised from 10.0 mL/hr to 12.5 mL/hr for ${DEMO_TARGET_RELEASE}. Requires ISO 14971 HAZ-02 re-assessment and fresh RC2 HIL safety boundary verification before release!`;
  const req102 = await _createIssue({
    projectKey,
    projectDetails,
    summary: req102Summary,
    descriptionText: req102Desc,
    labels: ['iec-62304', 'class-c', 'clingate-demo', 'haz-02', 'hazard-drift']
  });

  const req103Summary = '[REQ-103] BLE 5.3 Telemetry Frame CRC-32 Integrity Check';
  const req103Desc = `Synthetic Demo Batch: ${batchId}\nIEC 62304 Safety Class: Class-B (Non-Serious Injury Possible)\nLinked Hazard Control: HAZ-03 (Confluence pageId:${hazardPage.id})\nVerification Protocol: SVP-2.4-TC04\n\nAll wireless ECG telemetry packets shall validate IEEE 802.3 CRC-32 checksum prior to waveform buffer ingestion.`;
  const req103 = await _createIssue({
    projectKey,
    projectDetails,
    summary: req103Summary,
    descriptionText: req103Desc,
    labels: ['iec-62304', 'class-b', 'clingate-demo', 'haz-03']
  });

  const ver201 = await _createIssue({
    projectKey,
    projectDetails,
    summary: `[VER-201] HIL Bench Verification — Arrhythmia Alarm Latency (${req101.key})`,
    descriptionText: `Synthetic Demo Batch: ${batchId}\nVerification for ${req101.key} ([REQ-101])\nProtocol: SVP-2.4-TC01 (pageId:${svpPage.id})\nTarget Release: ${DEMO_TARGET_RELEASE}\nResult: 10,000/10,000 cycles passed with p99 latency = 112ms (< 150ms limit).`,
    labels: ['verification', 'class-c', 'clingate-demo', 'hil-test']
  });

  const ver202 = await _createIssue({
    projectKey,
    projectDetails,
    summary: `[VER-202] Automated Fuzz & Boundary Test — BLE CRC-32 (${req103.key})`,
    descriptionText: `Synthetic Demo Batch: ${batchId}\nVerification for ${req103.key} ([REQ-103])\nProtocol: SVP-2.4-TC04 (pageId:${svpPage.id})\nTarget Release: ${DEMO_TARGET_RELEASE}\nResult: 50,000 corrupted packets rejected with 0 false acceptances.`,
    labels: ['verification', 'class-b', 'clingate-demo']
  });

  const ver203 = await _createIssue({
    projectKey,
    projectDetails,
    summary: `[VER-203] Safety Boundary Verification — Bolus Rate Limiter (${req102.key})`,
    descriptionText: `Synthetic Demo Batch: ${batchId}\nVerification for ${req102.key} ([REQ-102])\nProtocol: SVP-2.4-TC09 (pageId:${svpPage.id})\nStatus: RC1 PASSED ONLY (10.0 mL/hr) — Must execute fresh 12.5 mL/hr fault-injection HIL test suite and record objective ${DEMO_TARGET_RELEASE} evidence prior to release.`,
    labels: ['verification', 'class-c', 'clingate-demo', 'hil-test']
  });

  const capa09 = await _createIssue({
    projectKey,
    projectDetails,
    summary: '[CAPA-09] Field Safety Notice — Bradycardia Low-Pass Filter Edge Case',
    descriptionText: `Synthetic Demo Batch: ${batchId}\nIEC 62304 Safety Class: Class-C\nFDA QMSR / ISO 13485 CAPA Reference: CAPA-2026-009 (legacy 21 CFR 820.100)\n\nPost-market bench surveillance identified rare false-negative bradycardia suppression at 38 BPM under 60Hz electrocautery interference. Requires verified firmware notch-filter mitigation and Jira closure before ${DEMO_TARGET_RELEASE} shipment.`,
    issueTypeName: 'Bug',
    labels: ['capa', 'class-c', 'clingate-demo', 'safety-defect']
  });

  // 4. Create native Jira Issue Links & Remote Links to Confluence
  await Promise.allSettled([
    _linkIssues(ver201.key, req101.key),
    _linkIssues(ver202.key, req103.key),
    _linkIssues(ver203.key, req102.key),
    _addRemoteLinkToIssue(req101.key, { url: hazardUrl, title: 'ISO 14971 Hazard Analysis (HAZ-01)' }),
    _addRemoteLinkToIssue(req102.key, { url: hazardUrl, title: 'ISO 14971 Hazard Analysis (HAZ-02)' }),
    _addRemoteLinkToIssue(req103.key, { url: hazardUrl, title: 'ISO 14971 Hazard Analysis (HAZ-03)' }),
    _addRemoteLinkToIssue(ver201.key, { url: svpUrl, title: 'Verification Protocol SVP-2.4' }),
    _addRemoteLinkToIssue(ver203.key, { url: svpUrl, title: 'Verification Protocol SVP-2.4' }),
    _transitionIssueToDone(ver201.key),
    _transitionIssueToDone(ver202.key)
  ]);

  // 5. Compute exact content revision hashes for REQ-101 & REQ-103 (Note: textToAdf trims paragraphs joined by \n\n -> extractTextFromAdf joins paragraphs by \n)
  const normalizeAdfText = (t) =>
    String(t || '')
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
      .join('\n');

  const req101Rev = computeRequirementRevisionHash(req101Summary, normalizeAdfText(req101Desc));
  const req103Rev = computeRequirementRevisionHash(req103Summary, normalizeAdfText(req103Desc));
  const req102HistoricalRc1Rev = computeRequirementRevisionHash(
    '[REQ-102] Closed-Loop Bolus Rate Limiter Firmware Upper Bound (10.0 mL/hr)',
    'Historical RC1 10.0 mL/hr baseline prior to 12.5 mL/hr firmware change.'
  );

  const baseTime = Date.now();

  // Save initial ACCEPTABLE hazard baselines for REQ-101 & REQ-103 (REQ-102 intentionally left drifted!)
  await _saveHazardBaseline(projectKey, `${req101.key}::${String(hazardPage.id)}`, {
    status: 'SYNCHRONIZED',
    determination: 'ACCEPTABLE',
    pageId: String(hazardPage.id),
    requirementKey: req101.key,
    reviewedRequirementRevision: req101Rev,
    reviewedAt: new Date(baseTime).toISOString(),
    reviewedBy: userDisplayName,
    newVersion: 1,
    rationale: '[Synthetic Demo Baseline] Initial ISO 14971 HAZ-01 baseline synchronized for CardioPulse v2.4.'
  });

  await _saveHazardBaseline(projectKey, `${req103.key}::${String(hazardPage.id)}`, {
    status: 'SYNCHRONIZED',
    determination: 'ACCEPTABLE',
    pageId: String(hazardPage.id),
    requirementKey: req103.key,
    reviewedRequirementRevision: req103Rev,
    reviewedAt: new Date(baseTime).toISOString(),
    reviewedBy: userDisplayName,
    newVersion: 1,
    rationale: '[Synthetic Demo Baseline] Initial ISO 14971 HAZ-03 baseline synchronized for CardioPulse v2.4.'
  });

  // Record synthetic verification records sequentially bound to exact requirementRevisions + unified RC2 build SHA
  await _saveVerificationRecord(projectKey, ver201.key, {
    protocolId: 'SVP-2.4-TC01',
    outcome: 'PASSED',
    releaseVersion: DEMO_TARGET_RELEASE,
    buildRef: DEMO_TARGET_BUILD,
    evidenceRef: `DEMO-SYNTHETIC://batch-${batchId}/SVP-2.4-TC01`,
    requirementRevisions: { [req101.key]: req101Rev },
    verifiedRequirementKeys: [req101.key],
    notes: '[Synthetic Demo Evidence] 10,000 HIL cycles completed on RC2. Max latency 118ms (p99 112ms), threshold < 150ms.',
    recordedBy: userDisplayName,
    recordedAt: new Date(baseTime - 2 * 3600000).toISOString(),
    syntheticDemo: true
  });

  await _saveVerificationRecord(projectKey, ver202.key, {
    protocolId: 'SVP-2.4-TC04',
    outcome: 'PASSED',
    releaseVersion: DEMO_TARGET_RELEASE,
    buildRef: DEMO_TARGET_BUILD,
    evidenceRef: `DEMO-SYNTHETIC://batch-${batchId}/SVP-2.4-TC04`,
    requirementRevisions: { [req103.key]: req103Rev },
    verifiedRequirementKeys: [req103.key],
    notes: '[Synthetic Demo Evidence] 50,000 mutated BLE frames tested on RC2; 100.0% CRC-32 rejection accuracy.',
    recordedBy: userDisplayName,
    recordedAt: new Date(baseTime - 1 * 3600000).toISOString(),
    syntheticDemo: true
  });

  await _saveVerificationRecord(projectKey, ver203.key, {
    protocolId: 'SVP-2.4-TC09',
    outcome: 'PASSED',
    releaseVersion: 'CardioPulse-v2.4.0-RC1',
    buildRef: 'cardiopulse-fw-v2.4.0-rc1@71b2d0a',
    evidenceRef: `DEMO-SYNTHETIC://batch-${batchId}/SVP-2.4-TC09-rc1`,
    requirementRevisions: { [req102.key]: req102HistoricalRc1Rev },
    verifiedRequirementKeys: [req102.key],
    notes: '[Synthetic Demo Evidence] Historical RC1 bolus boundary pass at 10.0 mL/hr prior to RC2 12.5 mL/hr change — superseded for RC2.',
    recordedBy: userDisplayName,
    recordedAt: new Date(baseTime - 36 * 3600000).toISOString(),
    syntheticDemo: true
  });

  // 6. Save isolated Demo Batch pointer & bind engineering Confluence space ONLY after all creations succeed
  const driftKey = `${req102.key}::${hazardPage.id}`;
  const demoState = {
    batchId,
    seededAt: new Date().toISOString(),
    releaseVersion: DEMO_TARGET_RELEASE,
    recommendedBuildRef: DEMO_TARGET_BUILD,
    spaceId: String(targetSpace.id),
    spaceName: targetSpace.name,
    confluencePages: {
      hazardPageId: String(hazardPage.id),
      svpPageId: String(svpPage.id),
      sopPageId: String(sopPage.id)
    },
    issues: {
      req101: req101.key,
      req102: req102.key,
      req103: req103.key,
      ver201: ver201.key,
      ver202: ver202.key,
      ver203: ver203.key,
      capa09: capa09.key
    },
    issueToPageMap: {
      [req101.key]: [String(hazardPage.id), String(svpPage.id)],
      [req102.key]: [String(hazardPage.id), String(svpPage.id)],
      [req103.key]: [String(hazardPage.id), String(svpPage.id)]
    },
    reqToVerMap: {
      [req101.key]: [ver201.key],
      [req102.key]: [ver203.key],
      [req103.key]: [ver202.key]
    },
    seededDrifts: {
      [driftKey]: {
        driftHours: 38,
        syntheticInjected: true,
        reason: `[Synthetic Demo Drift] ${req102.key} raised closed-loop bolus upper bound from 10.0 mL/hr to 12.5 mL/hr (simulated 38h after ISO 14971 HAZ-02 baseline approval). Human hazard review required before release.`
      }
    }
  };

  const existingConfig = (await _getProjectConfig(projectKey)) || {};
  const nextAllowedSpaces = [
    ...new Set([...(existingConfig.allowedSpaceIds || []), String(targetSpace.id)])
  ];
  await _setProjectConfig(projectKey, {
    ...existingConfig,
    allowedSpaceIds: nextAllowedSpaces,
    allowedSpaceNames: {
      ...(existingConfig.allowedSpaceNames || {}),
      [String(targetSpace.id)]: targetSpace.name || String(targetSpace.id)
    }
  });

  await _setDemoState(projectKey, demoState);
  await _setUserActiveProjectMeta(accountId, {
    projectKey,
    spaceId: String(targetSpace.id),
    siteUrl
  });

  return demoState;
}
