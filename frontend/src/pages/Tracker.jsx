import { useState, useEffect } from 'react'

const API = '/api'

const STATUS_OPTIONS = ['Recommended', 'Scheduled', 'Completed', 'Unreachable', 'Approved']
const READMIT_OPTIONS = [
  { val: 'No', label: 'No Readmission' },
  { val: 'Yes', label: 'Readmitted (<30d)' },
  { val: 'Undetermined', label: 'Undetermined / Pending' },
]

function StatusBadge({ status }) {
  const map = {
    Approved:    'info',
    Recommended: 'warn',
    Scheduled:   'warn',
    Completed:   'ok',
    Unreachable: 'high',
  }
  return <span className={`badge-pill ${map[status] || 'info'}`}>{status}</span>
}

function PriorityBadge({ p }) {
  const cls = p === 'High' ? 'prio-high' : p === 'Medium' ? 'prio-medium' : 'prio-low'
  return <span className={cls}>{p}</span>
}

export default function Tracker() {
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [filterStatus, setFilterStatus] = useState('')
  const [filterDept, setFilterDept] = useState('')
  const [filterPriority, setFilterPriority] = useState('')
  
  // Edit Modal State
  const [editing, setEditing] = useState(null)   // { id, status, notes, readmitted }
  const [saving, setSaving] = useState(false)

  // History Modal State
  const [historyModal, setHistoryModal] = useState(null) // { interventionId, action, logs: [] }
  const [historyLoading, setHistoryLoading] = useState(false)

  const load = () => {
    setLoading(true)
    const params = new URLSearchParams()
    if (filterStatus)   params.set('status', filterStatus)
    if (filterDept)     params.set('department', filterDept)
    if (filterPriority) params.set('priority', filterPriority)
    fetch(`${API}/tracker?${params}`)
      .then(r => r.json())
      .then(data => { setRows(data); setLoading(false) })
      .catch(() => setLoading(false))
  }

  useEffect(() => { load() }, [filterStatus, filterDept, filterPriority])

  const openEdit = (row) => setEditing({
    id: row.id,
    patient_id: row.patient_id,
    action: row.action,
    intervention_type: row.intervention_type,
    status: row.status,
    notes: row.notes || '',
    readmitted: row.readmitted_outcome || 'Undetermined'
  })

  const saveEdit = async () => {
    setSaving(true)
    await fetch(`${API}/tracker/${editing.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: editing.status,
        notes: editing.notes,
        readmitted: editing.readmitted
      }),
    })
    setSaving(false)
    setEditing(null)
    load()
  }

  const openHistory = (row) => {
    setHistoryModal({ interventionId: row.id, action: row.action, logs: [] })
    setHistoryLoading(true)
    fetch(`${API}/tracker/${row.id}/history`)
      .then(r => r.json())
      .then(logs => {
        setHistoryModal({ interventionId: row.id, action: row.action, logs })
        setHistoryLoading(false)
      })
      .catch(() => setHistoryLoading(false))
  }

  const depts = [...new Set(rows.map(r => r.department).filter(Boolean))].sort()

  const stats = {
    total:       rows.length,
    scheduled:   rows.filter(r => r.status === 'Scheduled').length,
    completed:   rows.filter(r => r.status === 'Completed').length,
    unreachable: rows.filter(r => r.status === 'Unreachable').length,
    overdue:     rows.filter(r => r.is_overdue).length,
    completionRate: rows.length > 0 ? Math.round((rows.filter(r => r.status === 'Completed').length / rows.length) * 100) : 0,
  }

  return (
    <div className="page">
      {/* KPI Cards styled matching reference UI */}
      <div className="kpi-row" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
        <div className="kpi-card">
          <div className="kpi-top">
            <div className="kpi-icon-pill blue">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
                <rect x="8" y="2" width="8" height="4" rx="1" />
              </svg>
            </div>
            <span className="kpi-label">Approved Actions</span>
          </div>
          <div className="kpi-value">{stats.total}</div>
          <div className="kpi-sub">Total authorized plan</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div className="kpi-icon-pill cyan">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
            </div>
            <span className="kpi-label">Scheduled</span>
          </div>
          <div className="kpi-value" style={{ color: '#0284c7' }}>{stats.scheduled}</div>
          <div className="kpi-sub">Outreach booked</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div className="kpi-icon-pill cyan">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </div>
            <span className="kpi-label">Completed</span>
          </div>
          <div className="kpi-value" style={{ color: '#16a34a' }}>{stats.completed}</div>
          <div className="kpi-sub">{stats.completionRate}% completion rate</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div className="kpi-icon-pill red">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </div>
            <span className="kpi-label">Overdue Actions</span>
          </div>
          <div className="kpi-value" style={{ color: stats.overdue > 0 ? '#ef4444' : '#1e293b' }}>{stats.overdue}</div>
          <div className="kpi-sub">Past target due date</div>
        </div>
      </div>

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div>
            <div className="card-title" style={{ margin: 0 }}>
              Follow-up &amp; Care Coordination Tracker
            </div>
            <div style={{ fontSize: 12, color: '#92400e', background: '#fef3c7', padding: '3px 8px', borderRadius: 4, display: 'inline-block', marginTop: 4 }}>
              Clinician-approved interventions only
            </div>
          </div>
        </div>

        {/* Retained Filter Controls */}
        <div className="filter-row">
          <select value={filterDept} onChange={e => setFilterDept(e.target.value)}>
            <option value="">All Departments</option>
            {depts.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
          <select value={filterStatus} onChange={e => setFilterStatus(e.target.value)}>
            <option value="">All Action Statuses</option>
            {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={filterPriority} onChange={e => setFilterPriority(e.target.value)}>
            <option value="">All Priorities</option>
            {['High', 'Medium', 'Low'].map(p => <option key={p} value={p}>{p}</option>)}
          </select>
          <button className="btn btn-secondary btn-sm" onClick={() => { setFilterDept(''); setFilterStatus(''); setFilterPriority('') }}>
            Clear Filters
          </button>
        </div>

        {loading ? <div className="loading">Loading care coordination queue…</div> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Intervention Type</th>
                  <th>Action & Owner</th>
                  <th>Priority</th>
                  <th>Due Date</th>
                  <th>Status</th>
                  <th>Care-Plan Progress</th>
                  <th>Readmission Outcome</th>
                  <th>Notes</th>
                  <th>Last Updated</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id}>
                    <td>
                      <a href={`/patients/${r.patient_id}`} style={{ color: '#2563eb', fontWeight: 800 }}>
                        #{r.patient_id}
                      </a>
                      <div style={{ marginTop: 2 }}>
                        <span className={`badge-pill ${r.band === 'High' ? 'high' : r.band === 'Medium' ? 'medium' : 'low'}`} style={{ padding: '2px 8px', fontSize: 10 }}>
                          {r.band}
                        </span>
                      </div>
                    </td>
                    <td>
                      <span style={{
                        fontSize: 12,
                        background: '#e0f2fe',
                        color: '#0369a1',
                        padding: '3px 8px',
                        borderRadius: 6,
                        fontWeight: 600,
                        whiteSpace: 'nowrap'
                      }}>
                        {r.intervention_type}
                      </span>
                    </td>
                    <td style={{ fontSize: 13, maxWidth: 220 }}>
                      <div style={{ fontWeight: 600, color: '#1e293b' }}>{r.action}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>Owner: {r.owner}</div>
                    </td>
                    <td>
                      <PriorityBadge p={r.priority} />
                    </td>
                    <td style={{ fontSize: 13 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                        <span>{r.due_date}</span>
                        {r.is_overdue && (
                          <span className="badge badge-overdue">OVERDUE</span>
                        )}
                      </div>
                    </td>
                    <td><StatusBadge status={r.status} /></td>
                    <td style={{ minWidth: 140 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <div style={{ flex: 1, background: '#e2e8f0', borderRadius: 999, height: 8, overflow: 'hidden' }}>
                          <div
                            style={{
                              width: `${r.care_plan_progress_pct}%`,
                              background: r.care_plan_progress_pct === 100 ? '#22c55e' : '#0ea5e9',
                              height: '100%'
                            }}
                          />
                        </div>
                        <span style={{ fontSize: 11, fontWeight: 700, color: '#475569' }}>
                          {r.patient_completed_actions}/{r.patient_total_actions} ({r.care_plan_progress_pct}%)
                        </span>
                      </div>
                    </td>
                    <td>
                      {r.readmitted_outcome === 'Yes' ? (
                        <span className="badge badge-high" style={{ fontWeight: 700 }}>Readmitted (&lt;30d)</span>
                      ) : r.readmitted_outcome === 'No' ? (
                        <span className="badge badge-ok">No Readmission</span>
                      ) : (
                        <span style={{ fontSize: 12, color: '#94a3b8' }}>Pending</span>
                      )}
                    </td>
                    <td style={{ fontSize: 12, maxWidth: 180, color: '#475569', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {r.notes || 'Not available'}
                    </td>
                    <td style={{ fontSize: 11, color: '#94a3b8', whiteSpace: 'nowrap' }}>
                      {r.updated_at ? r.updated_at.slice(0, 16).replace('T', ' ') : 'Not available'}
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        className="btn btn-primary btn-sm"
                        style={{ marginRight: 6 }}
                        onClick={() => openEdit(r)}
                      >
                        Update Status
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        title="View audit history"
                        onClick={() => openHistory(r)}
                      >
                        History
                      </button>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={11} style={{ textAlign: 'center', color: '#94a3b8', padding: 36 }}>
                      No approved interventions found matching your filters.
                      <div style={{ fontSize: 12, marginTop: 4 }}>
                        Nothing reaches coordinators until a clinician approves the patient plan in the Worklist.
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit & Status Update Modal */}
      {editing && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.6)',
          backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center',
          justifyContent: 'center', zIndex: 2000
        }}>
          <div style={{
            background: '#fff', borderRadius: 16, padding: 28, width: '100%',
            maxWidth: 520, boxShadow: '0 20px 60px rgba(0,0,0,0.3)', maxHeight: '90vh', overflowY: 'auto'
          }}>
            <h3 style={{ margin: '0 0 6px 0', fontSize: 18 }}>Update Care Action</h3>
            <div style={{ fontSize: 13, color: '#64748b', marginBottom: 16 }}>
              Patient #{editing.patient_id} • <strong>{editing.action}</strong>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 6 }}>
                  Intervention Status *
                </label>
                <select
                  style={{ width: '100%' }}
                  value={editing.status}
                  onChange={e => setEditing({ ...editing, status: e.target.value })}
                >
                  {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>

              <div>
                <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 6 }}>
                  Care Coordination Notes
                </label>
                <textarea
                  rows={3}
                  value={editing.notes}
                  onChange={e => setEditing({ ...editing, notes: e.target.value })}
                  placeholder="Document call outcome, barriers addressed, transport booked, or education delivered..."
                />
              </div>

              <div>
                <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 6 }}>
                  30-Day Readmission Outcome
                </label>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {READMIT_OPTIONS.map(o => (
                    <button
                      key={o.val}
                      type="button"
                      className={`btn ${editing.readmitted === o.val ? 'btn-primary' : 'btn-secondary'} btn-sm`}
                      onClick={() => setEditing({ ...editing, readmitted: o.val })}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, marginTop: 10, justifyContent: 'flex-end' }}>
                <button className="btn btn-secondary" onClick={() => setEditing(null)}>
                  Cancel
                </button>
                <button className="btn btn-success" disabled={saving} onClick={saveEdit}>
                  {saving ? 'Saving…' : 'Save & Log Progress'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Intervention Audit History Modal */}
      {historyModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.6)',
          backdropFilter: 'blur(2px)', display: 'flex', alignItems: 'center',
          justifyContent: 'center', zIndex: 2000
        }}>
          <div style={{
            background: '#fff', borderRadius: 16, padding: 24, width: '100%',
            maxWidth: 580, boxShadow: '0 20px 60px rgba(0,0,0,0.3)', maxHeight: '85vh', overflowY: 'auto'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 17 }}>Intervention Audit Trail</h3>
              <button className="btn btn-secondary btn-sm" onClick={() => setHistoryModal(null)}>✕ Close</button>
            </div>
            <div style={{ fontSize: 13, color: '#64748b', marginBottom: 16 }}>
              Action: <strong>{historyModal.action}</strong>
            </div>

            {historyLoading ? (
              <div className="loading" style={{ padding: 20 }}>Loading audit history…</div>
            ) : historyModal.logs && historyModal.logs.length > 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {historyModal.logs.map((log, i) => (
                  <div key={i} style={{
                    padding: 12,
                    background: '#f8fafc',
                    borderRadius: 8,
                    border: '1px solid #e2e8f0',
                    fontSize: 13
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                      <StatusBadge status={log.status} />
                      <span style={{ fontSize: 11, color: '#94a3b8' }}>
                        {log.updated_at ? log.updated_at.slice(0, 16).replace('T', ' ') : '—'}
                      </span>
                    </div>
                    {log.notes && (
                      <div style={{ color: '#334155', marginTop: 4 }}>
                        <strong>Notes:</strong> {log.notes}
                      </div>
                    )}
                    {log.readmitted_outcome && (
                      <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>
                        Readmission Outcome: <strong>{log.readmitted_outcome}</strong>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p style={{ color: '#94a3b8', fontSize: 13, textAlign: 'center', padding: 20 }}>
                No prior update history logged for this intervention yet.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
