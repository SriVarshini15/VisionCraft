import { useState } from 'react'
import { useNavigate } from 'react-router-dom'

const API = '/api'

const DEPARTMENTS = [
  'Cardiology','InternalMedicine','Emergency/Trauma','Family/GeneralPractice',
  'Surgery-General','Orthopedics','Orthopedics-Reconstructive','Radiologist','Other','Unknown',
]
const DIAG_GROUPS = [
  'Circulatory','Diabetes','Respiratory','Genitourinary','Injury','Musculoskeletal','Neoplasm','Other',
]
const DISCHARGE_GROUPS = ['Home','Facility','Left AMA','Other']

// ─── SVG Semi-Circle Risk Gauge ───────────────────────────────────────────────
function RiskGauge({ score, band }) {
  const pct = Math.min(1, Math.max(0, score || 0))
  const r = 68
  const cx = 100
  const cy = 92

  // 180° = 0% (left), 90° = 50% (top), 0° = 100% (right)
  const angleDeg = 180 - pct * 180
  const rad = (angleDeg * Math.PI) / 180

  const tipX = cx + r * Math.cos(rad)
  const tipY = cy - r * Math.sin(rad)

  const pt = (t) => {
    const a = (180 - t * 180) * (Math.PI / 180)
    return {
      x: (cx + r * Math.cos(a)).toFixed(2),
      y: (cy - r * Math.sin(a)).toFixed(2)
    }
  }

  const p0   = pt(0)
  const pMed = pt(0.48)
  const pHi  = pt(0.60)
  const p100 = pt(1.0)

  const bandColor = band === 'High' ? '#e11d48' : band === 'Medium' ? '#d97706' : '#10b981'
  const bandGradientStart = band === 'High' ? '#fb7185' : band === 'Medium' ? '#fde047' : '#6ee7b7'

  return (
    <div style={{ position: 'relative', width: '100%', maxWidth: 220, margin: '0 auto' }}>
      <svg viewBox="0 0 200 120" style={{ width: '100%', display: 'block', overflow: 'visible' }}>
        <defs>
          <linearGradient id={`gaugeGrad-${band}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={bandGradientStart} />
            <stop offset="100%" stopColor={bandColor} />
          </linearGradient>
          <filter id="gaugeShadow" x="-30%" y="-30%" width="160%" height="160%">
            <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor="#0f172a" floodOpacity="0.2" />
          </filter>
        </defs>

        {/* ── Base Track Underlay ──────────────────────────── */}
        <path
          d={`M ${p0.x} ${p0.y} A ${r} ${r} 0 0 1 ${p100.x} ${p100.y}`}
          fill="none"
          stroke="#f1f5f9"
          strokeWidth="13"
          strokeLinecap="round"
        />

        {/* ── Segment 1: Low Risk (<48%) ──────────────────── */}
        <path
          d={`M ${p0.x} ${p0.y} A ${r} ${r} 0 0 1 ${pMed.x} ${pMed.y}`}
          fill="none"
          stroke="#dcfce7"
          strokeWidth="13"
          strokeLinecap="round"
        />

        {/* ── Segment 2: Medium Risk (48–59%) ──────────────── */}
        <path
          d={`M ${pMed.x} ${pMed.y} A ${r} ${r} 0 0 1 ${pHi.x} ${pHi.y}`}
          fill="none"
          stroke="#fef3c7"
          strokeWidth="13"
          strokeLinecap="butt"
        />

        {/* ── Segment 3: High Risk (≥60%) ─────────────────── */}
        <path
          d={`M ${pHi.x} ${pHi.y} A ${r} ${r} 0 0 1 ${p100.x} ${p100.y}`}
          fill="none"
          stroke="#fee2e2"
          strokeWidth="13"
          strokeLinecap="round"
        />

        {/* ── Zone Divider Ticks (Crisp White Separators) ──── */}
        {[0.48, 0.60].map((tVal, i) => {
          const a = (180 - tVal * 180) * (Math.PI / 180)
          const x1 = (cx + (r - 8) * Math.cos(a)).toFixed(2)
          const y1 = (cy - (r - 8) * Math.sin(a)).toFixed(2)
          const x2 = (cx + (r + 8) * Math.cos(a)).toFixed(2)
          const y2 = (cy - (r + 8) * Math.sin(a)).toFixed(2)
          return (
            <line
              key={i}
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="#ffffff"
              strokeWidth="2.5"
              strokeLinecap="butt"
            />
          )
        })}

        {/* ── Active Filled Progress Arc ──────────────────── */}
        {pct > 0.01 && (
          <path
            d={`M ${p0.x} ${p0.y} A ${r} ${r} 0 0 1 ${tipX.toFixed(2)} ${tipY.toFixed(2)}`}
            fill="none"
            stroke={`url(#gaugeGrad-${band})`}
            strokeWidth="13"
            strokeLinecap="round"
          />
        )}

        {/* ── Active Tip Dial Knob ───────────────────────── */}
        {pct > 0.02 && (
          <g filter="url(#gaugeShadow)">
            <circle
              cx={tipX.toFixed(2)}
              cy={tipY.toFixed(2)}
              r="8"
              fill="#ffffff"
              stroke={bandColor}
              strokeWidth="3.5"
            />
            <circle
              cx={tipX.toFixed(2)}
              cy={tipY.toFixed(2)}
              r="2.8"
              fill={bandColor}
            />
          </g>
        )}

        {/* ── Zone Labels: LOW, MED, HIGH ─────────────────── */}
        <text x="36" y="112" textAnchor="middle" fontSize="10" fontWeight="700" fill="#059669">
          LOW
        </text>
        <text x="108" y="14" textAnchor="middle" fontSize="10" fontWeight="700" fill="#d97706">
          MED
        </text>
        <text x="164" y="112" textAnchor="middle" fontSize="10" fontWeight="700" fill="#dc2626">
          HIGH
        </text>

        {/* ── Center Readout ──────────────────────────────── */}
        <text
          x={cx}
          y={cy - 12}
          textAnchor="middle"
          fontSize="9"
          fontWeight="700"
          fill="#64748b"
          letterSpacing="0.08em"
          fontFamily="system-ui,sans-serif"
        >
          PROBABILITY
        </text>
        <text
          x={cx}
          y={cy + 16}
          textAnchor="middle"
          fontSize="30"
          fontWeight="900"
          fill={bandColor}
          fontFamily="system-ui,sans-serif"
        >
          {(pct * 100).toFixed(1)}%
        </text>
      </svg>

      {/* ── Risk Band Pill Badge ────────────────────────── */}
      <div style={{ marginTop: 8 }}>
        <span className={`badge-pill ${band.toLowerCase()}`} style={{ fontSize: 12, padding: '5px 16px', fontWeight: 700 }}>
          {band} Risk Band
        </span>
      </div>

      {/* ── Risk Zone Legend Below Gauge ────────────────── */}
      <div style={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        gap: 12,
        marginTop: 8,
        fontSize: 10,
        fontWeight: 600,
        color: '#64748b'
      }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#10b981' }} />
          Low &lt;48%
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#f59e0b' }} />
          Med 48–59%
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#ef4444' }} />
          High ≥60%
        </span>
      </div>
    </div>
  )
}

