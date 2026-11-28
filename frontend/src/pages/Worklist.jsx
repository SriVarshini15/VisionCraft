import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'

const API = '/api'

function RiskBar({ score }) {
  const pct = Math.round(score * 100)
  const color = score >= 0.5 ? '#ef4444' : score >= 0.3 ? '#f59e0b' : '#22c55e'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div className="risk-bar-wrap">
        <div className="risk-bar-fill" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span style={{ fontSize: 13, fontWeight: 700 }}>{pct}%</span>
    </div>
  )
}

function BandBadge({ band }) {
  const cls = band === 'High' ? 'high' : band === 'Medium' ? 'medium' : 'low'
  return <span className={`badge-pill ${cls}`}>{band}</span>
}

function PriorityBadge({ p }) {
  const cls = p === 'High' ? 'prio-high' : p === 'Medium' ? 'prio-medium' : 'prio-low'
  return <span className={cls}>{p}</span>
}

export default function Worklist() {
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const qParam = searchParams.get('q') || ''

  const [rows, setRows] = useState([])
  const [filters, setFilters] = useState({ departments: [], bands: [], review_statuses: [] })
  const [dept, setDept] = useState('')
  const [band, setBand] = useState('')
  const [status, setStatus] = useState('')
  const [overdueOnly, setOverdueOnly] = useState(false)
  const [quickFilter, setQuickFilter] = useState('all')
  const [loading, setLoading] = useState(true)
  const [stats, setStats] = useState({ total: 0, high: 0, medium: 0, pending: 0, overdue: 0 })

  // Quick Review Drawer state
  const [selectedPatientId, setSelectedPatientId] = useState(null)
  const [drawerData, setDrawerData] = useState(null)
  const [drawerLoading, setDrawerLoading] = useState(false)
  const [reviewer, setReviewer] = useState('')
  const [decision, setDecision] = useState('approve_all')
  const [approvedIds, setApprovedIds] = useState([])
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [summary, setSummary] = useState('')
  const [summarySaved, setSummarySaved] = useState(false)

  const handleQuickFilterChange = (val) => {
    setQuickFilter(val)
    if (val === 'all') {
      setDept('')
      setBand('')
      setStatus('')
      setOverdueOnly(false)
    } else if (val === 'high') {
      setBand('High')
      setStatus('')
      setOverdueOnly(false)
    } else if (val === 'pending') {
      setBand('')
      setStatus('Pending Review')
      setOverdueOnly(false)
    } else if (val === 'overdue') {
      setBand('')
      setStatus('')
      setOverdueOnly(true)
    } else if (val === 'approved') {
      setBand('')
      setStatus('Approved')
      setOverdueOnly(false)
    }
  }

  const loadData = () => {
    setLoading(true)
    const params = new URLSearchParams()
    if (dept) params.set('department', dept)
    if (band) params.set('band', band)
    if (status) params.set('review_status', status)
    if (overdueOnly) params.set('overdue', 'true')
    if (qParam) params.set('q', qParam)
    fetch(`${API}/worklist?${params}`)
      .then(r => r.json())
      .then(data => {
        setRows(data)
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }

  const loadStats = () => {
    fetch(`${API}/worklist?limit=500`)
      .then(r => r.json())
      .then(data => {
        setStats({
          total: data.length,
          high: data.filter(r => r.band === 'High').length,
          medium: data.filter(r => r.band === 'Medium').length,
          pending: data.filter(r => r.review_status === 'Pending Review').length,
          overdue: data.filter(r => r.is_overdue).length,
        })
      })
      .catch(() => {})
  }

  useEffect(() => {
    loadStats()
    fetch(`${API}/worklist/filters`)
      .then(r => r.json())
      .then(d => setFilters(d))
      .catch(() => {})
  }, [])

  useEffect(() => {
    loadData()
  }, [dept, band, status, overdueOnly, qParam])

  const openDrawer = (id) => {
    setSelectedPatientId(id)
    setDrawerLoading(true)
    setSubmitted(false)
    setReviewer('')
    setDecision('approve_all')
    setReason('')
    fetch(`${API}/patients/${id}`)
      .then(r => r.json())
      .then(d => {
        setDrawerData(d)
        setApprovedIds(d.interventions.map(i => i.id))
        setDrawerLoading(false)
        if (d.patient.review_status === 'Approved' || d.patient.review_status === 'Reviewed') {
          fetch(`${API}/patients/${id}/discharge_summary`)
            .then(res => res.json())
            .then(s => setSummary(s.summary))
        }
      })
      .catch(() => setDrawerLoading(false))
  }

  const closeDrawer = () => {
    setSelectedPatientId(null)
    setDrawerData(null)
  }

  const handleDrawerReview = async () => {
    if (!reviewer.trim()) { alert('Please enter clinician name'); return }
    if ((decision === 'approve_subset' || decision === 'reject') && !reason.trim()) {
      alert('A clinical reason is required for edit/reject decisions'); return
    }
    setSubmitting(true)
    const body = { reviewer, decision, approved_intervention_ids: approvedIds, reason }
    const res = await fetch(`${API}/patients/${selectedPatientId}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.ok) {
      setSubmitted(true)
      // Reload patient details and discharge summary
      fetch(`${API}/patients/${selectedPatientId}`)
        .then(r => r.json())
        .then(d => setDrawerData(d))
      fetch(`${API}/patients/${selectedPatientId}/discharge_summary`)
        .then(r => r.json())
        .then(d => setSummary(d.summary))
      loadData()
    } else {
      const err = await res.json()
      alert(err.detail || 'Error submitting review')
    }
    setSubmitting(false)
  }

  const handleSaveSummary = async () => {
    await fetch(`${API}/patients/${selectedPatientId}/discharge_summary`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ summary }),
    })
    setSummarySaved(true)
    setTimeout(() => setSummarySaved(false), 2000)
  }

  return (
    <div className="page">
      {/* KPI Metric Cards with Interactive Quick Filtering */}
      <div className="kpi-row">
        <div
          className={`kpi-card ${quickFilter === 'all' && !dept && !band && !status && !overdueOnly ? 'active-kpi' : ''}`}
          onClick={() => handleQuickFilterChange('all')}
          style={{ cursor: 'pointer', transition: 'all 0.2s', border: (!band && !status && !overdueOnly && quickFilter === 'all') ? '2px solid #3b82f6' : '1px solid transparent' }}
          title="Click to view all patients"
        >
          <div className="kpi-top">
            <div className="kpi-icon-pill blue">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
            </div>
            <span className="kpi-label">Total Patient</span>
          </div>
          <div className="kpi-value">{stats.total.toLocaleString()}</div>
          <div className="kpi-sub">Active cohort volume • Click to reset</div>
        </div>

        <div
          className={`kpi-card ${band === 'High' ? 'active-kpi' : ''}`}
          onClick={() => handleQuickFilterChange('high')}
          style={{ cursor: 'pointer', transition: 'all 0.2s', border: band === 'High' ? '2px solid #ef4444' : '1px solid transparent' }}
          title="Click to filter by High Risk patients"
        >
          <div className="kpi-top">
            <div className="kpi-icon-pill red">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </div>
            <span className="kpi-label">High Risk Patients</span>
          </div>
          <div className="kpi-value" style={{ color: '#ef4444' }}>{stats.high.toLocaleString()}</div>
          <div className="kpi-sub">Top 15% tier • Click to filter</div>
        </div>

        <div
          className={`kpi-card ${status === 'Pending Review' ? 'active-kpi' : ''}`}
          onClick={() => handleQuickFilterChange('pending')}
          style={{ cursor: 'pointer', transition: 'all 0.2s', border: status === 'Pending Review' ? '2px solid #0d9488' : '1px solid transparent' }}
          title="Click to filter by Pending Review"
        >
          <div className="kpi-top">
            <div className="kpi-icon-pill cyan">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
                <line x1="16" y1="2" x2="16" y2="6" />
                <line x1="8" y1="2" x2="8" y2="6" />
                <line x1="3" y1="10" x2="21" y2="10" />
              </svg>
            </div>
            <span className="kpi-label">Pending Reviews</span>
          </div>
          <div className="kpi-value" style={{ color: '#0d9488' }}>{stats.pending.toLocaleString()}</div>
          <div className="kpi-sub">Reviews pending • Click to filter</div>
        </div>

        <div
          className={`kpi-card ${overdueOnly ? 'active-kpi' : ''}`}
          onClick={() => handleQuickFilterChange('overdue')}
          style={{ cursor: 'pointer', transition: 'all 0.2s', border: overdueOnly ? '2px solid #dc2626' : '1px solid transparent' }}
          title="Click to filter by Overdue Reviews"
        >
          <div className="kpi-top">
            <div className="kpi-icon-pill purple">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
            </div>
            <span className="kpi-label">Overdue Reviews</span>
          </div>
          <div className="kpi-value" style={{ color: stats.overdue > 0 ? '#dc2626' : '#1e293b' }}>
            {stats.overdue.toLocaleString()}
          </div>
          <div className="kpi-sub">&gt;24h pending review • Click to filter</div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">Patient Data</div>
            <span style={{ fontSize: 12, color: '#64748b' }}>
              Inpatient Worklist • Sorted by Risk Band → Review Age → Risk Score
            </span>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <select
              className="pill-dropdown-select"
              value={quickFilter}
              onChange={e => handleQuickFilterChange(e.target.value)}
              aria-label="Filter queue"
            >
              <option value="all">Queue: All Patients</option>
              <option value="high">Queue: High Risk Only</option>
              <option value="pending">Queue: Pending Review Only</option>
              <option value="overdue">Queue: Overdue Reviews Only</option>
              <option value="approved">Queue: Approved Patients</option>
            </select>
          </div>
        </div>

        {/* Interactive Filter Controls */}
        <div className="filter-row">
          <select value={dept} onChange={e => { setDept(e.target.value); setQuickFilter(''); }}>
            <option value="">All Departments</option>
            {filters.departments.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
          <select value={band} onChange={e => { setBand(e.target.value); setQuickFilter(e.target.value === 'High' ? 'high' : ''); }}>
            <option value="">All Risk Bands</option>
            {filters.bands.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
          <select value={status} onChange={e => { setStatus(e.target.value); setQuickFilter(e.target.value === 'Pending Review' ? 'pending' : e.target.value === 'Approved' ? 'approved' : ''); }}>
            <option value="">All Review Statuses</option>
            {filters.review_statuses.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
          <button
            type="button"
            className={`btn btn-sm ${overdueOnly ? 'btn-danger' : 'btn-secondary'}`}
            style={{ borderRadius: 999, padding: '7px 16px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
            onClick={() => { const next = !overdueOnly; setOverdueOnly(next); setQuickFilter(next ? 'overdue' : 'all'); }}
          >
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: overdueOnly ? '#fff' : '#ef4444' }} />
            {overdueOnly ? 'Overdue Active' : 'Overdue Only'}
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => { setDept(''); setBand(''); setStatus(''); setOverdueOnly(false); setQuickFilter('all'); setSearchParams({}); }}
          >
            Clear Filters
          </button>
          <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600, marginLeft: 'auto' }}>
            Showing <strong>{rows.length}</strong> of {stats.total} patients
          </span>
          {qParam && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: 999, padding: '4px 12px', fontSize: 12, color: '#1d4ed8', fontWeight: 600 }}>
              <span>Search query: "{qParam}"</span>
              <button
                type="button"
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#1d4ed8', fontWeight: 'bold', fontSize: 13, padding: 0 }}
                onClick={() => setSearchParams({})}
                title="Clear search query"
              >
                ✕
              </button>
            </div>
          )}
        </div>

        {loading ? (
          <div className="loading">Loading patient queue…</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Risk Score</th>
                  <th>Risk Band</th>
                  <th>Review Age</th>
                  <th>Review Status</th>
                  <th style={{ minWidth: 200 }}>Top 1–3 Risk Drivers</th>
                  <th>Recommended Actions</th>
                  <th>Department</th>
                  <th>Diagnosis</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, idx) => (
                  <tr key={r.id} className="clickable" onClick={() => openDrawer(r.id)}>
                    <td style={{ color: '#94a3b8', fontSize: 12 }}>{idx + 1}</td>
                    <td><RiskBar score={r.risk_score} /></td>
                    <td><BandBadge band={r.band} /></td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontSize: 13, fontWeight: 600 }}>{r.review_age_str}</span>
                        {r.is_overdue && (
                          <span className="badge badge-overdue">OVERDUE</span>
                        )}
                      </div>
                    </td>
                    <td>
                      {r.review_status === 'Pending Review'
                        ? <span className="badge badge-warn">{r.review_status}</span>
                        : r.review_status === 'Approved' || r.review_status === 'Reviewed'
                        ? <span className="badge badge-ok">{r.review_status}</span>
                        : r.review_status === 'Rejected'
                        ? <span className="badge badge-high">{r.review_status}</span>
                        : <span className="badge badge-grey">{r.review_status}</span>
                      }
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {r.drivers && r.drivers.slice(0, 3).map((d, i) => (
                          <span key={i} style={{
                            fontSize: 11,
                            background: '#fef3c7',
                            color: '#92400e',
                            padding: '2px 8px',
                            borderRadius: 4,
                            whiteSpace: 'nowrap',
                            display: 'inline-block',
                            maxWidth: 240,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis'
                          }}>
                            <strong>{d.label}:</strong> {d.value}
                          </span>
                        ))}
                        {(!r.drivers || r.drivers.length === 0) && <span style={{ color: '#94a3b8', fontSize: 12 }}>Not available</span>}
                      </div>
                    </td>
                    <td>
                      <span className="badge badge-info" style={{ fontWeight: 600 }}>
                        {r.action_count || 0} {r.action_count === 1 ? 'action' : 'actions'}
                      </span>
                    </td>
                    <td style={{ fontSize: 13 }}>{r.department || 'Not available'}</td>
                    <td style={{ fontSize: 13 }}>{r.primary_diag || 'Not available'}</td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <button
                        className="btn btn-primary btn-sm"
                        style={{ marginRight: 6 }}
                        onClick={e => { e.stopPropagation(); openDrawer(r.id) }}
                      >
                        Quick Review
                      </button>
                      <button
                        className="btn btn-secondary btn-sm"
                        onClick={e => { e.stopPropagation(); navigate(`/patients/${r.id}`) }}
                      >
                        Full Page ↗
                      </button>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr><td colSpan={10} style={{ textAlign: 'center', color: '#94a3b8', padding: 32 }}>No patients match the selected filters.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Dedicated Patient Review Slide-over Panel (Drawer) */}
      {selectedPatientId && (
        <div className="drawer-overlay" onClick={closeDrawer}>
          <div className="drawer-content" onClick={e => e.stopPropagation()}>
            <div className="drawer-header">
              <div>
                <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Patient #{selectedPatientId} Review Panel</h3>
                <span style={{ fontSize: 11, opacity: 0.85, color: '#94a3b8', display: 'block', marginTop: 2 }}>
                  Patient Risk Review Panel
                </span>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => navigate(`/patients/${selectedPatientId}`)}
                  title="Expand to Full Dedicated Clinician Review Page"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 14px',
                    borderRadius: 8,
                    background: 'rgba(255, 255, 255, 0.12)',
                    border: '1px solid rgba(255, 255, 255, 0.25)',
                    color: '#ffffff',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                    transition: 'all 0.2s',
                  }}
                  onMouseEnter={e => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.22)'}
                  onMouseLeave={e => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.12)'}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
                    <polyline points="15 3 21 3 21 9" />
                    <line x1="10" y1="14" x2="21" y2="3" />
                  </svg>
                  <span>Full Review Page</span>
                </button>
                <button
                  type="button"
                  onClick={closeDrawer}
                  title="Close panel"
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: '50%',
                    background: 'rgba(255, 255, 255, 0.08)',
                    border: 'none',
                    color: '#cbd5e1',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    fontSize: 15,
                    fontWeight: 'bold',
                    transition: 'all 0.2s',
                  }}
                  onMouseEnter={e => { e.currentTarget.style.background = 'rgba(239, 68, 68, 0.35)'; e.currentTarget.style.color = '#fff' }}
                  onMouseLeave={e => { e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)'; e.currentTarget.style.color = '#cbd5e1' }}
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="drawer-body">
              {drawerLoading ? (
                <div className="loading">Loading clinical details…</div>
              ) : drawerData && (
                <>
                  {/* Full Page Navigation Card */}
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '12px 18px',
                    background: '#ffffff',
                    borderRadius: 12,
                    border: '1px solid #e2e8f0',
                    marginBottom: 14,
                    boxShadow: '0 2px 6px rgba(0,0,0,0.02)'
                  }}>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>Looking for full EHR encounter history?</div>
                      <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>Open longitudinal clinical timeline, lab tests, RAG protocol guidelines &amp; discharge summary</div>
                    </div>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => navigate(`/patients/${selectedPatientId}`)}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, padding: '7px 16px', whiteSpace: 'nowrap' }}
                    >
                      <span>Open Full Page</span>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <polyline points="9 18 15 12 9 6" />
                      </svg>
                    </button>
                  </div>
                  {/* Risk Banner */}
                  <div className={`card ${drawerData.patient.band === 'High' ? 'band-high' : drawerData.patient.band === 'Medium' ? 'band-medium' : 'band-low'}`} style={{ padding: 14 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                      <div>
                        <span style={{ fontSize: 22, fontWeight: 800 }}>{(drawerData.patient.risk_score * 100).toFixed(1)}%</span>
                        &nbsp;<span className={`badge ${drawerData.patient.band === 'High' ? 'badge-high' : drawerData.patient.band === 'Medium' ? 'badge-medium' : 'badge-low'}`}>{drawerData.patient.band} Risk</span>
                      </div>
                      <div>
                        <strong>Status: </strong>
                        <span className={drawerData.patient.review_status === 'Pending Review' ? 'badge badge-warn' : drawerData.patient.review_status === 'Approved' ? 'badge badge-ok' : 'badge badge-grey'}>
                          {drawerData.patient.review_status}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Top SHAP Drivers */}
                  <div className="card" style={{ padding: 14 }}>
                    <div className="card-title" style={{ fontSize: 14, marginBottom: 10 }}>Key Risk-Increasing Drivers (SHAP)</div>
                    <ul className="drivers-list">
                      {drawerData.patient.drivers && drawerData.patient.drivers.length > 0 ? (
                        drawerData.patient.drivers.slice(0, 3).map((d, i) => (
                          <li key={i}>
                            <strong>{d.label}:</strong> {d.value}
                            <span style={{ marginLeft: 8, fontSize: 11, color: '#d97706' }}>
                              ↑ impact +{(d.shap * 100).toFixed(2)}
                            </span>
                          </li>
                        ))
                      ) : (
                        <li style={{ color: '#94a3b8' }}>No significant risk drivers.</li>
                      )}
                    </ul>
                  </div>

                  {/* Structured Patient Indicators */}
                  <div className="card" style={{ padding: 14 }}>
                    <div className="card-title" style={{ fontSize: 14, marginBottom: 10 }}>Structured Clinical Indicators</div>
                    <div className="indicator-grid">
                      <div className="indicator-item">
                        <div className="indicator-label">Age Group</div>
                        <div className="indicator-value">{drawerData.patient.age_group || 'Not available'}</div>
                      </div>
                      <div className="indicator-item">
                        <div className="indicator-label">LOS (Days)</div>
                        <div className="indicator-value">{drawerData.patient.time_in_hospital ? `${drawerData.patient.time_in_hospital} d` : 'Not available'}</div>
                      </div>
                      <div className="indicator-item">
                        <div className="indicator-label">Diagnosis</div>
                        <div className="indicator-value">{drawerData.patient.primary_diag || 'Not available'}</div>
                      </div>
                      <div className="indicator-item">
                        <div className="indicator-label">ICD-9 Code</div>
                        <div className="indicator-value">{drawerData.patient.diag_code || 'Not available'}</div>
                      </div>
                      <div className="indicator-item">
                        <div className="indicator-label">Total Meds</div>
                        <div className="indicator-value">{drawerData.patient.num_medications ?? 'Not available'}</div>
                      </div>
                      <div className="indicator-item">
                        <div className="indicator-label">Meds Changed</div>
                        <div className="indicator-value">{drawerData.patient.med_changed ? 'Yes' : 'No'}</div>
                      </div>
                      <div className="indicator-item">
                        <div className="indicator-label">Prior Inpatient</div>
                        <div className="indicator-value">{drawerData.patient.number_inpatient ?? 0}</div>
                      </div>
                      <div className="indicator-item">
                        <div className="indicator-label">Prior ER</div>
                        <div className="indicator-value">{drawerData.patient.number_emergency ?? 0}</div>
                      </div>
                      <div className="indicator-item">
                        <div className="indicator-label">A1C Tested</div>
                        <div className="indicator-value">{drawerData.patient.a1c_tested ? 'Yes' : 'No'}</div>
                      </div>
                      <div className="indicator-item">
                        <div className="indicator-label">A1C Result</div>
                        <div className="indicator-value">
                          {drawerData.patient.a1c_result_gt8 ? '>8%' : drawerData.patient.a1c_result_gt7 ? '>7%' : 'Normal/None'}
                        </div>
                      </div>
                      <div className="indicator-item">
                        <div className="indicator-label">Discharge Group</div>
                        <div className="indicator-value">{drawerData.patient.discharge_group || 'Home'}</div>
                      </div>
                      <div className="indicator-item">
                        <div className="indicator-label">Department</div>
                        <div className="indicator-value">{drawerData.patient.department || '—'}</div>
                      </div>
                    </div>
                  </div>

                  {/* Recommended Interventions */}
                  <div className="card" style={{ padding: 14 }}>
                    <div className="card-title" style={{ fontSize: 14, marginBottom: 10 }}>Recommended Interventions & Guideline Evidence</div>
                    {drawerData.interventions.length === 0 ? (
                      <p style={{ color: '#94a3b8', fontSize: 13 }}>No interventions generated for this patient.</p>
                    ) : (
                      drawerData.interventions.map(inv => {
                        const isSelected = approvedIds.includes(inv.id)
                        return (
                          <div key={inv.id} className={`inv-card ${isSelected ? 'selected' : ''}`}>
                            <div className="inv-header">
                              <div>
                                <div className="inv-action">{inv.action}</div>
                                <div className="inv-meta">
                                  Owner: <strong>{inv.owner}</strong> &nbsp;|&nbsp;
                                  Priority: <PriorityBadge p={inv.priority} /> &nbsp;|&nbsp;
                                  Due: {inv.due_date} &nbsp;|&nbsp;
                                  Status: <span className="badge badge-info">{inv.status}</span>
                                </div>
                              </div>
                              {drawerData.patient.review_status === 'Pending Review' && !submitted && (
                                <label className="check-row" onClick={e => e.stopPropagation()}>
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={() => {
                                      setDecision('approve_subset')
                                      setApprovedIds(prev =>
                                        prev.includes(inv.id)
                                          ? prev.filter(x => x !== inv.id)
                                          : [...prev, inv.id]
                                      )
                                    }}
                                  />
                                  <span style={{ fontSize: 13, fontWeight: 600 }}>Approve</span>
                                </label>
                              )}
                            </div>
                            {inv.evidence && inv.evidence.length > 0 ? (
                              inv.evidence.map((e, idx) => (
                                <div key={idx} className="evidence-box">
                                  <strong>Guideline Evidence:</strong> "{e.text}"
                                  <cite>Source: {e.source} — {e.section}</cite>
                                </div>
                              ))
                            ) : (
                              <div className="evidence-box" style={{ background: '#f8fafc', borderColor: '#cbd5e1', color: '#64748b' }}>
                                No supporting guideline found.
                              </div>
                            )}
                          </div>
                        )
                      })
                    )}
                  </div>

                  {/* Clinician Review Actions (Pending Review) */}
                  {drawerData.patient.review_status === 'Pending Review' && !submitted && (
                    <div className="card" style={{ padding: 14, border: '2px solid #e94560' }}>
                      <div className="card-title" style={{ fontSize: 14, marginBottom: 12 }}>Clinician Sign-Off & Plan Authorization</div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                        <div>
                          <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 4 }}>
                            Clinician Name *
                          </label>
                          <input
                            type="text"
                            value={reviewer}
                            onChange={e => setReviewer(e.target.value)}
                            placeholder="e.g. Dr. Jane Smith, MD"
                            style={{ maxWidth: 360 }}
                          />
                        </div>

                        <div>
                          <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 6 }}>
                            Decision
                          </label>
                          <div style={{ display: 'flex', gap: 10 }}>
                            <button
                              className={`btn ${decision === 'approve_all' ? 'btn-primary' : 'btn-secondary'} btn-sm`}
                              onClick={() => {
                                setDecision('approve_all')
                                setApprovedIds(drawerData.interventions.map(i => i.id))
                              }}
                            >
                              Approve All
                            </button>
                            <button
                              className={`btn ${decision === 'approve_subset' ? 'btn-primary' : 'btn-secondary'} btn-sm`}
                              onClick={() => setDecision('approve_subset')}
                            >
                              Approve Selected
                            </button>
                            <button
                              className={`btn ${decision === 'reject' ? 'btn-danger' : 'btn-secondary'} btn-sm`}
                              onClick={() => setDecision('reject')}
                            >
                              Reject All
                            </button>
                          </div>
                        </div>

                        {(decision === 'approve_subset' || decision === 'reject') && (
                          <div>
                            <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 4, color: '#dc2626' }}>
                              Clinical Reason * (Required for edits / rejections)
                            </label>
                            <textarea
                              rows={2}
                              value={reason}
                              onChange={e => setReason(e.target.value)}
                              placeholder="State clinical rationale (e.g. patient already enrolled with outside home care)..."
                            />
                          </div>
                        )}

                        <div>
                          <button
                            className="btn btn-success"
                            disabled={submitting}
                            onClick={handleDrawerReview}
                          >
                            {submitting ? 'Submitting…' : 'Authorize & Sign Decision'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Review Audit History */}
                  {drawerData.reviews && drawerData.reviews.length > 0 && (
                    <div className="card" style={{ padding: 14 }}>
                      <div className="card-title" style={{ fontSize: 14, marginBottom: 8 }}>Audit Decision Log</div>
                      {drawerData.reviews.map((r, i) => (
                        <div key={i} style={{ padding: 8, background: '#f8fafc', borderRadius: 6, marginBottom: 6, fontSize: 12 }}>
                          <strong>{r.reviewer}</strong> — <em>{r.decision}</em> on {r.timestamp?.slice(0, 16).replace('T', ' ')}
                          {r.reason && <div style={{ color: '#475569', marginTop: 2 }}>Rationale: {r.reason}</div>}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Post-Approval Editable Structured Discharge Summary */}
                  {(submitted || drawerData.patient.review_status === 'Approved' || drawerData.patient.review_status === 'Reviewed') && summary && (
                    <div className="card" style={{ padding: 14 }}>
                      <div className="card-title" style={{ fontSize: 14, marginBottom: 8 }}>Structured Discharge Summary (Editable)</div>
                      <textarea
                        rows={16}
                        value={summary}
                        onChange={e => setSummary(e.target.value)}
                        style={{ fontFamily: 'monospace', fontSize: 12, lineHeight: 1.5 }}
                      />
                      <div style={{ marginTop: 8, display: 'flex', gap: 10, alignItems: 'center' }}>
                        <button className="btn btn-primary btn-sm" onClick={handleSaveSummary}>
                          Save Summary
                        </button>
                        {summarySaved && <span style={{ color: '#22c55e', fontSize: 13, fontWeight: 700 }}>✓ Saved</span>}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
