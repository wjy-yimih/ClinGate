import React, { useState, useEffect } from 'react';
import { X, ShieldCheck, FileWarning, ClipboardCheck, Lock } from 'lucide-react';

export default function RemediationModal({ modal, busy, onClose, onSubmit }) {
  const [rationale, setRationale] = useState('');
  const [protocolId, setProtocolId] = useState('SVP-2.4-TC09');
  const [outcome, setOutcome] = useState('PASSED');
  const [buildRef, setBuildRef] = useState('cardiopulse-fw-v2.4.0-rc2@e4f91b0');
  const [notes, setNotes] = useState('');
  const [releaseVersion, setReleaseVersion] = useState('CardioPulse-v2.4.0-RC2');
  const [publishToConfluence, setPublishToConfluence] = useState(true);

  useEffect(() => {
    if (!modal) return;
    if (modal.type === 'drift') {
      setRationale(
        'ISO 14971 residual risk re-evaluated for 12.5 mL/hr closed-loop bolus upper bound. Dual-channel hardware flow watchdog and firmware clamp limits verified acceptable; no unacceptable patient hazard introduced.'
      );
    } else if (modal.type === 'verify') {
      setProtocolId('SVP-2.4-TC09');
      setOutcome('PASSED');
      setBuildRef('cardiopulse-fw-v2.4.0-rc2@e4f91b0');
      setNotes(
        'HIL safety boundary test executed across 5,000 fault-injection cycles at 12.5 mL/hr clamp ceiling. Zero over-infusion excursions; watchdog tripped within 42ms on synthetic pump runaway.'
      );
    } else if (modal.type === 'capa') {
      setRationale(
        'Verified 60Hz digital notch filter v2.4 firmware patch eliminates false-negative bradycardia suppression at 38 BPM under electrocautery stress bench test (500/500 cycles passed).'
      );
    } else if (modal.type === 'cert') {
      setReleaseVersion(modal.releaseVersion || 'CardioPulse-v2.4.0-RC2');
      setPublishToConfluence(true);
    }
  }, [modal]);

  if (!modal) return null;

  const titles = {
    drift: { label: 'ISO 14971 Hazard Drift Re-Baseline', Icon: FileWarning },
    verify: { label: 'Record IEC 62304 Verification Evidence', Icon: ClipboardCheck },
    capa: { label: 'FDA 21 CFR 820.100 CAPA Closure & Mitigation', Icon: ShieldCheck },
    cert: { label: 'Sign & Issue SHA-256 Clinical Release Certificate', Icon: Lock }
  };

  const { label, Icon } = titles[modal.type] || titles.drift;

  const handleConfirm = () => {
    if (modal.type === 'drift') {
      onSubmit({
        type: 'drift',
        pageId: modal.pageId,
        requirementKey: modal.requirementKey,
        rationale
      });
    } else if (modal.type === 'verify') {
      onSubmit({
        type: 'verify',
        issueKey: modal.issueKey,
        protocolId,
        outcome,
        buildRef,
        notes
      });
    } else if (modal.type === 'capa') {
      onSubmit({
        type: 'capa',
        issueKey: modal.issueKey,
        mitigationSummary: rationale
      });
    } else if (modal.type === 'cert') {
      onSubmit({
        type: 'cert',
        releaseVersion,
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
            style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer', padding: 2 }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="cg-modal-body">
          {modal.type === 'drift' && (
            <>
              <div style={{ fontSize: 12.5, color: '#43576f' }}>
                Appends an audit-stamped ISO 14971 Design Change Impact Review table directly to Confluence page{' '}
                <strong className="cg-mono">{modal.pageTitle || modal.pageId}</strong> and posts an audit trail comment to{' '}
                <strong className="cg-mono">{modal.requirementKey}</strong>.
              </div>
              <div className="cg-field">
                <label>Clinical Risk Re-Evaluation Rationale</label>
                <textarea className="cg-textarea" value={rationale} onChange={(e) => setRationale(e.target.value)} />
              </div>
            </>
          )}

          {modal.type === 'verify' && (
            <>
              <div style={{ fontSize: 12.5, color: '#43576f' }}>
                Logs structured verification proof onto Jira issue <strong className="cg-mono">{modal.issueKey}</strong>,
                records it in ClinGate&apos;s Forge KVS Verification Ledger, and transitions the issue to Done when PASSED.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div className="cg-field">
                  <label>Protocol ID</label>
                  <input className="cg-input cg-mono" value={protocolId} onChange={(e) => setProtocolId(e.target.value)} />
                </div>
                <div className="cg-field">
                  <label>Test Outcome</label>
                  <select className="cg-input cg-mono" value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                    <option value="PASSED">PASSED</option>
                    <option value="CONDITIONAL">CONDITIONAL</option>
                    <option value="FAILED">FAILED</option>
                  </select>
                </div>
              </div>
              <div className="cg-field">
                <label>Firmware Build / Commit SHA</label>
                <input className="cg-input cg-mono" value={buildRef} onChange={(e) => setBuildRef(e.target.value)} />
              </div>
              <div className="cg-field">
                <label>Objective Bench / HIL Test Summary</label>
                <textarea className="cg-textarea" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
            </>
          )}

          {modal.type === 'capa' && (
            <>
              <div style={{ fontSize: 12.5, color: '#43576f' }}>
                Records FDA 21 CFR 820.100 corrective &amp; preventive action containment proof on{' '}
                <strong className="cg-mono">{modal.issueKey}</strong> and transitions the CAPA to closed.
              </div>
              <div className="cg-field">
                <label>Verified CAPA Mitigation &amp; Containment Summary</label>
                <textarea className="cg-textarea" value={rationale} onChange={(e) => setRationale(e.target.value)} />
              </div>
            </>
          )}

          {modal.type === 'cert' && (
            <>
              <div style={{ fontSize: 12.5, color: '#43576f' }}>
                Computes a deterministic <strong>SHA-256 cryptographic fingerprint</strong> over every traced requirement,
                Confluence hazard doc version, and verification record, archiving it immutably in Forge KVS.
              </div>
              <div className="cg-field">
                <label>Medical Software Release Version</label>
                <input
                  className="cg-input cg-mono"
                  value={releaseVersion}
                  onChange={(e) => setReleaseVersion(e.target.value)}
                />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={publishToConfluence}
                  onChange={(e) => setPublishToConfluence(e.target.checked)}
                />
                Also publish full IEC 62304 Traceability Audit Report to Confluence DHF
              </label>
            </>
          )}
        </div>

        <div className="cg-modal-foot">
          <button type="button" className="cg-btn cg-btn-outline" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="cg-btn cg-btn-teal" onClick={handleConfirm} disabled={busy}>
            {busy ? 'Executing in Atlassian Cloud...' : 'Confirm & Record'}
          </button>
        </div>
      </div>
    </div>
  );
}
