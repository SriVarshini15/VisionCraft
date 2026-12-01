"""
app.py – FastAPI backend + static React UI server.
Run: python app.py
Serves API on /api/* and React build on /
"""
import json, sqlite3, datetime, os, pickle
from pathlib import Path
from typing import Optional
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Query
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel
import uvicorn

# ── Paths ─────────────────────────────────────────────────────────────────────
BASE_DIR     = Path(__file__).resolve().parent
DB_PATH      = BASE_DIR / "readmit.db"
RAG_PATH     = BASE_DIR / "rag_index.pkl"
MODEL_PATH   = BASE_DIR / "xgb_model.pkl"
STATIC_DIR   = BASE_DIR / "frontend" / "dist"
METRICS_FILE = BASE_DIR / "metrics.json"

# ── Startup: load RAG index and ML Pipeline ───────────────────────────────────
rag_index = {}
_model_cache = None
_explainer_cache = None

def get_ml_pipeline():
    global _model_cache, _explainer_cache
    if _model_cache is None and MODEL_PATH.exists():
        with open(MODEL_PATH, "rb") as f:
            _model_cache = pickle.load(f)
        try:
            import shap
            _explainer_cache = shap.TreeExplainer(_model_cache["model"])
        except Exception as e:
            print("SHAP explainer init error:", e)
            _explainer_cache = None
    return _model_cache, _explainer_cache

@asynccontextmanager
async def lifespan(app: FastAPI):
    global rag_index
    if RAG_PATH.exists():
        with open(RAG_PATH, "rb") as f:
            rag_index = pickle.load(f)
    yield

app = FastAPI(title="Hospital Readmission Risk API", lifespan=lifespan)

# ── DB helper ─────────────────────────────────────────────────────────────────
def get_db():
    conn = sqlite3.connect(DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return conn

def row_to_dict(row):
    return dict(row) if row else None

def rows_to_list(rows):
    return [dict(r) for r in rows]

# ── RAG retrieve ──────────────────────────────────────────────────────────────
def rag_retrieve(query: str, top_k: int = 3, threshold: float = 0.05):
    if not rag_index:
        return []
    from sklearn.metrics.pairwise import cosine_similarity
    vec   = rag_index["vectorizer"]
    mat   = rag_index["matrix"]
    q_vec = vec.transform([query])
    sims  = cosine_similarity(q_vec, mat).flatten()
    top   = sims.argsort()[::-1][:top_k]
    results = []
    for idx in top:
        if float(sims[idx]) < threshold:
            break
        c = rag_index["chunks"][int(idx)]
        results.append({
            "chunk_id": int(idx),
            "source": c["source"],
            "section": c["section"],
            "text": c["text"],
            "score": float(sims[idx]),
        })
    return results

# ═══════════════════════════════════════════════════════════════════════════════
#  API Routes
# ═══════════════════════════════════════════════════════════════════════════════

@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "db": DB_PATH.exists(),
        "model": MODEL_PATH.exists(),
        "rag": RAG_PATH.exists(),
        "frontend": STATIC_DIR.exists(),
    }

# ── Worklist ──────────────────────────────────────────────────────────────────
@app.get("/api/worklist")
def get_worklist(
    department: Optional[str] = None,
    band: Optional[str] = None,
    review_status: Optional[str] = None,
    overdue: Optional[bool] = False,
    q: Optional[str] = None,
    limit: int = 200,
):
    conn = get_db()
    cur  = conn.cursor()
    sql  = """
        SELECT p.*,
               COUNT(i.id) as action_count,
               SUM(CASE WHEN i.due_date < date('now') AND i.status != 'Completed' THEN 1 ELSE 0 END) as overdue_actions
        FROM patients p
        LEFT JOIN interventions i ON i.patient_id = p.id
        WHERE 1=1
    """
    params = []
    if q and q.strip():
        term = q.strip()
        if term.isdigit():
            sql += " AND (p.id = ? OR p.primary_diag LIKE ? OR p.department LIKE ?)"
            params.extend([int(term), f"%{term}%", f"%{term}%"])
        else:
            sql += " AND (p.primary_diag LIKE ? OR p.department LIKE ? OR p.discharge_group LIKE ? OR p.diag_code LIKE ?)"
            params.extend([f"%{term}%", f"%{term}%", f"%{term}%", f"%{term}%"])
    if department:
        sql += " AND p.department = ?"
        params.append(department)
    if band:
        sql += " AND p.band = ?"
        params.append(band)
    if review_status:
        sql += " AND p.review_status = ?"
        params.append(review_status)
    if overdue:
        sql += """
            AND (
                (p.review_status = 'Pending Review' AND (
                    (p.band = 'High' AND (julianday('now') - julianday(p.created_at))*24 >= 12.0) OR
                    (p.band = 'Medium' AND (julianday('now') - julianday(p.created_at))*24 >= 24.0) OR
                    ((julianday('now') - julianday(p.created_at))*24 >= 36.0)
                ))
                OR EXISTS (
                    SELECT 1 FROM interventions inv
                    WHERE inv.patient_id = p.id AND inv.due_date < date('now') AND inv.status != 'Completed'
                )
            )
        """
    sql += """
        GROUP BY p.id
        ORDER BY
          CASE p.band WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END,
          p.created_at ASC,
          p.risk_score DESC
        LIMIT ?
    """
    params.append(limit)
    rows = cur.execute(sql, params).fetchall()
    conn.close()
    
    now = datetime.datetime.now()
    result = []
    for r in rows:
        d = dict(r)
        d["drivers"] = json.loads(d["drivers"]) if d["drivers"] else []
        
        # Calculate review age
        try:
            cat = datetime.datetime.fromisoformat(d.get("created_at", ""))
            diff_h = max(0.1, round((now - cat).total_seconds() / 3600.0, 1))
        except Exception:
            diff_h = 1.0
            
        d["review_age_hours"] = diff_h
        if diff_h >= 24:
            d["review_age_str"] = f"{diff_h / 24.0:.1f}d"
        else:
            d["review_age_str"] = f"{diff_h:.1f}h"
            
        # Overdue reviews: Pending Review waiting >= 12h for High or >= 24h for Medium/Low, or overdue actions
        is_overdue = (d.get("review_status") == "Pending Review" and (
            (d.get("band") == "High" and diff_h >= 12.0) or
            (d.get("band") == "Medium" and diff_h >= 24.0) or
            diff_h >= 36.0
        )) or (d.get("overdue_actions") or 0) > 0
        d["is_overdue"] = bool(is_overdue)
        result.append(d)
    return result

