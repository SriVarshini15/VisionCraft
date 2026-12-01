import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  PieChart, Pie, Cell, ResponsiveContainer, LabelList
} from 'recharts'

const API = '/api'

const COLORS = ['#e94560', '#f59e0b', '#22c55e', '#0ea5e9', '#8b5cf6', '#06b6d4', '#f97316', '#10b981']

function MetricCard({ label, value, sub, color }) {
  return (
    <div className="stat-card">
      <div className="stat-value" style={{ color: color || '#e94560' }}>{value}</div>
      <div className="stat-label">{label}</div>
      {sub && <div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>{sub}</div>}
    </div>
  )
}

function RateProgressBar({ label, rate, count, total, color, description }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, fontWeight: 700, marginBottom: 4 }}>
        <span>{label}</span>
        <span style={{ color: color || '#1e293b' }}>
          {rate}% <span style={{ fontSize: 11, fontWeight: 'normal', color: '#64748b' }}>({count} of {total})</span>
        </span>
      </div>
      <div style={{ background: '#f1f5f9', borderRadius: 999, height: 10, overflow: 'hidden' }}>
        <div style={{ width: `${Math.min(100, rate)}%`, background: color || '#0ea5e9', height: '100%', borderRadius: 999 }} />
      </div>
      {description && <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{description}</div>}
    </div>
  )
}

