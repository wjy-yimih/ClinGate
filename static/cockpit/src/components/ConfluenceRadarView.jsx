import React, { useEffect, useState, useCallback } from 'react';
import { invoke, router } from '@forge/bridge';
import { ShieldCheck, AlertTriangle, RefreshCw, ExternalLink, Users } from 'lucide-react';
import RemediationModal from './RemediationModal.jsx';

export default function ConfluenceRadarView({ contentId }) {
  const [data, setData] = useState(null);
  const [selectedProjectKey, setSelectedProjectKey] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState(null);
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(
    async (explicitProjectKey = null) => {
      setLoading(true);
      setError('');
      try {
        const res = await invoke('getConfluenceRadar', {
          pageId: contentId,
          projectKey: explicitProjectKey || selectedProjectKey || null
        });
        setData(res);
        if (res?.projectKey && !selectedProjectKey) {
          setSelectedProjectKey(res.projectKey);
        }
      } catch (err) {
        setError(err?.message || 'Failed to load ClinGate Confluence traceability radar.');
      } finally {
        setLoading(false);
      }
    },
    [contentId, selectedProjectKey]
  );

  useEffect(() => {
    load();
  }, [load]);

  const handleRemediation = async (action) => {
    setBusy(true);
    setError('');
    try {
      const res = await invoke('remediateHazardDrift', {
        projectKey: data.projectKey,
        pageId: action.pageId,
        requirementKey: action.requirementKey,
        determination: action.determination,
        rationale: action.rationale
      });
      if (!res?.success) {
        setError(res?.message || 'Could not record ISO 14971 review.');
        return;
      }
      setModal(null);
      setToast(
        `ISO 14971 review recorded (${res.determination}, Confluence v${res.newVersion}, Jira comment: ${res.steps?.jiraCommented ? 'ok' : 'failed'}).`
      );
      await load(data.projectKey);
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

  if (error && !data) {
    return (
      <div className="cg-compact-shell">
        <div className="cg-toast cg-toast-error">{error}</div>
      </div>
    );
  }

  return (
    <div className="cg-compact-shell" style={{ maxWidth: 640 }}>
      {error && <div className="cg-toast cg-toast-error">{error}</div>}
      {toast && <div className="cg-toast cg-toast-success">{toast}</div>}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 12 }}>
        <div>
          <div className="cg-eyebrow">ClinGate Reverse Traceability Radar</div>
          <div style={{ fontWeight: 700, fontSize: 15 }}>
            {data.title} <span className="cg-mono" style={{ fontSize: 12, color: '#64748b' }}>v{data.versionNumber}</span>
          </div>
        </div>
        <span
          className={`cg-badge ${
            data.jiraAuditError
              ? 'cg-badge-blocked'
              : data.hasDrift || data.jiraAuditComplete === false
                ? 'cg-badge-drifted'
                : 'cg-badge-cleared'
          }`}
        >
          {data.jiraAuditError || data.hasDrift || data.jiraAuditComplete === false ? (
            <AlertTriangle size={12} />
          ) : (
            <ShieldCheck size={12} />
          )}
          {data.jiraAuditError
            ? 'JIRA AUDIT ERROR'
            : data.hasDrift
              ? `${data.activeDrifts.length} DRIFT ALERT`
              : data.jiraAuditComplete === false
                ? data.projectAmbiguous
                  ? 'SELECT PROJECT'
                  : 'SCAN INCOMPLETE'
                : 'SYNCHRONIZED'}
        </span>
      </div>

      {data.jiraAuditError && (
        <div className="cg-toast cg-toast-error" style={{ marginBottom: 12 }}>
          Reverse Jira traceability check failed ({data.jiraAuditError}). Drift status cannot be confirmed synchronized.
        </div>
      )}

      {data.projectAmbiguous && data.availableProjects?.length > 1 && (
        <div
          style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: 8,
            padding: 10,
            marginBottom: 12,
            fontSize: 12
          }}
        >
          <div style={{ fontWeight: 700, color: '#92400e', marginBottom: 6 }}>
            Select Jira Project to Check Reverse Traceability
          </div>
          <select
            className="cg-input cg-mono"
            value={selectedProjectKey}
            onChange={(e) => {
              const key = e.target.value;
              setSelectedProjectKey(key);
              if (key) {
                invoke('selectActiveProject', { projectKey: key }).catch(() => {});
                load(key);
              }
            }}
          >
            <option value="">-- Choose Jira project --</option>
            {data.availableProjects.map((p) => (
              <option key={p.key} value={p.key}>
                {p.key} — {p.name}
              </option>
            ))}
          </select>
        </div>
      )}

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
                Record ISO 14971 Human Review
              </button>
            </div>
          ))}
        </div>
      )}

      <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 8, padding: 10, marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, fontSize: 11.5, fontWeight: 700, color: '#0369a1', marginBottom: 4 }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Users size={13} /> Teamwork Graph Document Provenance
          </span>
          <span className="cg-mono" style={{ fontSize: 10 }}>
            {data.twgStatus === 'FORBIDDEN'
              ? 'PERMISSION DENIED'
              : data.twgStatus === 'LIVE_SIGNALS'
                ? 'LIVE'
                : data.twgStatus === 'LIVE_EMPTY'
                  ? '0 INDEXED'
                  : 'UNAVAILABLE'}
          </span>
        </div>
        <div style={{ fontSize: 12, color: '#334155' }}>
          <strong>Owners:</strong>{' '}
          {data.owners?.length ? data.owners.map((o) => o.name || o.id).join(', ') : 'Unknown / not yet indexed'} ·{' '}
          <strong>Contributors:</strong>{' '}
          {data.contributors?.length ? data.contributors.map((c) => c.name || c.id).join(', ') : 'Unknown / not yet indexed'}
        </div>
      </div>

      <div className="cg-eyebrow" style={{ marginBottom: 6 }}>
        Linked Jira Software Requirements ({data.linkedRequirements?.length || 0})
        {data.projectKey ? ` · Project ${data.projectKey}` : ''}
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

      <RemediationModal modal={modal} busy={busy} isSyntheticDemoTarget={false} onClose={() => setModal(null)} onSubmit={handleRemediation} />
    </div>
  );
}