@app.get("/api/worklist/filters")
def get_worklist_filters():
    conn = get_db()
    cur  = conn.cursor()
    depts  = [r[0] for r in cur.execute("SELECT DISTINCT department FROM patients ORDER BY department").fetchall()]
    bands  = ["High", "Medium", "Low"]
    status = [r[0] for r in cur.execute("SELECT DISTINCT review_status FROM patients ORDER BY review_status").fetchall()]
    conn.close()
    return {"departments": depts, "bands": bands, "review_statuses": status}

# ── Prediction Enrichment Helper ──────────────────────────────────────────────
# Deterministic only — no LLM, no AI-generated clinical text. All rules-based.
def compute_prediction_meta(
    risk_score: float,
    band: str,
    number_inpatient: int = 0,
    number_emergency: int = 0,
    discharge_group: str = "Home",
    num_medications: int = 0,
    a1c_result_gt8: int = 0,
    a1c_result_gt7: int = 0,
    med_changed: int = 0,
    time_in_hospital: int = 1,
    number_diagnoses: int = 1,
) -> dict:
    """
    Returns readmission prediction metadata for display.
    Windows & percentiles are deterministic approximations derived from
    model threshold calibration (85th pct = 0.5933, 60th pct = 0.4767).
    7-day and 14-day estimates use published clinical distribution ratios
    (~28% of 30-day readmissions occur in week 1, ~58% within 2 weeks).
    All values are decision-support estimates — clinician review required.
    """
    pct = float(risk_score)
    HIGH_T = 0.5933   # 85th percentile threshold (from training distribution)
    MED_T  = 0.4767   # 60th percentile threshold

    # Readmission return window (deterministic bucketing)
    if pct >= 0.72:
        window, days_est, urgency = "Within 7 days",        5,  "Critical"
    elif pct >= HIGH_T:
        window, days_est, urgency = "Within 7–14 days",    10,  "High"
    elif pct >= 0.53:
        window, days_est, urgency = "Within 15–21 days",   18,  "Moderate"
    elif pct >= MED_T:
        window, days_est, urgency = "Within 22–30 days",   25,  "Moderate"
    else:
        window, days_est, urgency = "Low risk — >30 days", 45,  "Low"

    # Risk percentile approximation
    if pct >= HIGH_T:
        rank = 85 + min(14, int((pct - HIGH_T) / max(0.001, 1.0 - HIGH_T) * 15))
    elif pct >= MED_T:
        rank = 60 + int((pct - MED_T) / max(0.001, HIGH_T - MED_T) * 25)
    else:
        rank = max(1, int(pct / max(0.001, MED_T) * 60))

    # Timeline probabilities (clinical literature distribution ratios)
    prob_7d  = round(min(pct * 0.28, pct), 4)
    prob_14d = round(min(pct * 0.58, pct), 4)

    # Modifiable risk factors (evidence-based protocol triggers, deterministic)
    modifiable = []
    if a1c_result_gt8:
        modifiable.append({"factor": "Elevated HbA1c (>8%)", "recommendation": "Intensified outpatient diabetes management & educator referral", "impact": "High"})
    elif a1c_result_gt7:
        modifiable.append({"factor": "Elevated HbA1c (>7%)", "recommendation": "Glycemic monitoring & dietary counseling at follow-up", "impact": "Medium"})
    if med_changed:
        modifiable.append({"factor": "Medication Regimen Changed During Stay", "recommendation": "Pharmacist-led medication reconciliation within 48 hours post-discharge", "impact": "High"})
    if num_medications >= 15:
        modifiable.append({"factor": f"Polypharmacy ({num_medications} medications)", "recommendation": "Clinical pharmacist review to rationalize medication burden", "impact": "Medium"})
    if number_inpatient >= 2:
        modifiable.append({"factor": f"Frequent Prior Inpatient Admissions ({number_inpatient})", "recommendation": "Intensive care transition program & primary care coordination", "impact": "High"})
    if number_emergency >= 2:
        modifiable.append({"factor": f"Frequent ER Visits ({number_emergency})", "recommendation": "PCP appointment within 7 days + community health worker assignment", "impact": "Medium"})
    if discharge_group in ("Left AMA", "Other") and band != "Low":
        modifiable.append({"factor": "Non-standard Discharge Disposition", "recommendation": "Enhanced discharge planning & 24-hour post-discharge callback protocol", "impact": "High"})
    if time_in_hospital >= 7 and discharge_group == "Home":
        modifiable.append({"factor": f"Long Inpatient Stay ({time_in_hospital} days) → Home Discharge", "recommendation": "Home health visit scheduled within 5 days of discharge", "impact": "Medium"})
    if number_diagnoses >= 7:
        modifiable.append({"factor": f"High Diagnostic Complexity ({number_diagnoses} diagnoses)", "recommendation": "Care plan coordination across specialist teams before discharge", "impact": "Medium"})

    return {
        "readmission_window":  window,
        "days_estimate":       days_est,
        "urgency":             urgency,
        "risk_percentile":     rank,
        "prob_7day":           prob_7d,
        "prob_14day":          prob_14d,
        "prob_30day":          round(pct, 4),
        "modifiable_factors":  modifiable,
        "disclaimer": "Readmission window is a model-derived estimate for decision support only. 7-day and 14-day figures are approximations based on published clinical distribution ratios. Not validated for current clinical practice.",
    }