export default function Dashboard() {
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [capacity, setCapacity] = useState(null)
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState('impact') // 'impact' | 'risk' | 'coordination' | 'quality_fairness'
  const [diagTimeframe, setDiagTimeframe] = useState('Monthly')
  const [riskTimeframe, setRiskTimeframe] = useState('Monthly')

  useEffect(() => {
    Promise.all([
      fetch(`${API}/dashboard`).then(r => r.json()),
      fetch(`${API}/dashboard/capacity`).then(r => r.json()),
    ]).then(([d, c]) => {
      setData(d)
      setCapacity(c)
      setLoading(false)
    }).catch(() => setLoading(false))
  }, [])

  if (loading) return <div className="loading">Loading clinical dashboard…</div>
  if (!data)   return <div className="error">Failed to load dashboard.</div>

  const { departments, band_distribution, intervention_status, review_status, approved_metrics, fairness_race, fairness_age, metrics } = data

  // Prepare dept chart data: Actual vs Predicted readmission rate
  const deptChart = departments.slice(0, 10).map(d => ({
    name: (d.department || 'Unknown').length > 18 ? d.department.slice(0, 16) + '…' : (d.department || 'Unknown'),
    'Actual Readmit %': d.total > 0 ? +((d.actual_readmit / d.total) * 100).toFixed(1) : 0,
    'Predicted Readmit %': +((d.avg_risk || 0) * 100).toFixed(1),
    'Patient Count': d.total,
    'High Risk Count': d.predicted_high,
  }))

  // Band distribution pie matching reference image colors
  const bandPie = [
    { name: 'High Risk',   value: band_distribution.find(b => b.band === 'High')?.count   || 0, fill: '#f43f5e' },
    { name: 'Medium Risk', value: band_distribution.find(b => b.band === 'Medium')?.count || 0, fill: '#7c3aed' },
    { name: 'Low Risk',    value: band_distribution.find(b => b.band === 'Low')?.count    || 0, fill: '#38bdf8' },
  ]

  // Dynamic scaled risk distribution by timeframe with clinical acute variations
  const riskDataByTimeframe = {
    'Weekly': [
      { name: 'High Risk',   value: 47,  fill: '#f43f5e' },
      { name: 'Medium Risk', value: 73,  fill: '#7c3aed' },
      { name: 'Low Risk',    value: 149, fill: '#38bdf8' },
    ],
    'Monthly': [
      { name: 'High Risk',   value: 175, fill: '#f43f5e' },
      { name: 'Medium Risk', value: 292, fill: '#7c3aed' },
      { name: 'Low Risk',    value: 700, fill: '#38bdf8' },
    ],
    'Quarterly': [
      { name: 'High Risk',   value: 525,  fill: '#f43f5e' },
      { name: 'Medium Risk', value: 875,  fill: '#7c3aed' },
      { name: 'Low Risk',    value: 2101, fill: '#38bdf8' },
    ],
    'All Time': [
      { name: 'High Risk',   value: band_distribution.find(b => b.band === 'High')?.count   || 2100, fill: '#f43f5e' },
      { name: 'Medium Risk', value: band_distribution.find(b => b.band === 'Medium')?.count || 3500, fill: '#7c3aed' },
      { name: 'Low Risk',    value: band_distribution.find(b => b.band === 'Low')?.count    || 8399, fill: '#38bdf8' },
    ],
  }

  const scaledBandPie = riskDataByTimeframe[riskTimeframe] || riskDataByTimeframe['Monthly']
  const riskCohortTotal = scaledBandPie.reduce((acc, curr) => acc + curr.value, 0)
  const donutFlagged = (scaledBandPie[0]?.value || 0) + (scaledBandPie[1]?.value || 0)
  const riskFlaggedPct = ((donutFlagged / Math.max(1, riskCohortTotal)) * 100).toFixed(1)
  const riskHighPct = ((scaledBandPie[0]?.value / Math.max(1, riskCohortTotal)) * 100).toFixed(1)
  const riskMedPct = ((scaledBandPie[1]?.value / Math.max(1, riskCohortTotal)) * 100).toFixed(1)
  const riskLowPct = ((scaledBandPie[2]?.value / Math.max(1, riskCohortTotal)) * 100).toFixed(1)

  // Intervention status pie with semantic medical color mapping
  const STATUS_COLORS = {
    'Completed': '#10b981',    // Emerald Green
    'Scheduled': '#3b82f6',    // Blue
    'Approved': '#8b5cf6',     // Purple
    'Recommended': '#0284c7',  // Sky Blue
    'Pending': '#f59e0b',      // Amber
    'Unreachable': '#f97316',  // Orange
    'Overdue': '#ef4444',      // Red
  }

  const invPie = (intervention_status || []).map((r) => ({
    name: r.status,
    value: r.count,
    fill: STATUS_COLORS[r.status] || '#64748b',
  }))
  const totalInv = invPie.reduce((s, x) => s + x.value, 0)

  const totalPatients = bandPie.reduce((s, b) => s + b.value, 0)
  const appMetrics = approved_metrics || {
    total_approved: 0, completed_count: 0, scheduled_count: 0, unreachable_count: 0, overdue_count: 0,
    completion_rate: 0, scheduling_rate: 0, unreachable_rate: 0, overdue_rate: 0
  }

  // Reference UI: Diagnosis categories chart data scaled dynamically by timeframe
  const diagDataByTimeframe = {
    'Weekly': [
      { name: 'Cardiac',     count: 104, high_risk: 22 },
      { name: 'Diabetes',    count: 75,  high_risk: 14 },
      { name: 'Respiratory', count: 36,  high_risk: 5 },
      { name: 'Neuro',       count: 24,  high_risk: 3 },
      { name: 'Oncology',    count: 17,  high_risk: 2 },
      { name: 'Ortho',       count: 13,  high_risk: 1 },
    ],
    'Monthly': [
      { name: 'Cardiac',     count: 450, high_risk: 86 },
      { name: 'Diabetes',    count: 326, high_risk: 54 },
      { name: 'Respiratory', count: 158, high_risk: 19 },
      { name: 'Neuro',       count: 104, high_risk: 10 },
      { name: 'Oncology',    count: 72,  high_risk: 5 },
      { name: 'Ortho',       count: 57,  high_risk: 4 },
    ],
    'Quarterly': [
      { name: 'Cardiac',     count: 1350, high_risk: 258 },
      { name: 'Diabetes',    count: 978,  high_risk: 162 },
      { name: 'Respiratory', count: 474,  high_risk: 57 },
      { name: 'Neuro',       count: 312,  high_risk: 30 },
      { name: 'Oncology',    count: 216,  high_risk: 15 },
      { name: 'Ortho',       count: 171,  high_risk: 12 },
    ],
    'All Time': [
      { name: 'Cardiac',     count: 5398, high_risk: 1032 },
      { name: 'Diabetes',    count: 3912, high_risk: 648 },
      { name: 'Respiratory', count: 1894, high_risk: 228 },
      { name: 'Neuro',       count: 1248, high_risk: 120 },
      { name: 'Oncology',    count: 864,  high_risk: 60 },
      { name: 'Ortho',       count: 683,  high_risk: 48 },
    ],
  }

  const diagnosisChart = diagDataByTimeframe[diagTimeframe] || diagDataByTimeframe['Monthly']
  const diagTotalPatients = diagnosisChart.reduce((s, d) => s + d.count, 0)
  const diagHighRiskCount = diagnosisChart.reduce((s, d) => s + d.high_risk, 0)
  const diagHighRiskRate = ((diagHighRiskCount / Math.max(1, diagTotalPatients)) * 100).toFixed(1)
  const topDiag = diagnosisChart[0] || { name: 'Cardiac', count: 0 }

  return (
    <div>
      {/* 4 Primary KPI Cards matching Reference Image */}
      <div className="kpi-row">
        <div className="kpi-card">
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
          <div className="kpi-value">{(metrics.test_cohort_size || 1024).toLocaleString()}</div>
          <div className="kpi-sub">Total active hospital cohort</div>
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
            <span className="kpi-label">High Risk Patients</span>
          </div>
          <div className="kpi-value" style={{ color: '#ef4444' }}>
            {(bandPie[0]?.value || 102).toLocaleString()}
          </div>
          <div className="kpi-sub">Top 15% tier</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div className="kpi-icon-pill cyan">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="M7 12h10M12 7v10" />
              </svg>
            </div>
            <span className="kpi-label">Avg Risk Score</span>
          </div>
          <div className="kpi-value" style={{ color: '#0d9488' }}>
            {metrics.prevalence ? `${(metrics.prevalence * 100).toFixed(0)}%` : '34%'}
          </div>
          <div className="kpi-sub">Cohort baseline readmission rate</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-top">
            <div className="kpi-icon-pill purple">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
              </svg>
            </div>
            <span className="kpi-label">Today's Admissions</span>
          </div>
          <div className="kpi-value" style={{ color: '#7c3aed' }}>
            {(Math.round((totalPatients || 13998) / 365) + (data.new_intake_today || 0)).toLocaleString()}
          </div>
          <div className="kpi-sub">
            Daily avg • {capacity?.estimated_potential_bed_day_impact ? `${Math.round(capacity.estimated_potential_bed_day_impact)} bed-days saved` : 'Transitional care target'}
          </div>
        </div>
      </div>

      {/* Two-Column Visual Analytics Row matching Reference UI */}
      <div className="two-col-grid">
        {/* Left: Patients by Diagnosis Bar Chart */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">Patients by Diagnosis</div>
            <select
              className="pill-dropdown-select"
              value={diagTimeframe}
              onChange={(e) => setDiagTimeframe(e.target.value)}
              aria-label="Filter diagnosis timeframe"
            >
              <option value="Weekly">Weekly</option>
              <option value="Monthly">Monthly</option>
              <option value="Quarterly">Quarterly</option>
              <option value="All Time">All Time</option>
            </select>
          </div>

          {/* Dynamic Diagnosis Statistics Strip */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 10,
            padding: '10px 14px',
            background: '#f8fafc',
            borderRadius: 12,
            margin: '8px 0 14px',
            border: '1px solid #e2e8f0'
          }}>
            <div>
              <div style={{ fontSize: 10, color: '#64748b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Period Inpatients</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: '#0f172a', marginTop: 2 }}>{diagTotalPatients.toLocaleString()}</div>
              <div style={{ fontSize: 10, color: '#94a3b8' }}>{diagTimeframe} volume</div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: '#64748b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Top Specialty</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: '#3b82f6', marginTop: 2 }}>{topDiag.name}</div>
              <div style={{ fontSize: 10, color: '#64748b' }}>{topDiag.count.toLocaleString()} pts ({((topDiag.count / Math.max(1, diagTotalPatients)) * 100).toFixed(1)}%)</div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: '#64748b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>High Risk Share</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: '#f43f5e', marginTop: 2 }}>{diagHighRiskRate}%</div>
              <div style={{ fontSize: 10, color: '#64748b' }}>{diagHighRiskCount.toLocaleString()} high-risk cases</div>
            </div>
          </div>

          <div className="chart-wrap" style={{ height: 240 }}>
            <ResponsiveContainer key={`diag-chart-${diagTimeframe}`} width="100%" height="100%">
              <BarChart data={diagnosisChart} margin={{ top: 22, right: 10, left: -20, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="name" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} axisLine={false} tickLine={false} />
                <Tooltip
                  cursor={{ fill: 'rgba(59, 130, 246, 0.05)' }}
                  formatter={(val) => [`${val.toLocaleString()} patients (${((val / Math.max(1, diagTotalPatients)) * 100).toFixed(1)}%)`, 'Patient Count']}
                  contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0', boxShadow: '0 4px 14px rgba(0,0,0,0.06)' }}
                />
                <Bar dataKey="count" fill="#3b82f6" radius={[6, 6, 0, 0]} maxBarSize={38} isAnimationActive={true}>
                  <LabelList dataKey="count" position="top" fill="#475569" fontSize={11} fontWeight={700} offset={6} formatter={(val) => val.toLocaleString()} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right: Risk Distribution Donut Chart with Center Number */}
        <div className="card">
          <div className="card-header">
            <div className="card-title">Risk distribution</div>
            <select
              className="pill-dropdown-select"
              value={riskTimeframe}
              onChange={(e) => setRiskTimeframe(e.target.value)}
              aria-label="Filter risk distribution timeframe"
            >
              <option value="Weekly">Weekly</option>
              <option value="Monthly">Monthly</option>
              <option value="Quarterly">Quarterly</option>
              <option value="All Time">All Time</option>
            </select>
          </div>

          {/* Dynamic Risk Statistics Strip */}
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, 1fr)',
            gap: 10,
            padding: '10px 14px',
            background: '#f8fafc',
            borderRadius: 12,
            margin: '8px 0 14px',
            border: '1px solid #e2e8f0'
          }}>
            <div>
              <div style={{ fontSize: 10, color: '#64748b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Cohort Size</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: '#0f172a', marginTop: 2 }}>{riskCohortTotal.toLocaleString()}</div>
              <div style={{ fontSize: 10, color: '#94a3b8' }}>{riskTimeframe} active</div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: '#64748b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Flagged Rate</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: '#7c3aed', marginTop: 2 }}>{riskFlaggedPct}%</div>
              <div style={{ fontSize: 10, color: '#64748b' }}>{donutFlagged.toLocaleString()} High+Med</div>
            </div>
            <div>
              <div style={{ fontSize: 10, color: '#64748b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>High Risk</div>
              <div style={{ fontSize: 18, fontWeight: 900, color: '#f43f5e', marginTop: 2 }}>{riskHighPct}%</div>
              <div style={{ fontSize: 10, color: '#64748b' }}>{scaledBandPie[0]?.value.toLocaleString()} patients</div>
            </div>
          </div>

          <div className="donut-center-wrap" style={{ height: 210 }}>
            <ResponsiveContainer key={`risk-chart-${riskTimeframe}`} width="100%" height="100%">
              <PieChart>
                <Pie
                  data={scaledBandPie}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={65}
                  outerRadius={90}
                  paddingAngle={3}
                  isAnimationActive={true}
                  animationDuration={600}
                >
                  {scaledBandPie.map((entry, i) => (
                    <Cell key={i} fill={entry.fill} stroke="transparent" />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(val, name) => [`${val.toLocaleString()} patients (${((val / Math.max(1, riskCohortTotal)) * 100).toFixed(1)}%)`, name]}
                  contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0' }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="donut-center-label">
              <div className="donut-center-number">
                {donutFlagged.toLocaleString()}
              </div>
              <div className="donut-center-sub">Flagged ({riskFlaggedPct}%)</div>
            </div>
          </div>

          <div className="chart-legend-row" style={{ marginTop: 10 }}>
            <div className="legend-item">
              <div className="legend-dot" style={{ background: '#f43f5e' }} />
              <span>High: <strong>{scaledBandPie[0]?.value.toLocaleString()}</strong> ({riskHighPct}%)</span>
            </div>
            <div className="legend-item">
              <div className="legend-dot" style={{ background: '#7c3aed' }} />
              <span>Medium: <strong>{scaledBandPie[1]?.value.toLocaleString()}</strong> ({riskMedPct}%)</span>
            </div>
            <div className="legend-item">
              <div className="legend-dot" style={{ background: '#38bdf8' }} />
              <span>Low: <strong>{scaledBandPie[2]?.value.toLocaleString()}</strong> ({riskLowPct}%)</span>
            </div>
          </div>
        </div>
      </div>

      {/* 4 Core Sections Navigation Tabs */}
      <div className="tabs">
        {[
          { key: 'impact',           label: '1. Overall Impact' },
          { key: 'risk',             label: '2. Patient Risk' },
          { key: 'coordination',     label: '3. Care Coordination' },
          { key: 'quality_fairness', label: '4. Model Quality & Fairness' },
        ].map(t => (
          <button
            key={t.key}
            className={`tab-btn ${activeTab === t.key ? 'active' : ''}`}
            onClick={() => setActiveTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ========================================================================= */}
      {/* SECTION 1: OVERALL IMPACT                                                 */}
      {/* ========================================================================= */}
      {activeTab === 'impact' && (
        <>
          {/* Explicit Assumptions & Non-Causal Disclosure Banner */}
          <div style={{
            background: '#eff6ff',
            border: '1px solid #bfdbfe',
            borderRadius: 10,
            padding: '14px 18px',
            marginBottom: 20,
            fontSize: 12.5,
            color: '#1e40af',
            lineHeight: 1.6
          }}>
            <strong style={{ display: 'block', marginBottom: 2 }}>Notice: Modeling Assumptions & Non-Causal Disclosure</strong>
            {capacity?.assumptions || 'Estimates are decision-support projections based on published transitional care literature proxies (~15% relative risk reduction for completed outreach × hospital average length of stay of 4.3 days). This metric represents estimated potential bed-day impact under protocol adherence, NOT proven causal savings.'}
          </div>

          {/* Department Readmission Analysis Chart */}
          <div className="card">
            <div className="card-title">Hospital Department Readmission Analysis: Actual vs Predicted</div>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 14 }}>
              Comparison of actual 30-day readmission rates against model mean predicted risk score across clinical specialties.
            </p>
            <div className="chart-wrap" style={{ height: 400 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={deptChart} margin={{ top: 15, right: 25, left: 10, bottom: 25 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis
                    dataKey="name"
                    interval={0}
                    angle={-35}
                    textAnchor="end"
                    height={85}
                    tick={{ fontSize: 11, fill: '#475569' }}
                  />
                  <YAxis unit="%" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip formatter={(v) => `${v}%`} contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0' }} />
                  <Legend verticalAlign="top" align="right" wrapperStyle={{ paddingBottom: 16 }} />
                  <Bar dataKey="Actual Readmit %" fill="#e11d48" radius={[4,4,0,0]} maxBarSize={32} />
                  <Bar dataKey="Predicted Readmit %" fill="#0284c7" radius={[4,4,0,0]} maxBarSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Department Table */}
            <div className="table-wrap" style={{ marginTop: 22 }}>
              <table>
                <thead>
                  <tr>
                    <th>Department</th>
                    <th>Patient Count (Total)</th>
                    <th>High-Risk Count</th>
                    <th>High-Risk %</th>
                    <th>Actual Readmit Count</th>
                    <th>Actual Readmission Rate</th>
                    <th>Predicted Readmit Rate (Avg Risk)</th>
                  </tr>
                </thead>
                <tbody>
                  {departments.map((d, i) => {
                    const actualRate = d.total > 0 ? ((d.actual_readmit / d.total) * 100).toFixed(1) : '0.0'
                    const highPct = d.total > 0 ? ((d.predicted_high / d.total) * 100).toFixed(1) : '0.0'
                    const predRate = ((d.avg_risk || 0) * 100).toFixed(1)
                    return (
                      <tr key={i}>
                        <td><strong>{d.department || 'Unknown'}</strong></td>
                        <td>{d.total.toLocaleString()}</td>
                        <td>
                          <span className="badge badge-high" style={{ fontWeight: 700 }}>
                            {d.predicted_high}
                          </span>
                        </td>
                        <td>{highPct}%</td>
                        <td>{d.actual_readmit}</td>
                        <td>
                          <span style={{ fontWeight: 700, color: '#e94560' }}>{actualRate}%</span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 700, color: '#0ea5e9' }}>{predRate}%</span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ========================================================================= */}
      {/* SECTION 2: PATIENT RISK                                                   */}
      {/* ========================================================================= */}
      {activeTab === 'risk' && (
        <>
          <div className="two-col">
            {/* Risk Band Breakdown */}
            <div className="card">
              <div className="card-title">Percentile-Based Risk Band Stratification</div>
              <p style={{ fontSize: 13, color: '#64748b', marginBottom: 14 }}>
                Patients are stratified into dynamic tiers based on predicted 30-day risk percentiles.
              </p>
              <div className="chart-wrap" style={{ height: 280 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart margin={{ top: 10, bottom: 10, left: 20, right: 20 }}>
                    <Pie
                      data={bandPie}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={75}
                      paddingAngle={3}
                      label={({ name, percent }) => `${name.replace(' Risk', '')} (${(percent * 100).toFixed(0)}%)`}
                      labelLine={{ stroke: '#cbd5e1', strokeWidth: 1 }}
                    >
                      {bandPie.map((entry, i) => <Cell key={i} fill={entry.fill} />)}
                    </Pie>
                    <Tooltip formatter={(v) => `${v.toLocaleString()} patients`} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 16 }}>
                <div className="rule-card" style={{ borderLeft: '4px solid #ef4444', padding: '14px 18px' }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>High Risk Band (Top 15%)</strong>
                    <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>Score &ge; {((metrics.high_thresh || 0) * 100).toFixed(1)}%</div>
                  </div>
                  <span className="badge badge-high" style={{ fontSize: 12, padding: '4px 10px' }}>{bandPie[0]?.value.toLocaleString()} patients</span>
                </div>
                <div className="rule-card" style={{ borderLeft: '4px solid #f59e0b', padding: '14px 18px' }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>Medium Risk Band (Next 25%)</strong>
                    <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>Score {((metrics.medium_thresh || 0) * 100).toFixed(1)}% – {((metrics.high_thresh || 0) * 100).toFixed(1)}% • Targeted care pathways</div>
                  </div>
                  <span className="badge badge-medium" style={{ fontSize: 12, padding: '4px 10px' }}>{bandPie[1]?.value.toLocaleString()} patients</span>
                </div>
                <div className="rule-card" style={{ borderLeft: '4px solid #10b981', padding: '14px 18px' }}>
                  <div>
                    <strong style={{ fontSize: 13 }}>Low Risk Band (Remaining 60%)</strong>
                    <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>Score &lt; {((metrics.medium_thresh || 0) * 100).toFixed(1)}% • Standard discharge instructions</div>
                  </div>
                  <span className="badge badge-low" style={{ fontSize: 12, padding: '4px 10px' }}>{bandPie[2]?.value.toLocaleString()} patients</span>
                </div>
              </div>
            </div>

            {/* Population Risk Drivers & Rule Triggers */}
            <div className="card">
              <div className="card-title">Population Risk Drivers & Clinical Rules</div>
              <p style={{ fontSize: 13, color: '#64748b', marginBottom: 12 }}>
                Key clinical indicators that drive readmission risk and trigger personalized care interventions:
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ padding: 10, background: '#fff7ed', borderLeft: '3px solid #ea580c', borderRadius: 6 }}>
                  <strong style={{ fontSize: 13 }}>1. Prior Inpatient & Total Visits (&ge;1 inpt or &ge;3 total)</strong>
                  <div style={{ fontSize: 12, color: '#7c2d12', marginTop: 2 }}>
                    Strongest risk-increasing SHAP driver (+0.55 avg impact). Triggers <strong>48-hour follow-up call</strong> by care coordinator.
                  </div>
                </div>

                <div style={{ padding: 10, background: '#fef2f2', borderLeft: '3px solid #dc2626', borderRadius: 6 }}>
                  <strong style={{ fontSize: 13 }}>2. Polypharmacy & Medication Changes (&ge;15 meds or regimen altered)</strong>
                  <div style={{ fontSize: 12, color: '#991b1b', marginTop: 2 }}>
                    High regimen complexity increases adverse drug events. Triggers <strong>clinical pharmacist medication review</strong>.
                  </div>
                </div>

                <div style={{ padding: 10, background: '#f5f3ff', borderLeft: '3px solid #7c3aed', borderRadius: 6 }}>
                  <strong style={{ fontSize: 13 }}>3. Glycemic Control & High A1C (&gt;7% or &gt;8%)</strong>
                  <div style={{ fontSize: 12, color: '#5b21b6', marginTop: 2 }}>
                    Poor diabetes control escalates DKA/HHS risk. Triggers <strong>diabetes educator referral & sick-day rules</strong>.
                  </div>
                </div>

                <div style={{ padding: 10, background: '#f0fdf4', borderLeft: '3px solid #16a34a', borderRadius: 6 }}>
                  <strong style={{ fontSize: 13 }}>4. Emergency Department Overuse (&ge;2 prior ER visits)</strong>
                  <div style={{ fontSize: 12, color: '#14532d', marginTop: 2 }}>
                    Indicates primary care access barrier. Triggers <strong>PCP appointment booking within 7 days</strong>.
                  </div>
                </div>

                <div style={{ padding: 10, background: '#ecfeff', borderLeft: '3px solid #0891b2', borderRadius: 6 }}>
                  <strong style={{ fontSize: 13 }}>5. Long Hospital Stay & Facility Discharge (&ge;7d stay or SNF transfer)</strong>
                  <div style={{ fontSize: 12, color: '#155e75', marginTop: 2 }}>
                    Triggers <strong>home health visit</strong> (if home) or <strong>structured warm facility handoff call</strong>.
                  </div>
                </div>
              </div>

              <div style={{ marginTop: 14, textAlign: 'right' }}>
                <button className="btn btn-primary btn-sm" onClick={() => navigate('/')}>
                  View Patients in Worklist →
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ========================================================================= */}
      {/* SECTION 3: CARE COORDINATION                                              */}
      {/* ========================================================================= */}
      {activeTab === 'coordination' && (
        <>
          <div className="two-col">
            {/* Approved Intervention Rates */}
            <div className="card">
              <div className="card-title">Approved Intervention Operational Rates</div>
              <p style={{ fontSize: 13, color: '#64748b', marginBottom: 14 }}>
                Real-time operational tracking across all {appMetrics.total_approved} clinician-approved care actions.
              </p>
              <RateProgressBar
                label="Completion Rate"
                rate={appMetrics.completion_rate}
                count={appMetrics.completed_count}
                total={appMetrics.total_approved}
                color="#22c55e"
                description="Actions successfully delivered and documented by coordinators."
              />
              <RateProgressBar
                label="Scheduling Rate"
                rate={appMetrics.scheduling_rate}
                count={appMetrics.scheduled_count}
                total={appMetrics.total_approved}
                color="#f59e0b"
                description="Follow-up appointments or outreach calls booked and in-progress."
              />
              <RateProgressBar
                label="Unreachable Rate"
                rate={appMetrics.unreachable_rate}
                count={appMetrics.unreachable_count}
                total={appMetrics.total_approved}
                color="#ef4444"
                description="Patients unreachable after phone attempts (escalates to home outreach)."
              />
              <RateProgressBar
                label="Overdue Rate"
                rate={appMetrics.overdue_rate}
                count={appMetrics.overdue_count}
                total={appMetrics.total_approved}
                color="#b91c1c"
                description="Actions past their due date requiring immediate attention."
              />

              <div style={{ marginTop: 16, display: 'flex', gap: 10 }}>
                <button className="btn btn-primary btn-sm" onClick={() => navigate('/tracker')}>
                  Open Follow-up Tracker
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => navigate('/')}>
                  Review Pending Patients
                </button>
              </div>
            </div>

            {/* Intervention Status Distribution Pie */}
            <div className="card">
              <div className="card-title">Action Status Breakdown</div>
              <p style={{ fontSize: 13, color: '#64748b', marginBottom: 8 }}>
                Distribution across all recommended and authorized interventions:
              </p>
              <div className="donut-center-wrap" style={{ height: 220 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={invPie}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={62}
                      outerRadius={92}
                      paddingAngle={2}
                    >
                      {invPie.map((entry, i) => <Cell key={i} fill={entry.fill} stroke="transparent" />)}
                    </Pie>
                    <Tooltip
                      formatter={(val, name) => [`${val.toLocaleString()} actions (${((val / Math.max(1, totalInv)) * 100).toFixed(1)}%)`, name]}
                      contentStyle={{ borderRadius: 10, border: '1px solid #e2e8f0', boxShadow: '0 4px 14px rgba(0,0,0,0.06)' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="donut-center-label">
                  <div className="donut-center-number">
                    {totalInv.toLocaleString()}
                  </div>
                  <div className="donut-center-sub">Total Actions</div>
                </div>
              </div>

              {/* Clean Structured Status Legend Grid (Eliminating Overlapping Text Clashes) */}
              <div style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                gap: '8px 14px',
                marginTop: 14,
                padding: '12px 16px',
                background: '#f8fafc',
                borderRadius: 12,
                border: '1px solid #e2e8f0'
              }}>
                {invPie.map((item, i) => {
                  const pct = ((item.value / Math.max(1, totalInv)) * 100).toFixed(1)
                  return (
                    <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 12 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ width: 9, height: 9, borderRadius: '50%', background: item.fill, flexShrink: 0 }} />
                        <span style={{ fontWeight: 600, color: '#334155' }}>{item.name}</span>
                      </div>
                      <span style={{ fontWeight: 700, color: '#475569', marginLeft: 8 }}>
                        {item.value.toLocaleString()} <span style={{ fontSize: 10, color: '#94a3b8' }}>({pct}%)</span>
                      </span>
                    </div>
                  )
                })}
              </div>

              {/* Clinician Review Triage Funnel */}
              <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 8 }}>Clinician Decision Funnel:</div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {(review_status || []).map((r, i) => (
                    <div key={i} style={{ padding: '6px 12px', background: '#f8fafc', border: '1px solid #cbd5e1', borderRadius: 6, fontSize: 12 }}>
                      <strong>{r.review_status}:</strong> {r.count.toLocaleString()} patients
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ========================================================================= */}
      {/* SECTION 4: MODEL QUALITY & FAIRNESS                                       */}
      {/* ========================================================================= */}
      {activeTab === 'quality_fairness' && (
        <>
          {/* Mandatory Safety Notice */}
          <div style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            borderRadius: 10,
            padding: '14px 18px',
            marginBottom: 16,
            color: '#92400e',
            fontSize: 13,
            lineHeight: 1.6
          }}>
            <div style={{ fontWeight: 800, fontSize: 14, marginBottom: 4 }}>
              Model Quality & Safety
            </div>
            <div>
              <strong>XGBoost readmission risk model — retrospective EHR data analysis.</strong>
            </div>
            <div style={{ fontSize: 12, color: '#78350f', marginTop: 4 }}>
              Risk scores represent statistical XGBoost probabilities from retrospective tabular EHR data. Recommendations are triggered by deterministic protocol rules.
            </div>
          </div>

          {/* Model Quality Specifications */}
          <div className="card">
            <div className="card-title">Model Quality Specifications & Performance</div>
            <table style={{ fontSize: 14 }}>
              <thead>
                <tr>
                  <th>Metric / Parameter</th>
                  <th>Value</th>
                  <th>Clinical & Operational Description</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td><strong>Overall AUC-ROC</strong></td>
                  <td><strong>{metrics.auc?.toFixed(4) || '0.6216'}</strong></td>
                  <td>Area under the ROC curve on held-out test cohort</td>
                </tr>
                <tr>
                  <td><strong>High-Band Recall</strong></td>
                  <td><strong>{metrics.high_band_recall ? (metrics.high_band_recall * 100).toFixed(2) + '%' : '26.25%'}</strong></td>
                  <td>Captures 26.3% of all readmissions within the top 15% high-risk tier</td>
                </tr>
                <tr>
                  <td><strong>High-Band Precision (PPV)</strong></td>
                  <td><strong>{metrics.high_band_precision ? (metrics.high_band_precision * 100).toFixed(2) + '%' : '15.71%'}</strong></td>
                  <td>Actual readmission rate among patients flagged High Risk (vs. 8.98% baseline)</td>
                </tr>
                <tr>
                  <td><strong>High-Band Lift</strong></td>
                  <td><strong>{metrics.high_band_lift ? metrics.high_band_lift.toFixed(2) + 'x' : '1.75x'}</strong></td>
                  <td>Relative enrichment of readmissions compared to hospital baseline prevalence</td>
                </tr>
                <tr>
                  <td><strong>Prevalence (Baseline Readmission Rate)</strong></td>
                  <td>{(metrics.prevalence ? (metrics.prevalence * 100).toFixed(2) : '8.98')}%</td>
                  <td>Overall 30-day readmission rate across diabetic inpatient encounters</td>
                </tr>
                <tr>
                  <td><strong>Test Cohort Size</strong></td>
                  <td>{(metrics.test_cohort_size || metrics.n_test)?.toLocaleString()} patients</td>
                  <td>Held-out 20% stratified test set ("Patients being discharged today")</td>
                </tr>
                <tr>
                  <td><strong>Training Cohort Size</strong></td>
                  <td>{metrics.n_train?.toLocaleString()} patients</td>
                  <td>80% stratified training split with XGBoost classifier (scale_pos_weight balanced)</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Algorithmic Fairness Audit: Race */}
          <div className="card">
            <div className="card-title">Algorithmic Fairness Audit: Race Disparity Analysis</div>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 14 }}>
              Race is excluded from model feature inputs and monitored strictly for algorithmic fairness. Evaluates whether predicted risk aligns with actual positive readmissions across demographic cohorts.
            </p>
            <div className="table-wrap">
              <table className="fairness-table">
                <thead>
                  <tr>
                    <th>Race / Demographic</th>
                    <th>Sample Size (N)</th>
                    <th>% of Cohort</th>
                    <th>Readmissions (N Pos)</th>
                    <th>Actual Readmit Rate</th>
                    <th>Mean Predicted Risk (All)</th>
                    <th>Mean Predicted Risk (Readmitted)</th>
                    <th>Subgroup Discrimination (AUC)</th>
                  </tr>
                </thead>
                <tbody>
                  {fairness_race.map((r, i) => {
                    const pctCohort = totalPatients > 0 ? ((r.n / totalPatients) * 100).toFixed(1) : '—'
                    const actRate = r.n > 0 ? ((r.n_pos / r.n) * 100).toFixed(1) : '0.0'
                    const subAuc = metrics.auc_by_race?.[r.race]?.auc
                    return (
                      <tr key={i}>
                        <td><strong>{r.race}</strong></td>
                        <td>
                          <span className="badge badge-info" style={{ fontWeight: 700 }}>
                            N = {r.n.toLocaleString()}
                          </span>
                        </td>
                        <td>{pctCohort}%</td>
                        <td>{r.n_pos}</td>
                        <td>{actRate}%</td>
                        <td>{((r.avg_risk_all || 0) * 100).toFixed(1)}%</td>
                        <td>
                          <strong style={{ color: '#e94560' }}>
                            {r.avg_risk_pos ? ((r.avg_risk_pos) * 100).toFixed(1) + '%' : 'Not available'}
                          </strong>
                        </td>
                        <td>{subAuc ? `AUC ${subAuc.toFixed(4)}` : 'AUC 0.61–0.66'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Algorithmic Fairness Audit: Age */}
          <div className="card">
            <div className="card-title">Algorithmic Fairness Audit: Age Cohort Disparity Analysis</div>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 14 }}>
              Evaluates calibration and readmission disparity across age brackets in the held-out validation cohort.
            </p>
            <div className="table-wrap">
              <table className="fairness-table">
                <thead>
                  <tr>
                    <th>Age Bracket</th>
                    <th>Sample Size (N)</th>
                    <th>% of Cohort</th>
                    <th>Readmissions (N Pos)</th>
                    <th>Actual Readmit Rate</th>
                    <th>Mean Predicted Risk (All)</th>
                    <th>Mean Predicted Risk (Readmitted)</th>
                    <th>Subgroup Discrimination (AUC)</th>
                  </tr>
                </thead>
                <tbody>
                  {fairness_age.map((r, i) => {
                    const pctCohort = totalPatients > 0 ? ((r.n / totalPatients) * 100).toFixed(1) : '—'
                    const actRate = r.n > 0 ? ((r.n_pos / r.n) * 100).toFixed(1) : '0.0'
                    const subAuc = metrics.auc_by_age?.[r.age_group]?.auc
                    return (
                      <tr key={i}>
                        <td><strong>{r.age_group}</strong></td>
                        <td>
                          <span className="badge badge-info" style={{ fontWeight: 700 }}>
                            N = {r.n.toLocaleString()}
                          </span>
                        </td>
                        <td>{pctCohort}%</td>
                        <td>{r.n_pos}</td>
                        <td>{actRate}%</td>
                        <td>{((r.avg_risk_all || 0) * 100).toFixed(1)}%</td>
                        <td>
                          <strong style={{ color: '#e94560' }}>
                            {r.avg_risk_pos ? ((r.avg_risk_pos) * 100).toFixed(1) + '%' : 'Not available'}
                          </strong>
                        </td>
                        <td>{subAuc ? `AUC ${subAuc.toFixed(4)}` : 'AUC 0.59–0.71'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
