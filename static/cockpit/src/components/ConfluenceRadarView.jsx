import React, { useEffect, useState, useCallback } from 'react';
import { invoke, router } from '@forge/bridge';
import { ShieldCheck, AlertTriangle, RefreshCw, ExternalLink, Users } from 'lucide-react';
import RemediationModal from './RemediationModal.jsx';

export default function ConfluenceRadarView({ contentId }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await invoke('getConfluenceRadar', { pageId: contentId });
      setData(res);
    } catch (err) {
      setError(err?.message || 'Failed to load ClinGate Confluence traceability radar.');
    } finally {
      setLoading(false);
    }
  }, [contentId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleRemediation = async (action) => {
    setBusy(true);
    try {
      await invoke('remediateHazardDrift', {
        projectKey: data.projectKey,
        pageId: action.pageId,
        requirementKey: action.requirementKey,
        rationale: action.rationale
      });
      setModal(null);
      setToast('ISO 14971 Design Change Impact Review appended & synchronized.');
      await load();
    } catch (err) {
      setError(err?.message || 'Failed to re-baseline document.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="cg-compact-shell">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#43576f' }}>
          <RefreshCw size={15} className="cg-spin" />
          Scanning reverse IEC 62304 Jira traces &amp; Teamwork Graph owners…
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="cg-compact-shell">
        <div className="cg-toast cg-toast-error">{error}</div>
      </div>
    );
  }

  return (
    <div className="cg-compact-shell" style={{ maxWidth: 620 }}>
      {toast && <div className="cg-toast cg-toast-success">{toast}</div>}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <div>
          <div className="cg-eyebrow">ClinGate Reverse Traceability Radar</div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>
            {data.title} <span className="cg-mono" style={{ fontSize: 12, color: '#64748b' }}>v{data.versionNumber}</span>
          </div>
        </div>
        <span className={`cg-badge ${data.hasDrift ? 'cg-badge-drifted' : 'cg-badge-cleared'}`}>
          {data.hasDrift ? <AlertTriangle size={12} /> : <ShieldCheck size={12} />}
          {data.hasDrift ? `${data.activeDrifts.length} DRIFT ALERT` : 'SYNCHRONIZED'}
        </span>
      </div>

      {data.activeDrifts?.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 14 }}>
          {data.activeDrifts.map((drift, i) => (
            <div key={i} className="cg-blocker-item is-drift">
              <div className="cg-blocker-title">
                Drift Triggered by {drift.requirementKey} ({drift.safetyClass})
              </div>
              <div className="cg-blocker-detail">{drift.reason}</div>
              <button
                type="button"
                className="cg-btn cg-btn-amber-soft cg-btn-sm"
                onClick={() =>
                  setModal({
                    type: 'drift',
                    pageId: data.pageId,
                    pageTitle: data.title,
                    requirementKey: drift.requirementKey
                  })
                }
              >
                Approve ISO 14971 Re-Baseline
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Teamwork Graph Ownership */}
      <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 8, padding: 10, marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, fontWeight: 700, color: '#0369a1', marginBottom: 4 }}>
          <Users size={13} /> Teamwork Graph Document Provenance
        </div>
        <div style={{ fontSize: 12, color: '#334155' }}>
          <strong>Owners:</strong>{' '}
          {data.owners?.length ? data.owners.map((o) => o.name || o.id).join(', ') : 'Indexed via site ownership'} ·{' '}
          <strong>Contributors:</strong>{' '}
          {data.contributors?.length ? data.contributors.map((c) => c.name || c.id).join(', ') : 'Verified'}
        </div>
      </div>

      {/* Linked Jira Requirements */}
      <div className="cg-eyebrow" style={{ marginBottom: 6 }}>
        Linked Jira Software Requirements ({data.linkedRequirements?.length || 0})
      </div>
      {data.linkedRequirements?.length > 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {data.linkedRequirements.map((req) => (
            <div
              key={req.key}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '8px 10px',
                border: '1px solid #d7e1ec',
                borderRadius: 8
              }}
            >
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                  <span className="cg-mono">{req.key}</span> · {req.summary}
                </div>
                <div style={{ fontSize: 11, color: '#64748b' }}>
                  {req.safetyClass} · {req.statusName} · {req.complianceState}
                </div>
              </div>
              {req.webUrl && (
                <button
                  type="button"
                  className="cg-btn cg-btn-outline cg-btn-sm"
                  onClick={() => router.open(req.webUrl)}
                >
                  <ExternalLink size={12} />
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div style={{ fontSize: 12, color: '#64748b' }}>
          No Jira requirements currently reference this Confluence document.
        </div>
      )}

      <RemediationModal modal={modal} busy={busy} onClose={() => setModal(null)} onSubmit={handleRemediation} />
    </div>
  );
}