# ── Patient Lookup (Check ID in DB) ───────────────────────────────────────────
# IMPORTANT: Must be declared BEFORE /api/patients/{patient_id} to avoid path conflict
@app.get("/api/patients/lookup")
def lookup_patient_api(patient_id: int):
    conn = get_db()
    cur = conn.cursor()
    p = cur.execute("SELECT * FROM patients WHERE id=?", (patient_id,)).fetchone()
    if p:
        p_dict = dict(p)
        try:
            p_dict["drivers"] = json.loads(p_dict.get("drivers", "[]"))
        except Exception:
            p_dict["drivers"] = []
        invs = rows_to_list(cur.execute("SELECT * FROM interventions WHERE patient_id=?", (patient_id,)).fetchall())
        reviews = rows_to_list(cur.execute("SELECT * FROM reviews WHERE patient_id=? ORDER BY timestamp DESC", (patient_id,)).fetchall())
        pred_meta = compute_prediction_meta(
            risk_score=p_dict.get("risk_score", 0),
            band=p_dict.get("band", "Low"),
            number_inpatient=p_dict.get("number_inpatient", 0),
            number_emergency=p_dict.get("number_emergency", 0),
            discharge_group=p_dict.get("discharge_group", "Home"),
            num_medications=p_dict.get("num_medications", 0),
            a1c_result_gt8=p_dict.get("a1c_result_gt8", 0),
            a1c_result_gt7=p_dict.get("a1c_result_gt7", 0),
            med_changed=p_dict.get("med_changed", 0),
            time_in_hospital=p_dict.get("time_in_hospital", 1),
            number_diagnoses=p_dict.get("number_diagnoses", 1),
        )
        conn.close()
        return {
            "exists": True,
            "patient": p_dict,
            "interventions": invs,
            "reviews": reviews,
            "prediction": pred_meta,
            "message": f"Patient #{patient_id} found in existing database records."
        }
    conn.close()
    return {
        "exists": False,
        "patient": None,
        "interventions": [],
        "reviews": [],
        "message": f"Patient ID #{patient_id} was not found in the database. Please provide clinical admission details to calculate 30-day readmission risk."
    }

# ── New Patient Intake & Readmission Factor Assessment ────────────────────────
class PatientIntakeRequest(BaseModel):
    patient_id: int
    department: str = "InternalMedicine"
    age: int = 65
    gender: str = "Female"
    time_in_hospital: int = 4
    num_medications: int = 12
    num_lab_procedures: int = 35
    num_procedures: int = 1
    number_diagnoses: int = 6
    number_inpatient: int = 0
    number_emergency: int = 0
    number_outpatient: int = 0
    med_changed: bool = False
    on_diabetes_med: bool = True
    a1c_tested: bool = True
    a1c_level: str = "normal"      # "gt8", "gt7", "normal", "none"
    insulin_status: int = 0        # 0: None, 1: Steady, 2: Adjusted
    primary_diag_group: str = "Circulatory"
    diag_code: Optional[str] = "414"
    discharge_group: str = "Home"
    admission_type: str = "Emergency"
    admission_source: str = "Emergency Room"
    race: str = "Unknown"