// ─── Full Prediction Dashboard ─────────────────────────────────────────────────
function PredictionDashboard({ patient, prediction, interventions, navigate }) {
  if (!patient) return null
  const {
    readmission_window, days_estimate, urgency, risk_percentile,
    prob_7day, prob_14day, prob_30day, modifiable_factors, disclaimer
  } = prediction || {}

  const band      = patient.band || 'Low'
  const riskScore = patient.risk_score || 0
  const bandColor = band === 'High' ? '#e11d48' : band === 'Medium' ? '#d97706' : '#16a34a'
  const bandBg    = band === 'High' ? '#fff1f2' : band === 'Medium' ? '#fffbeb' : '#f0fdf4'
  const bandBorder= band === 'High' ? '#fecaca' : band === 'Medium' ? '#fde68a' : '#86efac'
  const urgColor  = urgency === 'Critical' ? '#e11d48' : urgency === 'High' ? '#d97706' : urgency === 'Moderate' ? '#0284c7' : '#16a34a'
  const urgBg     = urgency === 'Critical' ? '#fff1f2' : urgency === 'High' ? '#fffbeb' : urgency === 'Moderate' ? '#eff6ff' : '#f0fdf4'

  const maxShap   = patient.drivers?.length ? Math.max(...patient.drivers.map(d => d.shap || 0)) : 1

  return (
    <div>
      {/* ═══ ROW 1: Gauge · Window · Percentile ═══════════════════════════════ */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 16, marginBottom: 16 }}>

        {/* Gauge */}
        <div style={{ background: '#fff', borderRadius: 18, padding: '20px 16px', border: '1px solid #e2e8f0', textAlign: 'center' }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', letterSpacing: '0.08em', marginBottom: 8 }}>
            30-DAY READMISSION RISK
          </div>
          <RiskGauge score={riskScore} band={band} />
        </div>

        {/* Return Window */}
        <div style={{ background: bandBg, borderRadius: 18, padding: '20px 16px', border: `1.5px solid ${bandBorder}`, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', textAlign: 'center', gap: 8 }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', letterSpacing: '0.08em' }}>
            PREDICTED RETURN WINDOW
          </div>
          <div style={{ fontSize: 19, fontWeight: 900, color: bandColor, lineHeight: 1.3, marginTop: 4 }}>
            {readmission_window || 'Not available'}
          </div>
          <div style={{ fontSize: 12, color: '#475569' }}>
            ~<strong>{days_estimate}</strong> days post-discharge
          </div>
          <div style={{ padding: '4px 14px', borderRadius: 999, background: urgBg, border: `1px solid ${urgColor}40`, fontSize: 11, fontWeight: 700, color: urgColor }}>
            {urgency} Urgency
          </div>
        </div>

        {/* Population Rank */}
        <div style={{ background: '#fff', borderRadius: 18, padding: '20px 16px', border: '1px solid #e2e8f0', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', textAlign: 'center', gap: 6 }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: '#64748b', letterSpacing: '0.08em' }}>
            POPULATION RISK RANK
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 2, margin: '8px 0' }}>
            <span style={{ fontSize: 42, fontWeight: 900, color: bandColor, lineHeight: 1 }}>{risk_percentile}</span>
            <span style={{ fontSize: 18, fontWeight: 700, color: bandColor }}>th</span>
          </div>
          <div style={{ fontSize: 11, color: '#64748b' }}>Percentile</div>
          <div style={{ fontSize: 10, color: '#94a3b8' }}>vs. diabetic inpatient population</div>
          <div style={{ width: '100%', marginTop: 8, background: '#e2e8f0', borderRadius: 999, height: 6, overflow: 'hidden' }}>
            <div style={{ width: `${risk_percentile}%`, background: `linear-gradient(90deg,${bandColor}70,${bandColor})`, borderRadius: 999, height: 6 }} />
          </div>
        </div>
      </div>

      {/* ═══ ROW 2: Probability Timeline ═════════════════════════════════════ */}
      <div style={{ background: '#fff', borderRadius: 18, padding: '20px 24px', border: '1px solid #e2e8f0', marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 800, color: '#0f172a' }}>Readmission Probability Timeline</div>
            <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
              How likely is this patient to be readmitted at each horizon?
            </div>
          </div>
          <div style={{ padding: '4px 12px', background: '#eff6ff', borderRadius: 8, fontSize: 10, color: '#3b82f6', fontWeight: 600, border: '1px solid #bfdbfe' }}>
            XGBoost Model Output
          </div>
        </div>

        {[
          { label: 'By Day 7',  value: prob_7day,  note: 'Acute window estimate*',          color: band === 'High' ? '#fca5a5' : '#fde68a' },
          { label: 'By Day 14', value: prob_14day, note: 'Short-term window estimate*',      color: band === 'High' ? '#f87171' : '#fbbf24' },
          { label: 'By Day 30', value: prob_30day, note: 'Primary XGBoost classifier output',color: bandColor },
        ].map(({ label, value, note, color: barColor }) => (
          <div key={label} style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
              <div>
                <span style={{ fontSize: 13, fontWeight: 700, color: '#1e293b' }}>{label}</span>
                <span style={{ fontSize: 10, color: '#94a3b8', marginLeft: 10 }}>{note}</span>
              </div>
              <span style={{ fontSize: 15, fontWeight: 900, color: bandColor }}>{((value || 0) * 100).toFixed(1)}%</span>
            </div>
            <div style={{ background: '#f1f5f9', borderRadius: 999, height: 10, overflow: 'hidden' }}>
              <div style={{
                width: `${Math.round((value || 0) * 100)}%`,
                background: `linear-gradient(90deg, ${barColor}90, ${barColor})`,
                borderRadius: 999, height: 10,
                transition: 'width 1.4s cubic-bezier(.4,0,.2,1)'
              }} />
            </div>
          </div>
        ))}

        <div style={{ marginTop: 10, padding: '8px 12px', background: '#f8fafc', borderRadius: 10, fontSize: 10, color: '#94a3b8', lineHeight: 1.6 }}>
          * 7-day and 14-day figures are model-derived approximations using published clinical distribution ratios (~28% of 30-day readmissions occur in week 1; ~58% within 2 weeks).
        </div>
      </div>

      {/* ═══ ROW 3: SHAP Drivers ═════════════════════════════════════════════ */}
      {patient.drivers?.length > 0 && (
        <div style={{ background: '#fff', borderRadius: 18, padding: '20px 24px', border: '1px solid #e2e8f0', marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: '#0f172a', marginBottom: 2 }}>Top Risk Drivers — SHAP Feature Attribution</div>
          <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 16 }}>Which clinical factors are pushing this patient's readmission risk higher?</div>

          {patient.drivers.map((d, i) => {
            const pctBar = maxShap > 0 ? Math.round((d.shap / maxShap) * 100) : 0
            return (
              <div key={i} style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <div style={{ width: 28, height: 28, borderRadius: 8, background: '#fff7ed', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 800, color: '#d97706' }}>
                      {i + 1}
                    </div>
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#1e293b' }}>{d.label}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>Recorded value: <strong>{d.value}</strong></div>
                    </div>
                  </div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: '#d97706' }}>+{(d.shap * 100).toFixed(2)}</div>
                    <div style={{ fontSize: 10, color: '#94a3b8' }}>SHAP impact</div>
                  </div>
                </div>
                <div style={{ background: '#fef9f0', borderRadius: 999, height: 10, overflow: 'hidden' }}>
                  <div style={{
                    width: `${pctBar}%`,
                    background: 'linear-gradient(90deg, #fbbf2480, #d97706)',
                    borderRadius: 999, height: 10,
                    transition: 'width 1.2s cubic-bezier(.4,0,.2,1)'
                  }} />
                </div>
                <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 3, textAlign: 'right' }}>
                  {pctBar}% of top driver's contribution
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* ═══ ROW 4: Modifiable Risk Factors ═════════════════════════════════ */}
      {modifiable_factors?.length > 0 && (
        <div style={{ background: '#fff', borderRadius: 18, padding: '20px 24px', border: '1px solid #e2e8f0', marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: '#0f172a', marginBottom: 2 }}>Modifiable Risk Factors</div>
          <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 16 }}>
            Evidence-based protocol recommendations for identified risk factors. All recommendations require clinician approval before action.
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12 }}>
            {modifiable_factors.map((mf, i) => {
              const isHigh = mf.impact === 'High'
              return (
                <div key={i} style={{
                  padding: '14px 16px', borderRadius: 14,
                  border: `1px solid ${isHigh ? '#fecaca' : '#fde68a'}`,
                  background: isHigh ? '#fff5f5' : '#fffdf0'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8, gap: 8 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#1e293b', flex: 1 }}>{mf.factor}</span>
                    <span style={{
                      fontSize: 10, fontWeight: 700, padding: '2px 10px', borderRadius: 999, whiteSpace: 'nowrap',
                      background: isHigh ? '#fecaca' : '#fde68a',
                      color: isHigh ? '#b91c1c' : '#92400e'
                    }}>{mf.impact} Impact</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#475569', lineHeight: 1.5 }}>
                    Recommendation: {mf.recommendation}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* ═══ ROW 5: Interventions ═══════════════════════════════════════════ */}
      {interventions?.length > 0 && (
        <div style={{ background: '#fff', borderRadius: 18, padding: '20px 24px', border: '1px solid #e2e8f0', marginBottom: 16 }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: '#0f172a', marginBottom: 16 }}>
            Generated Care Coordination Actions
            <span style={{ marginLeft: 10, fontSize: 11, fontWeight: 600, color: '#d97706', background: '#fffbeb', border: '1px solid #fde68a', padding: '2px 10px', borderRadius: 999 }}>
              Awaiting Clinician Review
            </span>
          </div>
          {interventions.map((inv, i) => (
            <div key={inv.id || i} style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              padding: '12px 0', borderBottom: i < interventions.length - 1 ? '1px solid #f1f5f9' : 'none',
              gap: 12
            }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: 13, fontWeight: 600, color: '#1e293b' }}>{inv.action}</div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                  Due: <strong>{inv.due_date}</strong> · Owner: {inv.owner} · Priority: <strong style={{ color: inv.priority === 'High' ? '#e11d48' : '#d97706' }}>{inv.priority}</strong>
                </div>
              </div>
              <span className={`badge-pill ${inv.status === 'Approved' ? 'ok' : inv.status === 'Recommended' ? 'warn' : 'info'}`}>
                {inv.status}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* ═══ Action Buttons ════════════════════════════════════════════════ */}
      <div style={{ display: 'flex', gap: 12, marginTop: 20 }}>
        <button className="btn btn-primary" onClick={() => navigate(`/patients/${patient.id}`)}>
          Open Full Clinician Review ↗
        </button>
        <button className="btn btn-secondary" onClick={() => navigate('/')}>
          View Worklist
        </button>
        <button className="btn btn-secondary" onClick={() => navigate('/tracker')}>
          Go to Tracker
        </button>
      </div>
    </div>
  )
}

// ─── Main Page ─────────────────────────────────────────────────────────────────
export default function PatientIntake() {
  const navigate = useNavigate()

  const [patientIdInput, setPatientIdInput] = useState('')
  const [checking, setChecking]             = useState(false)
  const [checked, setChecked]               = useState(false)
  const [lookupResult, setLookupResult]     = useState(null)

  const [form, setForm] = useState({
    patient_id: '', department: 'Cardiology', age: 65, gender: 'Female',
    time_in_hospital: 5, num_medications: 14, num_lab_procedures: 38,
    num_procedures: 1, number_diagnoses: 7, number_inpatient: 2,
    number_emergency: 1, number_outpatient: 0, med_changed: true,
    on_diabetes_med: true, a1c_tested: true, a1c_level: 'gt8',
    insulin_status: 2, primary_diag_group: 'Circulatory',
    discharge_group: 'Home', admission_type: 'Emergency',
    admission_source: 'Emergency Room', race: 'Unknown',
  })

  const [submitting, setSubmitting]   = useState(false)
  const [intakeResult, setIntakeResult] = useState(null)
  const [errorMsg, setErrorMsg]       = useState('')

  const handleCheckPatient = async (e) => {
    e?.preventDefault()
    const id = parseInt(patientIdInput, 10)
    if (isNaN(id) || id <= 0) { setErrorMsg('Please enter a valid numeric Patient ID.'); return }
    setErrorMsg(''); setChecking(true); setChecked(false); setIntakeResult(null)
    try {
      const res  = await fetch(`${API}/patients/lookup?patient_id=${id}`)
      const data = await res.json()
      setLookupResult(data); setChecked(true)
      if (!data.exists) setForm(prev => ({ ...prev, patient_id: id }))
    } catch { setErrorMsg('Failed to reach the server. Please verify the backend is running.') }
    finally  { setChecking(false) }
  }

  const handleSubmitIntake = async (e) => {
    e.preventDefault()
    setErrorMsg('')

    // ── Pre-submit validation ──────────────────────────────────────
    const pid = typeof form.patient_id === 'number' ? form.patient_id : parseInt(form.patient_id, 10)
    if (!pid || isNaN(pid) || pid <= 0) {
      setErrorMsg('Patient ID is missing or invalid. Please complete Step 1 — Patient ID Lookup first.')
      return
    }
    const age = parseInt(form.age, 10)
    if (!age || age < 10 || age > 110) { setErrorMsg('Age must be between 10 and 110.'); return }
    const los = parseInt(form.time_in_hospital, 10)
    if (!los || los < 1) { setErrorMsg('Length of Stay must be at least 1 day.'); return }

    setSubmitting(true)
    try {
      const payload = {
        ...form,
        patient_id:         pid,
        age,
        time_in_hospital:   los,
        num_medications:    Math.max(0, parseInt(form.num_medications, 10)  || 0),
        num_lab_procedures: Math.max(0, parseInt(form.num_lab_procedures, 10) || 0),
        num_procedures:     Math.max(0, parseInt(form.num_procedures, 10)   || 0),
        number_diagnoses:   Math.max(1, parseInt(form.number_diagnoses, 10) || 1),
        number_inpatient:   Math.max(0, parseInt(form.number_inpatient, 10) || 0),
        number_emergency:   Math.max(0, parseInt(form.number_emergency, 10) || 0),
        number_outpatient:  Math.max(0, parseInt(form.number_outpatient, 10)|| 0),
        insulin_status:     parseInt(form.insulin_status, 10) || 0,
        med_changed:        !!form.med_changed,
        on_diabetes_med:    !!form.on_diabetes_med,
        a1c_tested:         !!form.a1c_tested,
      }
      const res = await fetch(`${API}/patients/intake`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      })
      if (!res.ok) {
        let detail = `Server error ${res.status}`
        try {
          const errData = await res.json()
          if (errData?.detail) {
            detail = Array.isArray(errData.detail)
              ? errData.detail.map(d => `${d.loc?.join('.')} — ${d.msg}`).join('; ')
              : String(errData.detail)
          }
        } catch {}
        throw new Error(detail)
      }
      setIntakeResult(await res.json())
    } catch (err) {
      setErrorMsg(err?.message || 'Error running model. Please check input fields and backend connection.')
    } finally {
      setSubmitting(false)
    }
  }

  const F = (key, val) => setForm(prev => ({ ...prev, [key]: val }))

  return (
    <div>
      {/* ─── Page Header ──────────────────────────────────────────────────── */}
      <div style={{ marginBottom: 20 }}>
        <h2 style={{ fontSize: 24, fontWeight: 900, color: '#0f172a', margin: 0 }}>
          Patient Readmission Prediction
        </h2>
        <p style={{ fontSize: 13, color: '#64748b', marginTop: 6 }}>
          Enter a patient ID to retrieve their existing risk profile, or provide clinical admission indicators for a real-time XGBoost readmission prediction — including probability timeline, return window estimate, and risk factor breakdown.
        </p>
      </div>

      {/* ─── Step 1: ID Verification ──────────────────────────────────────── */}
      <div className="card">
        <div className="card-header">
          <div className="card-title">Step 1 — Patient ID Lookup</div>
          <span className="pill-dropdown" style={{ cursor: 'default' }}>Database Verification Gate</span>
        </div>
        <form onSubmit={handleCheckPatient} style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 260 }}>
            <input
              type="number"
              placeholder="Enter Patient ID / MRN  (e.g. 3296, 12050, 99001)"
              value={patientIdInput}
              onChange={e => setPatientIdInput(e.target.value)}
              style={{ width: '100%', padding: '12px 18px', borderRadius: 999, border: '1px solid #cbd5e1', fontSize: 14, fontWeight: 600, outline: 'none', background: '#f8fbff' }}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={checking || !patientIdInput} style={{ padding: '12px 28px' }}>
            {checking ? 'Checking Records…' : 'Check Database'}
          </button>
          {checked && (
            <button type="button" className="btn btn-secondary" onClick={() => { setChecked(false); setLookupResult(null); setIntakeResult(null); setPatientIdInput(''); }}>
              Reset
            </button>
          )}
        </form>
        {errorMsg && (
          <div style={{ marginTop: 14, padding: '10px 16px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, color: '#b91c1c', fontSize: 13 }}>
            Notice: {errorMsg}
          </div>
        )}
      </div>

      {/* ─── CASE A: Patient Found ─────────────────────────────────────────── */}
      {checked && lookupResult?.exists && (
        <div className="card" style={{ border: '2px solid #86efac', background: '#f8fffe' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 10 }}>
            <div>
              <span className="badge-pill ok" style={{ fontSize: 12 }}>Existing Patient Record Found</span>
              <h3 style={{ fontSize: 20, fontWeight: 900, color: '#0f172a', margin: '8px 0 4px' }}>
                Patient #{lookupResult.patient.id}
              </h3>
              <div style={{ fontSize: 12, color: '#64748b' }}>
                Dept: <strong>{lookupResult.patient.department}</strong>
                {' · '}Age: <strong>{lookupResult.patient.age_group}</strong>
                {' · '}Diagnosis: <strong>{lookupResult.patient.primary_diag}</strong>
                {' · '}Discharge: <strong>{lookupResult.patient.discharge_group}</strong>
              </div>
            </div>
            <div style={{ fontSize: 11, color: '#64748b', background: '#f1f5f9', borderRadius: 10, padding: '8px 14px' }}>
              Review Status: <strong>{lookupResult.patient.review_status}</strong>
            </div>
          </div>
          <PredictionDashboard
            patient={lookupResult.patient}
            prediction={lookupResult.prediction}
            interventions={lookupResult.interventions}
            navigate={navigate}
          />
        </div>
      )}

      {/* ─── CASE B: Not Found → Intake Form ──────────────────────────────── */}
      {checked && !lookupResult?.exists && !intakeResult && (
        <div className="card" style={{ border: '2px solid #fde68a', background: '#fffcf0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 20 }}>
            <div style={{ width: 40, height: 40, borderRadius: '50%', background: '#fef3c7', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#d97706', fontSize: 20, fontWeight: 900, flexShrink: 0 }}>!</div>
            <div>
              <h3 style={{ fontSize: 17, fontWeight: 900, color: '#92400e', margin: 0 }}>
                Patient #{form.patient_id} — Not Found in Database
              </h3>
              <p style={{ fontSize: 12, color: '#b45309', margin: '4px 0 0' }}>
                Complete the clinical indicators below. The XGBoost model will compute a real-time 30-day readmission risk, probability timeline, return window estimate, and generate a care plan.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmitIntake} style={{ background: '#fff', borderRadius: 16, padding: 24, border: '1px solid #e2e8f0' }}>

            {/* Section 1 */}
            <h4 style={{ fontSize: 13, fontWeight: 800, color: '#1e293b', marginBottom: 14, paddingBottom: 6, borderBottom: '1px solid #f1f5f9' }}>
              1. Demographics &amp; Department
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 14, marginBottom: 22 }}>
              {[
                { label: 'Patient ID / MRN *', key: 'patient_id', type: 'number' },
                { label: 'Age (years) *', key: 'age', type: 'number', min: 10, max: 100 },
              ].map(({ label, key, ...rest }) => (
                <div key={key}>
                  <label style={{ fontSize: 11, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 4 }}>{label}</label>
                  <input {...rest} value={form[key]} onChange={e => F(key, e.target.value)} required
                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
                </div>
              ))}
              {[
                { label: 'Gender *', key: 'gender', options: [['Female','Female'],['Male','Male']] },
                { label: 'Department *', key: 'department', options: DEPARTMENTS.map(d => [d,d]) },
              ].map(({ label, key, options }) => (
                <div key={key}>
                  <label style={{ fontSize: 11, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 4 }}>{label}</label>
                  <select value={form[key]} onChange={e => F(key, e.target.value)}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}>
                    {options.map(([v,l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
              ))}
            </div>

            {/* Section 2 */}
            <h4 style={{ fontSize: 13, fontWeight: 800, color: '#1e293b', marginBottom: 14, paddingBottom: 6, borderBottom: '1px solid #f1f5f9' }}>
              2. Acuity &amp; Prior Utilization
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 14, marginBottom: 22 }}>
              {[
                { label: 'Length of Stay (days) *', key: 'time_in_hospital', min: 1, max: 14 },
                { label: 'No. of Diagnoses *',       key: 'number_diagnoses', min: 1 },
                { label: 'Lab Procedures *',          key: 'num_lab_procedures', min: 0 },
                { label: 'Procedures Performed *',    key: 'num_procedures', min: 0 },
                { label: 'Prior Inpatient Visits *',  key: 'number_inpatient', min: 0 },
                { label: 'Prior ER Visits *',         key: 'number_emergency', min: 0 },
                { label: 'Prior Outpatient Visits',   key: 'number_outpatient', min: 0 },
              ].map(({ label, key, ...rest }) => (
                <div key={key}>
                  <label style={{ fontSize: 11, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 4 }}>{label}</label>
                  <input type="number" {...rest} value={form[key]} onChange={e => F(key, e.target.value)}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
                </div>
              ))}
            </div>

            {/* Section 3 */}
            <h4 style={{ fontSize: 13, fontWeight: 800, color: '#1e293b', marginBottom: 14, paddingBottom: 6, borderBottom: '1px solid #f1f5f9' }}>
              3. Medication &amp; Glycemic Status
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 14, marginBottom: 22 }}>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 4 }}>Total Medications *</label>
                <input type="number" min="1" value={form.num_medications} onChange={e => F('num_medications', e.target.value)}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }} />
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 4 }}>HbA1c / A1C Level *</label>
                <select value={form.a1c_level} onChange={e => F('a1c_level', e.target.value)}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}>
                  <option value="gt8">&gt;8% — Significantly High</option>
                  <option value="gt7">&gt;7% — Elevated</option>
                  <option value="normal">Normal (&lt;7%)</option>
                  <option value="none">Not Tested</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 4 }}>Insulin Regimen *</label>
                <select value={form.insulin_status} onChange={e => F('insulin_status', parseInt(e.target.value,10))}
                  style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}>
                  <option value={2}>Adjusted during stay</option>
                  <option value={1}>Steady (unchanged)</option>
                  <option value={0}>None prescribed</option>
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 10, paddingTop: 18 }}>
                {[
                  { key: 'med_changed',    label: 'Medication changed during stay' },
                  { key: 'on_diabetes_med', label: 'On diabetes medication' },
                ].map(({ key, label }) => (
                  <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, cursor: 'pointer', color: '#475569' }}>
                    <input type="checkbox" checked={form[key]} onChange={e => F(key, e.target.checked)} />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            {/* Section 4 */}
            <h4 style={{ fontSize: 13, fontWeight: 800, color: '#1e293b', marginBottom: 14, paddingBottom: 6, borderBottom: '1px solid #f1f5f9' }}>
              4. Diagnosis &amp; Discharge
            </h4>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))', gap: 14, marginBottom: 24 }}>
              {[
                { label: 'Primary Diagnosis Group *', key: 'primary_diag_group', options: DIAG_GROUPS.map(g => [g,g]) },
                { label: 'Discharge Disposition *',   key: 'discharge_group',    options: DISCHARGE_GROUPS.map(g => [g,g]) },
                { label: 'Admission Type',   key: 'admission_type', options: [['Emergency','Emergency'],['Elective','Elective'],['Urgent','Urgent'],['Unknown','Unknown']] },
                { label: 'Admission Source', key: 'admission_source', options: [['Emergency Room','Emergency Room'],['Physician Referral','Physician Referral'],['Transfer','Transfer'],['Unknown','Unknown']] },
              ].map(({ label, key, options }) => (
                <div key={key}>
                  <label style={{ fontSize: 11, fontWeight: 700, color: '#475569', display: 'block', marginBottom: 4 }}>{label}</label>
                  <select value={form[key]} onChange={e => F(key, e.target.value)}
                    style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}>
                    {options.map(([v,l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </div>
              ))}
            </div>

            <button type="submit" className="btn btn-primary" disabled={submitting} style={{ padding: '13px 32px', fontSize: 14 }}>
              {submitting ? 'Running XGBoost Model…' : 'Predict Readmission Risk & Enroll Patient'}
            </button>
          </form>
        </div>
      )}

      {/* ─── CASE B Result: Prediction Dashboard ──────────────────────────── */}
      {intakeResult && (
        <div className="card" style={{ border: '2px solid #3b82f6', background: '#f8fbff' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 10 }}>
            <div>
              <span className="badge-pill info" style={{ fontSize: 12 }}>Readmission Assessment Generated</span>
              <h3 style={{ fontSize: 20, fontWeight: 900, color: '#0f172a', margin: '8px 0 4px' }}>
                Patient #{intakeResult.patient.id} — New Enrollment
              </h3>
              <div style={{ fontSize: 12, color: '#64748b' }}>
                Dept: <strong>{intakeResult.patient.department}</strong>
                {' · '}Diagnosis: <strong>{intakeResult.patient.primary_diag}</strong>
                {' · '}LOS: <strong>{intakeResult.patient.time_in_hospital} days</strong>
                {' · '}Discharge: <strong>{intakeResult.patient.discharge_group}</strong>
              </div>
            </div>
            <button className="btn btn-secondary" onClick={() => setIntakeResult(null)} style={{ fontSize: 12 }}>
              New Assessment
            </button>
          </div>
          <PredictionDashboard
            patient={intakeResult.patient}
            prediction={intakeResult.prediction}
            interventions={intakeResult.interventions}
            navigate={navigate}
          />
        </div>
      )}
    </div>
  )
}
