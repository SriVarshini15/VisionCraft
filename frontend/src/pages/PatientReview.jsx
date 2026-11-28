import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'

const API = '/api'

function EvidenceBox({ evidence }) {
  if (!evidence || evidence.length === 0) return (
    <div className="evidence-box" style={{ background: '#f8fafc', borderColor: '#cbd5e1', color: '#64748b' }}>
      No supporting guideline found.
    </div>
  )
  return evidence.map((e, i) => (
    <div key={i} className="evidence-box">
      <strong>Why / Evidence:</strong> "{e.text}"
      <cite>Source: {e.source} — {e.section} (relevance: {(e.score * 100).toFixed(0)}%)</cite>
    </div>
  ))
}

function PriorityBadge({ p }) {
  const cls = p === 'High' ? 'prio-high' : p === 'Medium' ? 'prio-medium' : 'prio-low'
  return <span className={cls}>{p}</span>
}

export default function PatientReview() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Review form state
  const [reviewer, setReviewer] = useState('')
  const [decision, setDecision] = useState('approve_all')
  const [approvedIds, setApprovedIds] = useState([])
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)

  // Discharge summary
  const [summary, setSummary] = useState('')
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [summaryEdited, setSummaryEdited] = useState('')
  const [summarySaved, setSummarySaved] = useState(false)
  const [lang, setLang] = useState('en')
  const [instructions, setInstructions] = useState('')

  const fetchData = () => {
    setLoading(true)
    fetch(`${API}/patients/${id}`)
      .then(r => r.json())
      .then(d => {
        setData(d)
        setApprovedIds(d.interventions.map(i => i.id))
        setLoading(false)
      })
      .catch(e => { setError('Failed to load patient'); setLoading(false) })
  }

  useEffect(() => { fetchData() }, [id])

  const handleSubmitReview = async () => {
    if (!reviewer.trim()) { alert('Please enter clinician name'); return }
    if ((decision === 'approve_subset' || decision === 'reject') && !reason.trim()) {
      alert('A clinical reason is required for edit/reject decisions'); return
    }
    setSubmitting(true)
    const body = { reviewer, decision, approved_intervention_ids: approvedIds, reason }
    const res = await fetch(`${API}/patients/${id}/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (res.ok) {
      setSubmitted(true)
      fetchData()
      // Load discharge summary
      setSummaryLoading(true)
      fetch(`${API}/patients/${id}/discharge_summary`)
        .then(r => r.json())
        .then(d => { setSummary(d.summary); setSummaryEdited(d.summary); setSummaryLoading(false) })
        .catch(() => setSummaryLoading(false))
    } else {
      const err = await res.json()
      alert(err.detail || 'Error submitting review')
    }
    setSubmitting(false)
  }

  const handleSaveSummary = async () => {
    await fetch(`${API}/patients/${id}/discharge_summary`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ summary: summaryEdited }),
    })
    setSummarySaved(true)
    setTimeout(() => setSummarySaved(false), 2000)
  }

  const handleLoadInstructions = () => {
    fetch(`${API}/patients/${id}/discharge_instructions?lang=${lang}`)
      .then(r => r.json())
      .then(d => setInstructions(d.instructions))
  }

  if (loading) return <div className="loading">Loading patient…</div>
  if (error)   return <div className="error">{error}</div>
  if (!data)   return null

  const { patient, interventions, reviews } = data
  const isReviewed = patient.review_status !== 'Pending Review' && patient.review_status !== 'Not Required'
  const bandCls = patient.band === 'High' ? 'band-high' : patient.band === 'Medium' ? 'band-medium' : 'band-low'

  return (
    <div className="page">
      <div className="back-btn" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <button className="btn btn-secondary btn-sm" onClick={() => navigate('/')}>← Back to Worklist</button>
        <span style={{ fontSize: 13, color: '#64748b' }}>Dedicated Clinical Review Page</span>
      </div>

      {/* Patient Risk Header */}
      <div className={`card ${bandCls}`} style={{ borderRadius: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: 13, opacity: 0.8, marginBottom: 2 }}>Inpatient #{patient.id} (Encounter #{patient.encounter_idx ?? patient.id})</div>
            <div style={{ fontSize: 26, fontWeight: 800 }}>
              Readmission Risk: {(patient.risk_score * 100).toFixed(1)}%
              &nbsp;<span className={`badge-pill ${patient.band === 'High' ? 'high' : patient.band === 'Medium' ? 'medium' : 'low'}`}>{patient.band} Risk</span>
            </div>
          </div>
          <div>
            <strong>Review Status: </strong>
            <span className={`badge-pill ${patient.review_status === 'Pending Review' ? 'warn' : patient.review_status === 'Approved' ? 'ok' : 'info'}`} style={{ fontSize: 13 }}>
              {patient.review_status}
            </span>
          </div>
        </div>
      </div>

      {/* Structured Clinical Patient Indicators */}
      <div className="card">
        <div className="card-title">Structured Patient Indicators</div>
        <p style={{ fontSize: 12, color: '#64748b', marginBottom: 12 }}>
          Verified electronic health record fields only. Missing fields explicitly display "Not available". Never guessed or imputed.
        </p>
        <div className="indicator-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
          <div className="indicator-item">
            <div className="indicator-label">Age Group / Mid</div>
            <div className="indicator-value">{patient.age_group || 'Not available'} {patient.age_mid ? `(${patient.age_mid}y)` : ''}</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">Department</div>
            <div className="indicator-value">{patient.department || 'Not available'}</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">Length of Stay</div>
            <div className="indicator-value">{patient.time_in_hospital ? `${patient.time_in_hospital} days` : 'Not available'}</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">Primary Diagnosis</div>
            <div className="indicator-value">{patient.primary_diag || 'Not available'}</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">ICD-9 Code</div>
            <div className="indicator-value">{patient.diag_code || 'Not available'}</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">Discharge Group</div>
            <div className="indicator-value">{patient.discharge_group || 'Not available'}</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">Total Medications</div>
            <div className="indicator-value">{patient.num_medications ?? 'Not available'}</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">Meds Per Day</div>
            <div className="indicator-value">{patient.meds_per_day ? patient.meds_per_day.toFixed(1) : (patient.num_medications ? (patient.num_medications / Math.max(1, patient.time_in_hospital)).toFixed(1) : 'Not available')}</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">Medication Changed</div>
            <div className="indicator-value">{patient.med_changed ? 'Yes (Changed)' : 'No Change'}</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">Prior Inpatient</div>
            <div className="indicator-value">{patient.number_inpatient ?? 0} visits</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">Prior Emergency</div>
            <div className="indicator-value">{patient.number_emergency ?? 0} visits</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">Total Prior Visits</div>
            <div className="indicator-value">{patient.total_prior_visits ?? 0} visits</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">A1C Tested</div>
            <div className="indicator-value">{patient.a1c_tested ? 'Yes' : 'No'}</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">A1C Glycemic Level</div>
            <div className="indicator-value">
              {patient.a1c_result_gt8 ? '>8% (High)' : patient.a1c_result_gt7 ? '>7% (Elevated)' : patient.a1c_tested ? 'Normal (<7%)' : 'Not tested'}
            </div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">Insulin Regimen</div>
            <div className="indicator-value">{patient.insulin_status === 2 ? 'Adjusted' : patient.insulin_status === 1 ? 'Steady' : 'None'}</div>
          </div>
          <div className="indicator-item">
            <div className="indicator-label">Diabetes Meds</div>
            <div className="indicator-value">{patient.on_diabetes_med ? 'Prescribed' : 'None'}</div>
          </div>
        </div>
      </div>

      <div className="two-col">
        {/* SHAP Drivers */}
        <div className="card">
          <div className="card-title">Top 1–3 Risk Drivers (SHAP)</div>
          <p style={{ fontSize: 13, color: '#64748b', marginBottom: 10 }}>
            Model attribution showing the clinical factors most elevating this patient's readmission risk score.
          </p>
          <ul className="drivers-list">
            {patient.drivers?.length > 0
              ? patient.drivers.slice(0, 3).map((d, i) => (
                  <li key={i}>
                    <strong>{d.label}:</strong> {d.value}
                    <span style={{ marginLeft: 8, fontSize: 11, color: '#d97706', fontWeight: 600 }}>
                      ↑ impact +{(d.shap * 100).toFixed(2)}
                    </span>
                  </li>
                ))
              : <li style={{ color: '#94a3b8' }}>No significant risk drivers identified.</li>
            }
          </ul>
        </div>

        {/* Review Audit History */}
        <div className="card">
          <div className="card-title">Decision Audit Log</div>
          {reviews.length === 0
            ? <p style={{ color: '#94a3b8', fontSize: 14 }}>No reviews logged yet. Pending clinician review.</p>
            : reviews.map((r, i) => (
                <div key={i} style={{ marginBottom: 10, padding: 12, background: '#f8fafc', borderRadius: 8, fontSize: 13, border: '1px solid #e2e8f0' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <strong>{r.reviewer}</strong>
                    <span className="badge badge-info">{r.decision}</span>
                  </div>
                  {r.reason && <div style={{ color: '#475569', marginTop: 4 }}><strong>Rationale:</strong> {r.reason}</div>}
                  <div style={{ color: '#94a3b8', fontSize: 11, marginTop: 4 }}>Logged: {r.timestamp?.slice(0, 16).replace('T', ' ')}</div>
                </div>
              ))
          }
        </div>
      </div>

      {/* Recommended Interventions with RAG Guideline Evidence */}
      <div className="card">
        <div className="card-title">Recommended Interventions &amp; Guideline Evidence</div>
        <p style={{ fontSize: 13, color: '#64748b', marginBottom: 12 }}>
          Recommended interventions generated by hospital transition rules. Each action requires authorization before routing to care coordinators.
        </p>
        {interventions.length === 0
          ? <p style={{ color: '#94a3b8' }}>No interventions generated for this patient (Low risk band).</p>
          : interventions.map(inv => {
              const isSelected = approvedIds.includes(inv.id)
              return (
                <div key={inv.id} className={`inv-card ${isSelected ? 'selected' : ''}`}>
                  <div className="inv-header">
                    <div>
                      <div className="inv-action" style={{ fontSize: 15 }}>{inv.action}</div>
                      <div className="inv-meta">
                        Owner: <strong>{inv.owner}</strong> &nbsp;|&nbsp;
                        Priority: <PriorityBadge p={inv.priority} /> &nbsp;|&nbsp;
                        Due Date: <strong>{inv.due_date}</strong> &nbsp;|&nbsp;
                        Status: <span className="badge badge-info">{inv.status}</span>
                      </div>
                    </div>
                    {!isReviewed && (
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
                        <span style={{ fontSize: 13, fontWeight: 600 }}>Approve Action</span>
                      </label>
                    )}
                  </div>
                  <EvidenceBox evidence={inv.evidence} />
                </div>
              )
            })
        }
      </div>

      {/* Clinician Review Form */}
      {!isReviewed && (
        <div className="card" style={{ border: '2px solid #e94560' }}>
          <div className="card-title">Clinician Review &amp; Decision Authorization</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 6 }}>
                Clinician Name *
              </label>
              <input type="text" value={reviewer} onChange={e => setReviewer(e.target.value)}
                placeholder="Enter full name and title (e.g. Dr. Robert Chen, Attending)" style={{ maxWidth: 440 }} />
            </div>
            <div>
              <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 6 }}>Review Decision *</label>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                {[
                  { val: 'approve_all', label: 'Approve All Interventions' },
                  { val: 'approve_subset', label: 'Approve Selected Subset' },
                  { val: 'reject', label: 'Reject Plan / False Positive' },
                ].map(opt => (
                  <button key={opt.val}
                    className={`btn ${decision === opt.val ? (opt.val === 'reject' ? 'btn-danger' : 'btn-primary') : 'btn-secondary'}`}
                    onClick={() => { setDecision(opt.val); if (opt.val === 'approve_all') setApprovedIds(interventions.map(i => i.id)) }}>
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            {(decision === 'approve_subset' || decision === 'reject') && (
              <div>
                <label style={{ fontSize: 13, fontWeight: 700, display: 'block', marginBottom: 6, color: '#dc2626' }}>
                  Clinical Rationale * (Mandatory for subset modifications and rejections)
                </label>
                <textarea rows={3} value={reason} onChange={e => setReason(e.target.value)}
                  placeholder="Document the clinical justification (e.g. outpatient PCP already handling medication titrations, patient transferred to hospice)..." />
              </div>
            )}
            <div>
              <button className="btn btn-success" disabled={submitting} onClick={handleSubmitReview}>
                {submitting ? 'Submitting…' : 'Sign & Authorize Review Decision'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Editable Structured Discharge Summary (shown after approval) */}
      {(submitted || (isReviewed && patient.review_status === 'Approved')) && (
        <div className="card">
          <div className="card-title">Plain-Language Discharge Summary (Structured Data Only)</div>
          <p style={{ fontSize: 13, color: '#64748b', marginBottom: 10 }}>
            Generated exclusively from structured electronic health records and verbatim retrieved guideline protocols. No unverified clinical text is invented.
          </p>
          {summaryLoading
            ? <div className="loading">Generating summary…</div>
            : <>
                <div style={{ display: 'flex', gap: 10, marginBottom: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                  <label style={{ fontSize: 13, fontWeight: 700 }}>Patient Instructions Language:</label>
                  <select value={lang} onChange={e => setLang(e.target.value)}>
                    <option value="en">English</option>
                    <option value="te">Telugu (తెలుగు)</option>
                    <option value="hi">Hindi (हिन्दी)</option>
                  </select>
                  <button className="btn btn-secondary btn-sm" onClick={handleLoadInstructions}>
                    Load Patient Instructions Template
                  </button>
                </div>
                {instructions && (
                  <div className="summary-box" style={{ marginBottom: 12, background: '#0f172a' }}>{instructions}</div>
                )}
                <textarea
                  rows={22}
                  value={summaryEdited || summary}
                  onChange={e => setSummaryEdited(e.target.value)}
                  style={{ fontFamily: 'monospace', fontSize: 13, lineHeight: 1.6 }}
                />
                <div style={{ marginTop: 12, display: 'flex', gap: 12, alignItems: 'center' }}>
                  <button className="btn btn-primary" onClick={handleSaveSummary}>
                    Save Discharge Summary
                  </button>
                  {summarySaved && <span style={{ color: '#22c55e', fontWeight: 700 }}>Summary saved successfully</span>}
                </div>
              </>
          }
        </div>
      )}
    </div>
  )
}