@app.post("/api/patients/intake")
def intake_patient(body: PatientIntakeRequest):
    conn = get_db()
    cur = conn.cursor()
    existing = cur.execute("SELECT id FROM patients WHERE id=?", (body.patient_id,)).fetchone()
    if existing:
        conn.close()
        return lookup_patient_api(body.patient_id)

    # 1. Feature preparation
    ml_data, explainer = get_ml_pipeline()
    if not ml_data:
        conn.close()
        raise HTTPException(500, "XGBoost model file not loaded")

    model = ml_data["model"]
    fnames = ml_data["feature_names"]
    high_thresh = ml_data["high_thresh"]
    med_thresh = ml_data["medium_thresh"]

    age_mid = float(body.age)
    if body.age < 20: age_group = "[10-20)"
    elif body.age < 30: age_group = "[20-30)"
    elif body.age < 40: age_group = "[30-40)"
    elif body.age < 50: age_group = "[40-50)"
    elif body.age < 60: age_group = "[50-60)"
    elif body.age < 70: age_group = "[60-70)"
    elif body.age < 80: age_group = "[70-80)"
    elif body.age < 90: age_group = "[80-90)"
    else: age_group = "[90-100)"

    total_prior_visits = body.number_inpatient + body.number_emergency + body.number_outpatient
    meds_per_day = body.num_medications / max(1, body.time_in_hospital)
    a1c_tested_val = 1 if body.a1c_tested and body.a1c_level != "none" else 0
    a1c_result_gt7_val = 1 if body.a1c_level in ("gt7", "gt8") else 0
    a1c_result_gt8_val = 1 if body.a1c_level == "gt8" else 0
    med_changed_val = 1 if body.med_changed else 0
    on_diab_val = 1 if body.on_diabetes_med else 0

    feature_dict = {
        "age_mid": age_mid,
        "time_in_hospital": float(body.time_in_hospital),
        "num_lab_procedures": float(body.num_lab_procedures),
        "num_procedures": float(body.num_procedures),
        "num_medications": float(body.num_medications),
        "number_outpatient": float(body.number_outpatient),
        "number_emergency": float(body.number_emergency),
        "number_inpatient": float(body.number_inpatient),
        "number_diagnoses": float(body.number_diagnoses),
        "total_prior_visits": float(total_prior_visits),
        "meds_per_day": float(meds_per_day),
        "a1c_tested": a1c_tested_val,
        "a1c_result_gt7": a1c_result_gt7_val,
        "a1c_result_gt8": a1c_result_gt8_val,
        "med_changed": med_changed_val,
        "on_diabetes_med": on_diab_val,
        "insulin_status": float(body.insulin_status),
        f"gender_{body.gender}": 1,
        f"department_{body.department}": 1,
        f"discharge_group_{body.discharge_group}": 1,
        f"admission_type_name_{body.admission_type}": 1,
        f"admission_source_name_{body.admission_source}": 1,
        f"primary_diag_group_{body.primary_diag_group}": 1,
    }

    import numpy as np
    row_vec = np.array([[feature_dict.get(col, 0.0) for col in fnames]])

    # 2. Risk score & Band
    risk_score = float(model.predict_proba(row_vec)[0, 1])
    if risk_score >= high_thresh:
        band = "High"
        review_status = "Pending Review"
    elif risk_score >= med_thresh:
        band = "Medium"
        review_status = "Pending Review"
    else:
        band = "Low"
        review_status = "Reviewed"

    # 3. SHAP drivers
    PLAIN_LABELS = {
        "age_mid": "Age midpoint",
        "time_in_hospital": "Length of stay",
        "num_lab_procedures": "Lab procedures count",
        "num_procedures": "Procedures performed",
        "num_medications": "Total medications",
        "number_outpatient": "Prior outpatient visits",
        "number_emergency": "Prior ER visits",
        "number_inpatient": "Prior inpatient visits",
        "number_diagnoses": "Number of diagnoses",
        "total_prior_visits": "Total prior visits",
        "meds_per_day": "Medications per day",
        "a1c_tested": "A1C tested",
        "a1c_result_gt7": "A1C >7%",
        "a1c_result_gt8": "A1C >8%",
        "med_changed": "Medication changed during stay",
        "on_diabetes_med": "On diabetes medication",
        "insulin_status": "Insulin regimen",
    }
    drivers = []
    if explainer is not None:
        try:
            raw_shap = explainer.shap_values(row_vec)
            # Handle both old SHAP (ndarray shape (1,N)) and new SHAP (list of arrays)
            if isinstance(raw_shap, list):
                s_row = raw_shap[1][0] if len(raw_shap) > 1 else raw_shap[0][0]
            else:
                s_row = raw_shap[0] if raw_shap.ndim == 2 else raw_shap
            for i, sv in enumerate(s_row):
                if sv <= 0: continue
                col_name = fnames[i]
                c_val = feature_dict.get(col_name, 0)
                if c_val <= 0 and "group" not in col_name and "department" not in col_name:
                    continue
                label = PLAIN_LABELS.get(col_name, col_name.replace("primary_diag_group_", "Diagnosis: ").replace("department_", "Dept: ").replace("_", " ").title())
                val_str = str(int(c_val)) if isinstance(c_val, (int, float)) and c_val == int(c_val) else f"{c_val:.1f}"
                if col_name in ("a1c_result_gt7", "a1c_result_gt8", "med_changed", "on_diabetes_med"):
                    val_str = "Yes" if c_val else "No"
                elif col_name == "insulin_status":
                    val_str = "Adjusted" if c_val == 2 else ("Steady" if c_val == 1 else "None")
                drivers.append({"feature": col_name, "label": label, "value": val_str, "shap": float(sv)})
            drivers.sort(key=lambda x: -x["shap"])
            drivers = drivers[:3]
        except Exception as e:
            print("SHAP extraction error:", e)
            drivers = []

    # 4. Generate Intervention Rules
    today_dt = datetime.date.today()
    generated_rules = []
    if band != "Low":
        if body.number_inpatient >= 1 or total_prior_visits >= 3:
            generated_rules.append({
                "rule_name": "prior_visits",
                "action": "48-Hour Post-Discharge Follow-up Call",
                "owner": "Care Coordinator",
                "priority": "High",
                "due_date": (today_dt + datetime.timedelta(days=2)).isoformat(),
                "evidence_source": "guideline_48hr_followup.md"
            })
        if body.num_medications >= 15 or body.med_changed:
            generated_rules.append({
                "rule_name": "polypharmacy",
                "action": "Clinical Pharmacist Medication Reconciliation",
                "owner": "Clinical Pharmacist",
                "priority": "High",
                "due_date": (today_dt + datetime.timedelta(days=3)).isoformat(),
                "evidence_source": "guideline_medication_reconciliation.md"
            })
        if a1c_result_gt7_val or a1c_result_gt8_val:
            generated_rules.append({
                "rule_name": "a1c_high",
                "action": "Outpatient Diabetes Educator Referral",
                "owner": "Diabetes Educator",
                "priority": "Medium",
                "due_date": (today_dt + datetime.timedelta(days=5)).isoformat(),
                "evidence_source": "guideline_a1c_management.md"
            })
        if body.number_emergency >= 2:
            generated_rules.append({
                "rule_name": "er_overuse",
                "action": "PCP Follow-up Appointment within 7 Days",
                "owner": "Care Coordinator",
                "priority": "Medium",
                "due_date": (today_dt + datetime.timedelta(days=7)).isoformat(),
                "evidence_source": "guideline_er_overuse_pcp.md"
            })
        if body.discharge_group == "Home" and body.time_in_hospital >= 7:
            generated_rules.append({
                "rule_name": "long_stay_home",
                "action": "Post-Discharge Home Clinical Visit",
                "owner": "Home Health RN",
                "priority": "Medium",
                "due_date": (today_dt + datetime.timedelta(days=5)).isoformat(),
                "evidence_source": "guideline_home_visits.md"
            })
        if body.discharge_group in ("Facility", "Other") and "Transfer" in body.discharge_group:
            generated_rules.append({
                "rule_name": "facility_discharge",
                "action": "Care Handoff & Transfer Summary Call",
                "owner": "Care Coordinator",
                "priority": "High",
                "due_date": (today_dt + datetime.timedelta(days=1)).isoformat(),
                "evidence_source": "guideline_facility_handoff.md"
            })
        if not generated_rules:
            generated_rules.append({
                "rule_name": "default_followup",
                "action": "Standard Transitional Care Outreach Call",
                "owner": "Care Coordinator",
                "priority": "Medium",
                "due_date": (today_dt + datetime.timedelta(days=3)).isoformat(),
                "evidence_source": "guideline_transitional_care.md"
            })

    # 5. Insert patient into DB
    now_str = datetime.datetime.now().isoformat()
    cur.execute("""
        INSERT INTO patients (
            id, encounter_idx, risk_score, band, drivers, review_status, department,
            actual_label, race, age_group, age_mid, discharge_group, primary_diag, diag_code,
            number_inpatient, num_medications, med_changed, a1c_tested, a1c_result_gt7, a1c_result_gt8,
            number_emergency, number_outpatient, num_lab_procedures, num_procedures, time_in_hospital,
            total_prior_visits, meds_per_day, insulin_status, on_diabetes_med, created_at
        ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    """, (
        body.patient_id, body.patient_id, round(risk_score, 4), band, json.dumps(drivers),
        review_status, body.department, 0, body.race, age_group, age_mid, body.discharge_group,
        body.primary_diag_group, body.diag_code or "Unknown",
        body.number_inpatient, body.num_medications, med_changed_val, a1c_tested_val,
        a1c_result_gt7_val, a1c_result_gt8_val, body.number_emergency, body.number_outpatient,
        body.num_lab_procedures, body.num_procedures, body.time_in_hospital,
        total_prior_visits, round(meds_per_day, 2), body.insulin_status, on_diab_val, now_str
    ))

    # 6. Insert interventions into DB
    inserted_invs = []
    for r in generated_rules:
        cur.execute("""
            INSERT INTO interventions (
                patient_id, rule_name, action, owner, priority, due_date, status, notes, updated_at, evidence_source, readmitted_outcome
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?)
        """, (
            body.patient_id, r["rule_name"], r["action"], r["owner"], r["priority"],
            r["due_date"], "Recommended", "", now_str, r.get("evidence_source", ""), "Pending"
        ))
        r["id"] = cur.lastrowid
        r["patient_id"] = body.patient_id
        r["status"] = "Recommended"
        inserted_invs.append(r)

    conn.commit()
    conn.close()

    pred_meta = compute_prediction_meta(
        risk_score=risk_score,
        band=band,
        number_inpatient=body.number_inpatient,
        number_emergency=body.number_emergency,
        discharge_group=body.discharge_group,
        num_medications=body.num_medications,
        a1c_result_gt8=a1c_result_gt8_val,
        a1c_result_gt7=a1c_result_gt7_val,
        med_changed=med_changed_val,
        time_in_hospital=body.time_in_hospital,
        number_diagnoses=body.number_diagnoses,
    )

    return {
        "success": True,
        "exists": False,
        "patient": {
            "id": body.patient_id,
            "risk_score": round(risk_score, 4),
            "band": band,
            "drivers": drivers,
            "review_status": review_status,
            "department": body.department,
            "age_group": age_group,
            "time_in_hospital": body.time_in_hospital,
            "primary_diag": body.primary_diag_group,
            "discharge_group": body.discharge_group
        },
        "interventions": inserted_invs,
        "prediction": pred_meta,
        "message": f"New patient #{body.patient_id} enrolled. 30-day readmission risk: {risk_score:.1%} ({band} Risk Band)."
    }

