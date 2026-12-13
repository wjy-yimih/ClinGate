import React, { useState, useEffect } from 'react';
import { X, ShieldCheck, FileWarning, ClipboardCheck, Lock, Sparkles } from 'lucide-react';

export default function RemediationModal({ modal, busy, isSyntheticDemoTarget = false, onClose, onSubmit }) {
  const [rationale, setRationale] = useState('');
  const [determination, setDetermination] = useState('NEEDS_REVIEW');
  const [protocolId, setProtocolId] = useState('');
  const [outcome, setOutcome] = useState('PASSED');
  const [buildRef, setBuildRef] = useState('');
  const [evidenceRef, setEvidenceRef] = useState('');
  const [notes, setNotes] = useState('');
  const [closeJiraIssue, setCloseJiraIssue] = useState(false);
  const [releaseVersion, setReleaseVersion] = useState('');
  const [targetBuildRef, setTargetBuildRef] = useState('');
  const [publishToConfluence, setPublishToConfluence] = useState(true);

  useEffect(() => {
    if (!modal) return;
    // Never auto-fabricate clinical test results or risk rationale on open
    setRationale('');
    setDetermination('NEEDS_REVIEW');
    setProtocolId('');
    setOutcome('PASSED');
    setBuildRef('');
    setEvidenceRef('');
    setNotes('');
    setCloseJiraIssue(false);
    setReleaseVersion(modal.releaseVersion || '');
    setTargetBuildRef(modal.targetBuildRef || '');
    setPublishToConfluence(true);
  }, [modal]);

  if (!modal) return null;

  const showDemoSampleBtn = Boolean(
    (isSyntheticDemoTarget || modal.isSyntheticDemoTarget) && modal.type !== 'cert'
  );

  const fillSyntheticDemoSample = () => {
    if (modal.type === 'drift') {
      setDetermination('ACCEPTABLE');
      setRationale(
        '[Synthetic Demo Review] ISO 14971 residual risk re-evaluated for 12.5 mL/hr closed-loop bolus upper bound. Dual-channel hardware watchdog and firmware clamps verified acceptable for CardioPulse v2.4 demo.'
      );
    } else if (modal.type === 'verify') {
      setProtocolId('SVP-2.4-TC09');
      setOutcome('PASSED');
      setReleaseVersion(modal.releaseVersion || 'CardioPulse-v2.4.0-RC2');
      setBuildRef('cardiopulse-fw-v2.4.0-rc2@e4f91b0');
      setEvidenceRef('DEMO-SYNTHETIC://hil-bench/SVP-2.4-TC09-rc2-run-42');
      setNotes(
        '[Synthetic Demo Evidence] RC2 HIL safety boundary test passed across fault-injection cycles at 12.5 mL/hr upper clamp with zero over-infusion excursions.'
      );
      setCloseJiraIssue(true);
    } else if (modal.type === 'capa') {
      setRationale(
        '[Synthetic Demo Mitigation] Verified 60Hz digital notch filter v2.4 patch resolves false-negative bradycardia suppression at 38 BPM under electrocautery bench simulation.'
      );
    }
  };

  const titles = {
    drift: { label: 'ISO 14971 Hazard Drift Review', Icon: FileWarning },
    verify: { label: 'Record IEC 62304 Verification Evidence', Icon: ClipboardCheck },
    capa: { label: 'FDA QMSR / ISO 13485 CAPA Mitigation', Icon: ShieldCheck },
    cert: { label: 'Archive SHA-256 Release Readiness Snapshot', Icon: Lock }
  };

  const { label, Icon } = titles[modal.type] || titles.drift;

  const canSubmit = (() => {
    if (busy) return false;
    if (modal.type === 'drift') return rationale.trim().length >= 12 && Boolean(determination);
    if (modal.type === 'verify') {
      return (
        protocolId.trim().length > 0 &&
        releaseVersion.trim().length > 0 &&
        buildRef.trim().length > 0 &&
        evidenceRef.trim().length >= 4 &&
        notes.trim().length >= 8
      );
    }
    if (modal.type === 'capa') return rationale.trim().length >= 12;
    if (modal.type === 'cert') return releaseVersion.trim().length > 0;
    return false;
  })();

  const handleConfirm = () => {
    if (!canSubmit) return;
    if (modal.type === 'drift') {
      onSubmit({
        type: 'drift',
        pageId: modal.pageId,
        requirementKey: modal.requirementKey,
        determination,
        rationale: rationale.trim()
      });
    } else if (modal.type === 'verify') {
      onSubmit({
        type: 'verify',
        issueKey: modal.issueKey,
        protocolId: protocolId.trim(),
        outcome,
        releaseVersion: releaseVersion.trim(),
        buildRef: buildRef.trim(),
        evidenceRef: evidenceRef.trim(),
        notes: notes.trim(),
        closeJiraIssue
      });
    } else if (modal.type === 'capa') {
      onSubmit({
        type: 'capa',
        issueKey: modal.issueKey,
        mitigationSummary: rationale.trim()
      });
    } else if (modal.type === 'cert') {
      onSubmit({
        type: 'cert',
        releaseVersion: releaseVersion.trim(),
        targetBuildRef: targetBuildRef.trim() || null,
        expectedSnapshotHash: modal.expectedSnapshotHash || null,
        publishToConfluence
      });
    }
  };

  return (
    <div className="cg-modal-backdrop" onClick={onClose}>
      <div className="cg-modal" onClick={(e) => e.stopPropagation()}>
        <div className="cg-modal-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 14 }}>
            <Icon size={17} color="#00d2a8" />
            {label}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 2 }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="cg-modal-body">
          {showDemoSampleBtn && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                padding: '8px 10px',
                borderRadius: 8,
                background: '#f0f9ff',
                border: '1px solid #bae6fd',
                fontSize: 11.5,
                color: '#0369a1'
              }}
            >
              <span>Synthetic demo item detected (isolated from real engineering releases):</span>
              <button
                type="button"
                className="cg-btn cg-btn-outline cg-btn-sm"
                onClick={fillSyntheticDemoSample}
              >
                <Sparkles size={12} /> Fill Demo Sample
              </button>
            </div>
          )}

          {modal.type === 'drift' && (
            <>
              <div style={{ fontSize: 12.5, color: '#43576f' }}>
                Appends an audit-stamped ISO 14971 Design Change Impact Review table to Confluence page{' '}
                <strong className="cg-mono">{modal.pageTitle || modal.pageId}</strong> and logs a comment on{' '}
                <strong className="cg-mono">{modal.requirementKey}</strong>. Only an explicit{' '}
                <strong>ACCEPTABLE</strong> human decision clears Hazard Drift.
              </div>
              <div className="cg-field">
                <label>Human Residual Risk Determination *</label>
                <select
                  className="cg-input cg-mono"
                  value={determination}
                  onChange={(e) => setDetermination(e.target.value)}
                >
                  <option value="NEEDS_REVIEW">NEEDS_REVIEW (Keeps drift open)</option>
                  <option value="MITIGATION_REQUIRED">MITIGATION_REQUIRED (Keeps release blocked)</option>
                  <option value="ACCEPTABLE">ACCEPTABLE (Clears Hazard Drift)</option>
                </select>
              </div>
              <div className="cg-field">
                <label>Human Clinical Engineering Rationale * (min 12 chars)</label>
                <textarea
                  className="cg-textarea"
                  value={rationale}
                  placeholder="Document why residual risk is acceptable or what mitigation is required..."
                  onChange={(e) => setRationale(e.target.value)}
                />
              </div>
            </>
          )}

          {modal.type === 'verify' && (
            <>
              <div style={{ fontSize: 12.5, color: '#43576f' }}>
                Logs objective verification evidence onto Jira issue <strong className="cg-mono">{modal.issueKey}</strong>{' '}
                bound to a controlled <strong>releaseVersion</strong> and traceable <strong>evidenceRef</strong>. Prior
                release passes (e.g. RC1) never certify a new release candidate (RC2), and any newer{' '}
                <strong>FAILED</strong> or <strong>CONDITIONAL</strong> record supersedes prior passes.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div className="cg-field">
                  <label>Protocol ID *</label>
                  <input
                    className="cg-input cg-mono"
                    value={protocolId}
                    placeholder="e.g. SVP-2.4-TC09"
                    onChange={(e) => setProtocolId(e.target.value)}
                  />
                </div>
                <div className="cg-field">
                  <label>Test Outcome *</label>
                  <select className="cg-input cg-mono" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                    <option value="PASSED">PASSED</option>
                    <option value="FAILED">FAILED (Blocks Release)</option>
                    <option value="CONDITIONAL">CONDITIONAL (Blocks Release)</option>
                  </select>
                </div>
              </div>
              <div className="cg-field">
                <label>Controlled Release Version * (must match audited release)</label>
                <input
                  className="cg-input cg-mono"
                  value={releaseVersion}
                  placeholder="e.g. CardioPulse-v2.4.0-RC2"
                  onChange={(e) => setReleaseVersion(e.target.value)}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div className="cg-field">
                  <label>Firmware Build / Commit SHA *</label>
                  <input
                    className="cg-input cg-mono"
                    value={buildRef}
                    placeholder="e.g. fw-v2.4.0-rc2@e4f91b0"
                    onChange={(e) => setBuildRef(e.target.value)}
                  />
                </div>
                <div className="cg-field">
                  <label>Traceable Evidence Ref * (min 4 chars)</label>
                  <input
                    className="cg-input cg-mono"
                    value={evidenceRef}
                    placeholder="e.g. CI-run-4821 or HIL-report-09"
                    onChange={(e) => setEvidenceRef(e.target.value)}
                  />
                </div>
              </div>
              <div className="cg-field">
                <label>Objective Bench / HIL Test Summary * (min 8 chars)</label>
                <textarea
                  className="cg-textarea"
                  value={notes}
                  placeholder="Enter observed verification metrics, cycle counts, and pass/fail findings..."
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#334155', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={closeJiraIssue}
                  disabled={outcome !== 'PASSED'}
                  onChange={(e) => setCloseJiraIssue(e.target.checked)}
                />
                Also transition Jira issue to Done (only applies when outcome is PASSED)
              </label>
            </>
          )}

          {modal.type === 'capa' && (
            <>
              <div style={{ fontSize: 12.5, color: '#43576f' }}>
                Records human-verified CAPA containment &amp; mitigation evidence (FDA QMSR / ISO 13485; legacy 21 CFR
                820.100) on <strong className="cg-mono">{modal.issueKey}</strong> and transitions the CAPA to Done. If
                the Jira ticket remains open or is later reopened, release sign-off immediately re-blocks with zero grace
                window.
              </div>
              <div className="cg-field">
                <label>Verified CAPA Mitigation &amp; Containment Summary * (min 12 chars)</label>
                <textarea
                  className="cg-textarea"
                  value={rationale}
                  placeholder="Document root-cause fix, bench verification evidence, and containment scope..."
                  onChange={(e) => setRationale(e.target.value)}
                />
              </div>
            </>
          )}

          {modal.type === 'cert' && (
            <>
              <div style={{ fontSize: 12.5, color: '#43576f' }}>
                Archives a schema v3.0 <strong>independently recomputable SHA-256 Release Readiness Snapshot</strong>{' '}
                embedding every requirement, per-requirement hazard control link, Confluence version, verification
                release/build/evidenceRef, and CAPA state for qualified QA/RA human sign-off.
              </div>
              {modal.expectedSnapshotHash && (
                <div
                  className="cg-mono"
                  style={{
                    fontSize: 11,
                    padding: '6px 9px',
                    borderRadius: 6,
                    background: '#f8fafd',
                    border: '1px solid #d7e1ec',
                    color: '#334155',
                    wordBreak: 'break-all'
                  }}
                >
                  Locked Evidence Hash: {modal.expectedSnapshotHash}
                </div>
              )}
              <div className="cg-field">
                <label>Medical Software Release Version *</label>
                <input
                  className="cg-input cg-mono"
                  value={releaseVersion}
                  placeholder="e.g. CardioPulse-v2.4.0-RC2"
                  onChange={(e) => setReleaseVersion(e.target.value)}
                />
              </div>
              <div className="cg-field">
                <label>Locked Target Build / Commit SHA (optional)</label>
                <input
                  className="cg-input cg-mono"
                  value={targetBuildRef}
                  placeholder="e.g. cardiopulse-fw-v2.4.0-rc2@e4f91b0"
                  onChange={(e) => setTargetBuildRef(e.target.value)}
                />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={publishToConfluence}
                  onChange={(e) => setPublishToConfluence(e.target.checked)}
                />
                Also publish formatted Human Release Review Traceability Snapshot to bound Confluence space
              </label>
            </>
          )}
        </div>

        <div className="cg-modal-foot">
          <button type="button" className="cg-btn cg-btn-outline" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="cg-btn cg-btn-teal" onClick={handleConfirm} disabled={!canSubmit}>
            {busy ? 'Executing in Atlassian Cloud...' : 'Confirm & Record'}
          </button>
        </div>
      </div>
    </div>
  );
}