# ── Patient Detail ────────────────────────────────────────────────────────────
@app.get("/api/patients/{patient_id}")
def get_patient(patient_id: int):
    conn = get_db()
    cur  = conn.cursor()
    p = cur.execute("SELECT * FROM patients WHERE id=?", (patient_id,)).fetchone()
    if not p:
        conn.close()
        raise HTTPException(404, "Patient not found")
    patient = dict(p)
    patient["drivers"] = json.loads(patient["drivers"]) if patient["drivers"] else []

    # Interventions (Recommended → pending approval)
    invs = cur.execute(
        "SELECT * FROM interventions WHERE patient_id=? ORDER BY priority",
        (patient_id,)
    ).fetchall()
    interventions = []
    for inv in invs:
        d = dict(inv)
        d["evidence"] = json.loads(d["evidence_source"]) if d["evidence_source"] else []
        interventions.append(d)

    # Reviews
    reviews = rows_to_list(
        cur.execute("SELECT * FROM reviews WHERE patient_id=? ORDER BY timestamp DESC", (patient_id,)).fetchall()
    )
    conn.close()
    return {"patient": patient, "interventions": interventions, "reviews": reviews}

# ── Review submission ─────────────────────────────────────────────────────────
class ReviewSubmit(BaseModel):
    reviewer: str
    decision: str           # "approve_all" | "approve_subset" | "reject"
    approved_intervention_ids: list[int] = []
    reason: Optional[str] = None

@app.post("/api/patients/{patient_id}/review")
def submit_review(patient_id: int, body: ReviewSubmit):
    if not body.reviewer.strip():
        raise HTTPException(400, "Reviewer name is required")
    if body.decision in ("approve_subset", "reject") and not body.reason:
        raise HTTPException(400, "A reason is required for edit/reject")

    conn = get_db()
    cur  = conn.cursor()
    now  = datetime.datetime.now().isoformat()

    p = cur.execute("SELECT * FROM patients WHERE id=?", (patient_id,)).fetchone()
    if not p:
        conn.close()
        raise HTTPException(404, "Patient not found")

    if body.decision == "approve_all":
        # Approve all Recommended interventions
        cur.execute(
            "UPDATE interventions SET status='Approved', updated_at=? WHERE patient_id=? AND status='Recommended'",
            (now, patient_id)
        )
        new_status = "Approved"
    elif body.decision == "approve_subset":
        # Approve selected, reject others
        all_invs = cur.execute(
            "SELECT id FROM interventions WHERE patient_id=? AND status='Recommended'",
            (patient_id,)
        ).fetchall()
        for inv in all_invs:
            if inv["id"] in body.approved_intervention_ids:
                cur.execute("UPDATE interventions SET status='Approved', updated_at=? WHERE id=?", (now, inv["id"]))
            else:
                cur.execute("UPDATE interventions SET status='Rejected', updated_at=? WHERE id=?", (now, inv["id"]))
        new_status = "Reviewed"
    else:  # reject
        cur.execute(
            "UPDATE interventions SET status='Rejected', updated_at=? WHERE patient_id=? AND status='Recommended'",
            (now, patient_id)
        )
        new_status = "Rejected"

    cur.execute(
        "UPDATE patients SET review_status=? WHERE id=?",
        (new_status, patient_id)
    )
    cur.execute(
        "INSERT INTO reviews (patient_id, reviewer, decision, reason, timestamp) VALUES (?,?,?,?,?)",
        (patient_id, body.reviewer, body.decision, body.reason or "", now)
    )
    conn.commit()
    conn.close()
    return {"success": True, "new_status": new_status}

# ── Discharge Summary ─────────────────────────────────────────────────────────
@app.get("/api/patients/{patient_id}/discharge_summary")
def get_discharge_summary(patient_id: int):
    conn = get_db()
    cur  = conn.cursor()
    p = dict(cur.execute("SELECT * FROM patients WHERE id=?", (patient_id,)).fetchone() or {})
    if not p:
        conn.close()
        raise HTTPException(404, "Patient not found")

    drivers = json.loads(p.get("drivers","[]"))
    invs = rows_to_list(
        cur.execute(
            "SELECT * FROM interventions WHERE patient_id=? AND status='Approved'",
            (patient_id,)
        ).fetchall()
    )
    conn.close()

    # Retrieve supporting KB text
    query = " ".join(d["label"] for d in drivers) + " " + p.get("primary_diag","")
    kb_snippets = rag_retrieve(query, top_k=3)

    def val_or_na(val):
        if val is None or str(val).strip() in ("", "?", "Unknown", "N/A", "None"):
            return "Not available"
        return str(val)

    # Build deterministic template-based summary
    driver_lines = "\n".join(f"  • {d['label']}: {d['value']}" for d in drivers) or "  • No significant risk drivers identified."
    inv_lines    = "\n".join(f"  • {i['action']} (Due: {val_or_na(i.get('due_date'))}, Owner: {val_or_na(i.get('owner'))})" for i in invs) or "  • No approved interventions."
    kb_section   = ""
    for snip in kb_snippets:
        kb_section += f"\n\n> \"{snip['text']}\"\n> — Source: {snip['source']}, Section: {snip['section']}"

    summary = f"""DISCHARGE SUMMARY (Decision Support – Clinician Reviewed)
{'='*60}
Risk Band:         {val_or_na(p.get('band'))}
Risk Score:        {p.get('risk_score',0):.1%}
Department:        {val_or_na(p.get('department'))}
Primary Diagnosis: {val_or_na(p.get('primary_diag'))} (ICD-9: {val_or_na(p.get('diag_code'))})
Discharge Group:   {val_or_na(p.get('discharge_group'))}
Age Group:         {val_or_na(p.get('age_group'))}
Length of Stay:    {val_or_na(p.get('time_in_hospital'))} days
Medications Count: {val_or_na(p.get('num_medications'))}

RISK DRIVERS (Attribution)
{driver_lines}

CLINICIAN-APPROVED CARE PLAN
{inv_lines}

CLINICAL GUIDELINES EVIDENCE (Knowledge Base)
{'—'*40}{kb_section if kb_section else chr(10)+'  No matching guidelines found.'}

CLINICAL GOVERNANCE & SAFETY NOTICE
Decision support only. Model trained on diabetic inpatients from 1999–2008. Not validated for current clinical practice. Clinician review required before any action is taken.
"""
    return {"summary": summary, "kb_snippets": kb_snippets}

@app.put("/api/patients/{patient_id}/discharge_summary")
def update_discharge_summary(patient_id: int, body: dict):
    # Store updated summary (in a real system, write to DB; here we just echo it back)
    return {"summary": body.get("summary", ""), "saved": True}

# ── Follow-up Tracker ─────────────────────────────────────────────────────────
RULE_TYPE_MAP = {
    "prior_visits": "48-Hour Follow-up Call",
    "polypharmacy": "Medication Reconciliation",
    "a1c_high": "Diabetes Educator Referral",
    "er_overuse": "PCP Follow-up (7-day)",
    "long_stay_home": "Post-Discharge Home Visit",
    "facility_discharge": "Facility Care Handoff",
    "default_followup": "Transitional Care Follow-up",
}

@app.get("/api/tracker")
def get_tracker(
    department: Optional[str] = None,
    status: Optional[str] = None,
    priority: Optional[str] = None,
):
    conn = get_db()
    cur  = conn.cursor()

    # Migration safeguards
    try:
        cur.execute("ALTER TABLE interventions ADD COLUMN readmitted_outcome TEXT")
    except Exception:
        pass
    cur.execute("""
        CREATE TABLE IF NOT EXISTS intervention_history (
            id                  INTEGER PRIMARY KEY AUTOINCREMENT,
            intervention_id     INTEGER,
            status              TEXT,
            notes               TEXT,
            readmitted_outcome  TEXT,
            updated_at          TEXT,
            FOREIGN KEY (intervention_id) REFERENCES interventions(id)
        )
    """)
    conn.commit()

    sql  = """
        SELECT i.id, i.patient_id, i.rule_name, i.action, i.owner, i.priority, i.due_date,
               i.status, i.notes, i.updated_at, i.readmitted_outcome,
               p.band, p.department, p.risk_score, p.primary_diag, p.review_status,
               CASE WHEN i.due_date < date('now') AND i.status != 'Completed' THEN 1 ELSE 0 END as is_overdue,
               COUNT(i.id) OVER (PARTITION BY i.patient_id) as patient_total_actions,
               SUM(CASE WHEN i.status = 'Completed' THEN 1 ELSE 0 END) OVER (PARTITION BY i.patient_id) as patient_completed_actions
        FROM interventions i
        JOIN patients p ON p.id = i.patient_id
        WHERE p.review_status IN ('Approved', 'Reviewed')
          AND i.status IN ('Approved', 'Scheduled', 'Completed', 'Unreachable')
    """
    params = []
    if department:
        sql += " AND p.department=?"
        params.append(department)
    if status:
        sql += " AND i.status=?"
        params.append(status)
    if priority:
        sql += " AND i.priority=?"
        params.append(priority)
    sql += " ORDER BY is_overdue DESC, i.priority DESC, i.due_date ASC"
    rows = cur.execute(sql, params).fetchall()
    conn.close()

    results = []
    for r in rows:
        d = dict(r)
        d["intervention_type"] = RULE_TYPE_MAP.get(d["rule_name"], d["rule_name"].replace("_", " ").title())
        tot = d.get("patient_total_actions") or 1
        comp = d.get("patient_completed_actions") or 0
        d["care_plan_progress_pct"] = round((comp / max(1, tot)) * 100)
        results.append(d)
    return results

class TrackerUpdate(BaseModel):
    status: str             # Recommended | Approved | Scheduled | Completed | Unreachable
    notes: Optional[str]    = None
    readmitted: Optional[str] = None   # 'Yes' | 'No' | 'Undetermined'

@app.put("/api/tracker/{intervention_id}")
def update_tracker(intervention_id: int, body: TrackerUpdate):
    allowed = {"Recommended", "Approved", "Scheduled", "Completed", "Unreachable"}
    if body.status not in allowed:
        raise HTTPException(400, f"Status must be one of {allowed}")
    conn = get_db()
    cur  = conn.cursor()
    now  = datetime.datetime.now().isoformat()

    readmitted_str = body.readmitted
    if readmitted_str not in ("Yes", "No", "Undetermined", None):
        readmitted_str = "Yes" if readmitted_str in ("true", "True", True) else "No"

    cur.execute(
        """UPDATE interventions
           SET status=?, notes=?, updated_at=?, readmitted_outcome=?
           WHERE id=?""",
        (body.status, body.notes or "", now, readmitted_str, intervention_id)
    )

    # Maintain intervention history audit log
    cur.execute(
        """INSERT INTO intervention_history (intervention_id, status, notes, readmitted_outcome, updated_at)
           VALUES (?,?,?,?,?)""",
        (intervention_id, body.status, body.notes or "", readmitted_str, now)
    )

    conn.commit()
    conn.close()
    return {"success": True}

@app.get("/api/tracker/{intervention_id}/history")
def get_intervention_history(intervention_id: int):
    conn = get_db()
    cur  = conn.cursor()
    cur.execute("""
        CREATE TABLE IF NOT EXISTS intervention_history (
            id                  INTEGER PRIMARY KEY AUTOINCREMENT,
            intervention_id     INTEGER,
            status              TEXT,
            notes               TEXT,
            readmitted_outcome  TEXT,
            updated_at          TEXT,
            FOREIGN KEY (intervention_id) REFERENCES interventions(id)
        )
    """)
    rows = cur.execute(
        "SELECT * FROM intervention_history WHERE intervention_id=? ORDER BY updated_at DESC",
        (intervention_id,)
    ).fetchall()
    conn.close()
    return rows_to_list(rows)

# ── Dashboard ─────────────────────────────────────────────────────────────────
@app.get("/api/dashboard")
def get_dashboard():
    conn = get_db()
    cur  = conn.cursor()

    # Readmission rate by department (actual vs predicted, patient count, high-risk count)
    dept_rows = cur.execute("""
        SELECT department,
               COUNT(*) as total,
               SUM(actual_label) as actual_readmit,
               SUM(CASE WHEN band='High' THEN 1 ELSE 0 END) as predicted_high,
               SUM(CASE WHEN band='Medium' THEN 1 ELSE 0 END) as predicted_medium,
               AVG(risk_score) as avg_risk
        FROM patients GROUP BY department ORDER BY avg_risk DESC
    """).fetchall()

    # Band distribution
    band_rows = cur.execute("""
        SELECT band, COUNT(*) as count
        FROM patients GROUP BY band
    """).fetchall()

    # Intervention status across all
    inv_rows = cur.execute("""
        SELECT status, COUNT(*) as count
        FROM interventions GROUP BY status
    """).fetchall()

    # Review status
    rev_rows = cur.execute("""
        SELECT review_status, COUNT(*) as count
        FROM patients GROUP BY review_status
    """).fetchall()

    # Rates for APPROVED interventions: completion, scheduling, unreachable, overdue
    approved_rates_row = cur.execute("""
        SELECT
            COUNT(*) as total_approved,
            SUM(CASE WHEN i.status = 'Completed' THEN 1 ELSE 0 END) as completed_count,
            SUM(CASE WHEN i.status = 'Scheduled' THEN 1 ELSE 0 END) as scheduled_count,
            SUM(CASE WHEN i.status = 'Unreachable' THEN 1 ELSE 0 END) as unreachable_count,
            SUM(CASE WHEN i.due_date < date('now') AND i.status != 'Completed' THEN 1 ELSE 0 END) as overdue_count
        FROM interventions i
        JOIN patients p ON p.id = i.patient_id
        WHERE p.review_status IN ('Approved', 'Reviewed')
    """).fetchone()

    tot_appr    = approved_rates_row[0] if (approved_rates_row and approved_rates_row[0]) else 0
    comp_cnt    = approved_rates_row[1] if (approved_rates_row and approved_rates_row[1]) else 0
    sched_cnt   = approved_rates_row[2] if (approved_rates_row and approved_rates_row[2]) else 0
    unreach_cnt = approved_rates_row[3] if (approved_rates_row and approved_rates_row[3]) else 0
    overdue_cnt = approved_rates_row[4] if (approved_rates_row and approved_rates_row[4]) else 0

    approved_metrics = {
        "total_approved": tot_appr,
        "completed_count": comp_cnt,
        "scheduled_count": sched_cnt,
        "unreachable_count": unreach_cnt,
        "overdue_count": overdue_cnt,
        "completion_rate": round((comp_cnt / max(1, tot_appr)) * 100, 1) if tot_appr > 0 else 0.0,
        "scheduling_rate": round((sched_cnt / max(1, tot_appr)) * 100, 1) if tot_appr > 0 else 0.0,
        "unreachable_rate": round((unreach_cnt / max(1, tot_appr)) * 100, 1) if tot_appr > 0 else 0.0,
        "overdue_rate": round((overdue_cnt / max(1, tot_appr)) * 100, 1) if tot_appr > 0 else 0.0,
    }

    # Fairness: Sample sizes, readmission counts & avg risks by race
    race_rows = cur.execute("""
        SELECT race,
               COUNT(*) as n,
               AVG(CASE WHEN actual_label=1 THEN risk_score ELSE NULL END) as avg_risk_pos,
               AVG(risk_score) as avg_risk_all,
               SUM(actual_label) as n_pos
        FROM patients WHERE race != ''
        GROUP BY race ORDER BY n DESC
    """).fetchall()

    # Age group breakdown with sample sizes
    age_rows = cur.execute("""
        SELECT age_group,
               COUNT(*) as n,
               AVG(CASE WHEN actual_label=1 THEN risk_score ELSE NULL END) as avg_risk_pos,
               AVG(risk_score) as avg_risk_all,
               SUM(actual_label) as n_pos
        FROM patients WHERE age_group != ''
        GROUP BY age_group ORDER BY age_group
    """).fetchall()

    new_intake_today = cur.execute(
        "SELECT COUNT(*) FROM patients WHERE id > 13998 AND date(created_at) = date('now')"
    ).fetchone()[0] or 0

    conn.close()

    metrics = {}
    if METRICS_FILE.exists():
        with open(METRICS_FILE) as f:
            metrics = json.load(f)

    return {
        "departments": rows_to_list(dept_rows),
        "band_distribution": rows_to_list(band_rows),
        "intervention_status": rows_to_list(inv_rows),
        "review_status": rows_to_list(rev_rows),
        "approved_metrics": approved_metrics,
        "fairness_race": rows_to_list(race_rows),
        "fairness_age": rows_to_list(age_rows),
        "metrics": metrics,
        "new_intake_today": new_intake_today,
    }

# ── Bed Capacity Estimate (Renamed: Estimated Potential Bed-Day Impact) ────────
@app.get("/api/dashboard/capacity")
def get_capacity():
    conn = get_db()
    cur  = conn.cursor()
    completed = cur.execute(
        "SELECT COUNT(*) FROM interventions WHERE status='Completed'"
    ).fetchone()[0] or 0
    avg_los = cur.execute("SELECT AVG(time_in_hospital) FROM patients").fetchone()[0] or 4.3
    # Modeling assumption: ~15% relative risk reduction for completed transitional care
    avoided = completed * 0.15
    impact_days = avoided * avg_los
    conn.close()
    return {
        "completed_interventions": completed,
        "estimated_potential_readmissions_avoided": round(avoided, 1),
        "avg_los_days": round(avg_los, 1),
        "estimated_potential_bed_day_impact": round(impact_days, 1),
        "assumptions": f"Non-causal projection based on Project RED / TCM benchmarks (~15% relative risk reduction for completed outreach × hospital avg LOS of {avg_los:.1f} days). Reflects estimated potential bed-day impact under protocol adherence, NOT proven causal savings."
    }

# ── Bonus: Reminder templates ─────────────────────────────────────────────────
@app.get("/api/reminders/{intervention_id}")
def get_reminder(intervention_id: int, lang: str = Query("en")):
    conn = get_db()
    cur  = conn.cursor()
    inv = dict(cur.execute("SELECT * FROM interventions WHERE id=?", (intervention_id,)).fetchone() or {})
    conn.close()
    if not inv:
        raise HTTPException(404, "Intervention not found")
    action = inv.get("action","")
    due    = inv.get("due_date","")
    templates = {
        "en": f"Reminder: {action} is due by {due}. Please contact the patient or responsible provider.",
        "te": f"గుర్తుచేపు: {action} తేదీ {due} లోపు పూర్తి చేయాలి. దయచేసి రోగికి లేదా సంబంధిత వైద్యుడికి సంప్రదించండి.",
        "hi": f"अनुस्मारक: {action} की नियत तारीख {due} है। कृपया रोगी या संबंधित प्रदाता से संपर्क करें।",
    }
    return {"language": lang, "message": templates.get(lang, templates["en"])}

# ── Bonus: Discharge instructions in Telugu/Hindi ──────────────────────────────
@app.get("/api/patients/{patient_id}/discharge_instructions")
def get_discharge_instructions(patient_id: int, lang: str = Query("en")):
    conn = get_db()
    cur  = conn.cursor()
    p = dict(cur.execute("SELECT * FROM patients WHERE id=?", (patient_id,)).fetchone() or {})
    conn.close()
    if not p:
        raise HTTPException(404, "Patient not found")
    band = p.get("band") or "Not available"
    diag = p.get("primary_diag") or "Not available"

    disclaimer_en = "Decision support only. Model trained on diabetic inpatients from 1999–2008. Not validated for current clinical practice."

    templates = {
        "en": f"""DISCHARGE INSTRUCTIONS
Your risk level is: {band}
Primary condition: {diag}
1. Take all medications as prescribed.
2. Keep all follow-up appointments.
3. If you feel worse, call your doctor or go to the nearest ER.
4. Check your blood sugar daily.
5. Eat healthy, stay active, and rest well.
SAFETY NOTICE: {disclaimer_en}""",
        "te": f"""డిశ్చార్జ్ సూచనలు
మీ ప్రమాద స్థాయి: {band}
ప్రాథమిక పరిస్థితి: {diag}
1. సూచించిన విధంగా అన్ని మందులు తీసుకోండి.
2. అన్ని ఫాలో-అప్ అపాయింట్‌మెంట్‌లు ఉంచుకోండి.
3. మీకు అనారోగ్యంగా అనిపిస్తే, మీ వైద్యుడికి కాల్ చేయండి లేదా సమీపంలోని అత్యవసర గదికి వెళ్ళండి.
4. ప్రతిరోజూ మీ రక్తంలో చక్కెర పరీక్షించుకోండి.
5. ఆరోగ్యకరమైన ఆహారం తినండి, చురుకుగా ఉండండి, సరిగ్గా విశ్రాంతి తీసుకోండి.
భద్రతా నోటీసు: నిర్ణయ సహాయం మాత్రమే. 1999-2008 నుండి మధుమేహ ఇన్-పేషెంట్ల డేటా ఆధారంగా నిర్మించబడింది. ప్రస్తుత క్లినికల్ ప్రాక్టీస్ కోసం ధృవీకరించబడలేదు.""",
        "hi": f"""छुट्टी निर्देश
आपका जोखिम स्तर: {band}
प्राथमिक स्थिति: {diag}
1. निर्धारित सभी दवाएं लें।
2. सभी फॉलो-अप अपॉइंटमेंट रखें।
3. यदि आप बीमार महसूस करें, तो अपने डॉक्टर को कॉल करें या निकटतम आपातकालीन कक्ष में जाएं।
4. प्रतिदिन अपना रक्त शर्करा जांचें।
5. स्वस्थ खाएं, सक्रिय रहें और अच्छी तरह आराम करें।
सुरक्षा सूचना: केवल निर्णय समर्थन। 1999-2008 के मधुमेह रोगियों के डेटा पर प्रशिक्षित मॉडल। वर्तमान नैदानिक अभ्यास के लिए मान्य नहीं है।""",
    }
    return {"language": lang, "instructions": templates.get(lang, templates["en"])}

# ── Serve React static files ───────────────────────────────────────────────────
if STATIC_DIR.exists():
    app.mount("/assets", StaticFiles(directory=str(STATIC_DIR / "assets")), name="assets")

    @app.get("/")
    def serve_root():
        return FileResponse(str(STATIC_DIR / "index.html"))

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        # API routes handled above; serve SPA for everything else
        if full_path.startswith("api/"):
            raise HTTPException(404)
        static_file = STATIC_DIR / full_path
        if static_file.exists() and static_file.is_file():
            return FileResponse(str(static_file))
        return FileResponse(str(STATIC_DIR / "index.html"))

if __name__ == "__main__":
    if not DB_PATH.exists():
        print("ERROR: readmit.db not found. Run: python train.py")
        raise SystemExit(1)
    port = int(os.environ.get("PORT", 8000))
    print("\n" + "=" * 50)
    print("  Hospital Readmission Assistant is running!")
    print(f"  Listening on: http://0.0.0.0:{port}")
    print("=" * 50 + "\n")
    uvicorn.run(app, host="0.0.0.0", port=port, log_level="info")
