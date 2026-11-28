"""
train.py – Hospital Readmission Risk pipeline.
Run: python train.py
Outputs: readmit.db, rag_index.pkl
"""
import os, re, sys, json, math, pickle, sqlite3, warnings, datetime
from pathlib import Path
import numpy as np
import pandas as pd
from sklearn.model_selection import train_test_split
from sklearn.metrics import roc_auc_score, precision_score, recall_score
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity
import xgboost as xgb
import shap

warnings.filterwarnings("ignore")

# ── Paths ────────────────────────────────────────────────────────────────────
VISIONCRAFT_DIR = Path(r"C:\Users\2000202587\Documents\VisionCraft")
CSV_PATH = VISIONCRAFT_DIR / "diabetic_data.csv"
IDS_PATH = VISIONCRAFT_DIR / "IDS_mapping.csv"

# Fallback to current working directory if needed
if not CSV_PATH.exists():
    CSV_PATH = Path("diabetic_data.csv")
if not IDS_PATH.exists():
    IDS_PATH = Path("IDS_mapping.csv")

DB_PATH  = Path("readmit.db")
RAG_PATH = Path("rag_index.pkl")
KB_DIR   = Path("kb")
MODEL_PATH = Path("xgb_model.pkl")

# ── 1. Parse IDS_mapping.csv ──────────────────────────────────────────────────
def parse_ids_mapping(path: Path) -> dict[str, dict[int, str]]:
    """Parse 3 stacked tables. Map NULL/Not Available/Not Mapped/Unknown → 'Unknown'."""
    NULL_VALS = {"null", "not available", "not mapped", "unknown", "unknown/invalid", ""}
    tables: dict[str, dict[int, str]] = {}
    current_table: str | None = None
    current_map: dict[int, str] = {}
    with open(path, encoding="utf-8") as f:
        lines = f.readlines()

    # Build rows, tolerating header splits and blank separators
    rows = []
    for line in lines:
        line = line.strip()
        if not line:
            if current_table is not None and current_map:
                tables[current_table] = current_map
                current_table = None
                current_map = {}
            continue
        parts = [p.strip().strip('"') for p in line.split(",", 1)]
        if len(parts) < 2:
            continue
        id_part, desc_part = parts
        # Header row detection
        if not id_part.isdigit():
            if current_table is not None and current_map:
                tables[current_table] = current_map
            current_table = id_part  # e.g. admission_type_id
            current_map = {}
            continue
        try:
            id_val = int(id_part)
        except ValueError:
            continue
        desc_clean = desc_part.lower().strip()
        if any(nv in desc_clean for nv in NULL_VALS):
            desc_part = "Unknown"
        current_map[id_val] = desc_part

    if current_table and current_map:
        tables[current_table] = current_map
    return tables

IDS = parse_ids_mapping(IDS_PATH)
ADM_TYPE_MAP  = IDS.get("admission_type_id", {})
DISC_DISP_MAP = IDS.get("discharge_disposition_id", {})
ADM_SRC_MAP   = IDS.get("admission_source_id", {})

# ── 2. Load & clean diabetic_data.csv ────────────────────────────────────────
print("Loading data …")
df = pd.read_csv(CSV_PATH, na_values=["?"], low_memory=False)

# Remove discharge IDs that indicate death/hospice
REMOVE_DISC = {11, 13, 14, 19, 20, 21}
df = df[~df["discharge_disposition_id"].isin(REMOVE_DISC)]

# Remove invalid gender
df = df[df["gender"].isin(["Male", "Female"])]

# Drop weight, payer_code, all ID columns (after dedup)
df = df.drop(columns=["weight", "payer_code"], errors="ignore")

# Keep one encounter per patient (first by encounter_id)
df = df.sort_values("encounter_id")
df = df.drop_duplicates(subset="patient_nbr", keep="first")

# Save race for fairness before dropping IDs
race_col = df["race"].fillna("Unknown")

# Target
df["target"] = (df["readmitted"] == "<30").astype(int)

# Drop ID cols + readmitted
id_cols = ["encounter_id", "patient_nbr", "readmitted"]
df = df.drop(columns=id_cols, errors="ignore")
df["race"] = race_col.values

print(f"  Rows after dedup: {len(df):,}  |  Positive rate: {df['target'].mean():.3f}")

# ── 3. Feature Engineering ────────────────────────────────────────────────────
# Age midpoint
AGE_MID = {
    "[0-10)": 5, "[10-20)": 15, "[20-30)": 25, "[30-40)": 35,
    "[40-50)": 45, "[50-60)": 55, "[60-70)": 65, "[70-80)": 75,
    "[80-90)": 85, "[90-100)": 95
}
df["age_mid"] = df["age"].map(AGE_MID)
df["age_group"] = df["age"]  # keep for fairness

# Numeric features
df["total_prior_visits"] = (
    df["number_outpatient"].fillna(0) +
    df["number_emergency"].fillna(0) +
    df["number_inpatient"].fillna(0)
)
df["meds_per_day"] = df["num_medications"].fillna(0) / df["time_in_hospital"].replace(0, 1)

# A1C
df["a1c_tested"]  = (df["A1Cresult"] != "None").astype(int)
df["a1c_result_gt7"]  = df["A1Cresult"].isin([">7", ">8"]).astype(int)
df["a1c_result_gt8"]  = (df["A1Cresult"] == ">8").astype(int)
df["med_changed"]     = (df["change"] == "Ch").astype(int)
df["on_diabetes_med"] = (df["diabetesMed"] == "Yes").astype(int)

# Insulin status
def insulin_status(val):
    if pd.isna(val) or val == "No":  return 0
    if val == "Steady":              return 1
    if val in ("Up", "Down"):        return 2
    return 0
df["insulin_status"] = df["insulin"].apply(insulin_status)

# Department (top 8 specialties + Unknown + Other)
TOP_SPECS = df["medical_specialty"].value_counts().head(8).index.tolist()
def map_specialty(s):
    if pd.isna(s): return "Unknown"
    if s in TOP_SPECS: return s
    return "Other"
df["department"] = df["medical_specialty"].apply(map_specialty)

# Discharge group
def discharge_group(did):
    did = int(did) if not pd.isna(did) else 0
    desc = DISC_DISP_MAP.get(did, "")
    d = desc.lower()
    if "home with home health" in d or "home iv" in d: return "Home+health service"
    if did == 1 or d == "discharged to home":           return "Home"
    if did == 7 or "left ama" in d:                     return "Left AMA"
    if "hospital" in d or "inpatient" in d:             return "Hospital transfer"
    if any(x in d for x in ["snf","icf","nursing","rehab","long term","psychiatric","swing bed"]): return "Facility"
    return "Other"
df["discharge_group"] = df["discharge_disposition_id"].apply(discharge_group)

# Admission type / source
def map_adm_type(v):
    return ADM_TYPE_MAP.get(int(v) if not pd.isna(v) else 0, "Unknown")
def map_adm_src(v):
    return ADM_SRC_MAP.get(int(v) if not pd.isna(v) else 0, "Unknown")
df["admission_type_name"]   = df["admission_type_id"].apply(map_adm_type)
df["admission_source_name"] = df["admission_source_id"].apply(map_adm_src)

# Primary diagnosis group from ICD-9
def diag_group(d):
    if pd.isna(d): return "Other"
    d = str(d).strip().upper()
    if d.startswith("V") or d.startswith("E"): return "Other"
    try:
        code = float(re.sub(r"[^0-9.]", "", d))
    except:
        return "Other"
    if 390 <= code <= 459 or math.floor(code) == 785: return "Circulatory"
    if 460 <= code <= 519 or math.floor(code) == 786: return "Respiratory"
    if 250 <= code <= 250.99:                          return "Diabetes"
    if 800 <= code <= 999:                             return "Injury"
    if 710 <= code <= 739:                             return "Musculoskeletal"
    if 580 <= code <= 629:                             return "Genitourinary"
    if 140 <= code <= 239:                             return "Neoplasm"
    return "Other"
df["primary_diag_group"] = df["diag_1"].apply(diag_group)

# ── 4. Build feature matrix ───────────────────────────────────────────────────
NUM_COLS = [
    "age_mid", "time_in_hospital", "num_lab_procedures", "num_procedures",
    "num_medications", "number_outpatient", "number_emergency", "number_inpatient",
    "number_diagnoses", "total_prior_visits", "meds_per_day"
]
BIN_COLS = [
    "a1c_tested", "a1c_result_gt7", "a1c_result_gt8",
    "med_changed", "on_diabetes_med", "insulin_status"
]
CAT_COLS = [
    "gender", "department", "discharge_group",
    "admission_type_name", "admission_source_name", "primary_diag_group"
]

# Drop rows with NaN in key numeric cols
df_model = df.dropna(subset=NUM_COLS + ["target"])
print(f"  Rows after dropping NaN: {len(df_model):,}")

# One-hot encode categoricals
df_encoded = pd.get_dummies(df_model[CAT_COLS], drop_first=False)
feature_names_cat = df_encoded.columns.tolist()

X = pd.concat([
    df_model[NUM_COLS].reset_index(drop=True),
    df_model[BIN_COLS].reset_index(drop=True),
    df_encoded.reset_index(drop=True)
], axis=1)
y = df_model["target"].reset_index(drop=True)

# Keep metadata for DB
meta = df_model[["race", "age_group", "department", "discharge_group",
                 "number_inpatient", "num_medications", "med_changed",
                 "a1c_result_gt7", "a1c_result_gt8", "number_emergency",
                 "time_in_hospital", "total_prior_visits",
                 "primary_diag_group", "diag_1"]].reset_index(drop=True)

all_feature_names = NUM_COLS + BIN_COLS + feature_names_cat

# ── 5. Train / test split ─────────────────────────────────────────────────────
X_train, X_test, y_train, y_test, meta_train, meta_test = train_test_split(
    X, y, meta, test_size=0.2, random_state=42, stratify=y
)
print(f"  Train: {len(X_train):,}  Test: {len(X_test):,}")

# ── 6. XGBoost training ───────────────────────────────────────────────────────
print("Training XGBoost …")
scale_pos = (y_train == 0).sum() / (y_train == 1).sum()
model = xgb.XGBClassifier(
    n_estimators=400,
    max_depth=5,
    learning_rate=0.05,
    subsample=0.8,
    colsample_bytree=0.8,
    scale_pos_weight=scale_pos,
    use_label_encoder=False,
    eval_metric="auc",
    random_state=42,
    n_jobs=-1
)
model.fit(X_train, y_train,
          eval_set=[(X_test, y_test)],
          verbose=False)

proba_test = model.predict_proba(X_test)[:, 1]

# ── 7. Risk bands (percentile-based) ─────────────────────────────────────────
HIGH_THRESH   = np.percentile(proba_test, 85)
MEDIUM_THRESH = np.percentile(proba_test, 60)

def assign_band(p):
    if p >= HIGH_THRESH:   return "High"
    if p >= MEDIUM_THRESH: return "Medium"
    return "Low"

bands = [assign_band(p) for p in proba_test]

# ── 8. Metrics ────────────────────────────────────────────────────────────────
auc = roc_auc_score(y_test, proba_test)
high_mask = np.array([b == "High" for b in bands])
print(f"\n=== Model Metrics ===")
print(f"Overall AUC:          {auc:.4f}")
if high_mask.sum() > 0:
    hr_recall  = float(recall_score(y_test, high_mask.astype(int)))
    hr_prec    = float(precision_score(y_test, high_mask.astype(int)))
    base_rate  = float(y_test.mean())
    hr_lift    = float(y_test[high_mask].mean() / base_rate) if base_rate > 0 else 0.0
    print(f"High-band Recall:     {hr_recall:.4f}")
    print(f"High-band Precision:  {hr_prec:.4f}")
    print(f"High-band Lift:       {hr_lift:.2f}x")
else:
    hr_recall, hr_prec, hr_lift = 0.0, 0.0, 0.0

# AUC by race
auc_by_race = {}
print("\nAUC by Race:")
meta_test_r = meta_test.reset_index(drop=True)
for race, grp in meta_test_r.groupby("race"):
    idx = grp.index
    if len(idx) > 20 and y_test.iloc[idx].nunique() == 2:
        sub_auc = roc_auc_score(y_test.iloc[idx], proba_test[idx])
        auc_by_race[race] = {"auc": round(float(sub_auc), 4), "n": int(len(idx))}
        print(f"  {race:20s}: AUC={sub_auc:.4f}  n={len(idx)}")

# AUC by age group
auc_by_age = {}
print("\nAUC by Age Group:")
for age_grp, grp in meta_test_r.groupby("age_group"):
    idx = grp.index
    if len(idx) > 20 and y_test.iloc[idx].nunique() == 2:
        sub_auc = roc_auc_score(y_test.iloc[idx], proba_test[idx])
        auc_by_age[age_grp] = {"auc": round(float(sub_auc), 4), "n": int(len(idx))}
        print(f"  {age_grp:12s}: AUC={sub_auc:.4f}  n={len(idx)}")

# ── 9. SHAP explanations ──────────────────────────────────────────────────────
print("\nComputing SHAP values …")
explainer = shap.TreeExplainer(model)
shap_values = explainer.shap_values(X_test)

# Plain-language feature labels
PLAIN_LABELS = {
    "age_mid": "Age",
    "time_in_hospital": "Length of stay (days)",
    "num_lab_procedures": "Lab procedures",
    "num_procedures": "Procedures done",
    "num_medications": "Number of medications",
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
    "insulin_status": "Insulin status",
}

def get_drivers(shap_row: np.ndarray, feature_vals: pd.Series, top_n=3) -> list[dict]:
    """Return top N risk-increasing drivers in plain language. Skip one-hot == 0."""
    drivers = []
    for i, sv in enumerate(shap_row):
        if sv <= 0:
            continue
        fname = all_feature_names[i]
        fval  = feature_vals.iloc[i]
        # Skip one-hot cols that are 0 (not active)
        if fname not in (NUM_COLS + BIN_COLS) and fval == 0:
            continue
        label = PLAIN_LABELS.get(fname, fname.replace("_", " ").title())
        # Format value
        if fname in NUM_COLS:
            if fname == "meds_per_day":
                val_str = f"{fval:.1f}"
            else:
                val_str = str(int(round(fval))) if not np.isnan(fval) else "N/A"
        elif fname in BIN_COLS:
            val_str = "Yes" if fval else "No"
        else:
            # one-hot: show just the label (strip prefix)
            val_str = "Yes"
            # derive plain label from column name
            parts = fname.split("_")
            label = " ".join(parts[1:]).title() if len(parts) > 1 else fname
        drivers.append({"feature": fname, "label": label, "value": val_str, "shap": float(sv)})
    drivers.sort(key=lambda x: -x["shap"])
    return drivers[:top_n]

# ── 10. Intervention Rules ────────────────────────────────────────────────────
def generate_interventions(row: pd.Series, band: str) -> list[dict]:
    if band == "Low":
        return []
    today = datetime.date.today()
    rules = []

    def add(rule_name, action, owner, priority, days_due):
        due = (today + datetime.timedelta(days=days_due)).isoformat()
        rules.append({
            "rule_name": rule_name,
            "action": action,
            "owner": "Care Coordinator",
            "priority": priority,
            "due_date": due,
            "status": "Recommended",
        })
        # Override owner if specified
        rules[-1]["owner"] = owner

    n_inp  = int(row.get("number_inpatient", 0) or 0)
    n_tot  = int(row.get("total_prior_visits", 0) or 0)
    n_meds = int(row.get("num_medications", 0) or 0)
    changed= int(row.get("med_changed", 0) or 0)
    a1c7   = int(row.get("a1c_result_gt7", 0) or 0)
    a1c8   = int(row.get("a1c_result_gt8", 0) or 0)
    n_er   = int(row.get("number_emergency", 0) or 0)
    disc_g = str(row.get("discharge_group", ""))
    los    = int(row.get("time_in_hospital", 0) or 0)

    if n_inp >= 1 or n_tot >= 3:
        add("prior_visits", "Follow-up call within 48 hours",
            "Care Coordinator", "High", 2)
    if n_meds >= 15 or changed:
        add("polypharmacy", "Pharmacist medication review",
            "Clinical Pharmacist", "High", 3)
    if a1c7:
        add("a1c_high", "Diabetes educator referral",
            "Diabetes Educator", "Medium", 5)
    if n_er >= 2:
        add("er_overuse", "PCP appointment within 7 days",
            "Care Coordinator", "Medium", 7)
    if disc_g == "Home" and los >= 7:
        add("long_stay_home", "Home visit",
            "Home Health Nurse", "Medium", 5)
    if disc_g == "Facility":
        add("facility_discharge", "Handoff call to receiving facility",
            "Care Coordinator", "High", 1)

    # Ensure High and Medium always get ≥1 intervention
    if not rules:
        add("default_followup", "Follow-up call within 48 hours",
            "Care Coordinator", "Medium", 2)

    return rules

# ── 11. RAG – build TF-IDF index from KB ─────────────────────────────────────
print("\nBuilding RAG index …")

CHUNK_WORDS = 120

def chunk_text(text: str, source: str) -> list[dict]:
    """Split text into ~120-word chunks, preserving paragraph and section structure."""
    text = text.replace('\r\n', '\n').replace('\r', '\n')
    lines = text.split('\n')
    chunks = []
    curr_section = "Overview"
    buf = []
    for line in lines:
        line_s = line.strip()
        if not line_s:
            continue
        if line_s.startswith("#"):
            if buf:
                txt = " ".join(buf)
                if len(txt.split()) >= 10:
                    chunks.append({"source": source, "section": curr_section, "text": txt})
                buf = []
            curr_section = line_s.lstrip("#").strip()
        else:
            buf.append(line_s)
            if len(" ".join(buf).split()) >= 120:
                chunks.append({"source": source, "section": curr_section, "text": " ".join(buf)})
                buf = []
    if buf:
        txt = " ".join(buf)
        if len(txt.split()) >= 10:
            chunks.append({"source": source, "section": curr_section, "text": txt})
    return chunks

all_chunks: list[dict] = []
for md_file in sorted(KB_DIR.glob("*.md")):
    content = md_file.read_text(encoding="utf-8")
    all_chunks.extend(chunk_text(content, md_file.name))

print(f"  Total KB chunks: {len(all_chunks)}")

corpus = [c["text"] for c in all_chunks]
vectorizer = TfidfVectorizer(ngram_range=(1, 2), max_features=8000, stop_words="english")
tfidf_matrix = vectorizer.fit_transform(corpus)

rag_index = {
    "chunks": all_chunks,
    "vectorizer": vectorizer,
    "matrix": tfidf_matrix,
}
with open(RAG_PATH, "wb") as f:
    pickle.dump(rag_index, f)
print(f"  RAG index saved → {RAG_PATH}")

def rag_retrieve(query: str, rule_names: list[str], top_k=3, threshold=0.05) -> list[dict]:
    """Retrieve top_k chunks for a query. Return empty list if best score < threshold."""
    q_vec = vectorizer.transform([query])
    sims  = cosine_similarity(q_vec, tfidf_matrix).flatten()
    top_idx = sims.argsort()[::-1][:top_k]
    results = []
    for idx in top_idx:
        if sims[idx] < threshold:
            break
        c = all_chunks[idx]
        results.append({
            "chunk_id": int(idx),
            "source": c["source"],
            "section": c["section"],
            "text": c["text"],
            "score": float(sims[idx]),
        })
    return results if results else []

# ── 12. Build SQLite DB ───────────────────────────────────────────────────────
print("\nBuilding SQLite database …")
if DB_PATH.exists():
    DB_PATH.unlink()

conn = sqlite3.connect(DB_PATH)
cur  = conn.cursor()

cur.executescript("""
CREATE TABLE patients (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    encounter_idx   INTEGER UNIQUE,
    risk_score      REAL,
    band            TEXT,
    drivers         TEXT,   -- JSON list
    review_status   TEXT DEFAULT 'Pending Review',
    department      TEXT,
    actual_label    INTEGER,
    race            TEXT,
    age_group       TEXT,
    age_mid         REAL,
    discharge_group TEXT,
    primary_diag    TEXT,
    diag_code       TEXT,
    number_inpatient INTEGER,
    num_medications  INTEGER,
    med_changed      INTEGER,
    a1c_tested       INTEGER,
    a1c_result_gt7   INTEGER,
    a1c_result_gt8   INTEGER,
    number_emergency INTEGER,
    number_outpatient INTEGER,
    num_lab_procedures INTEGER,
    num_procedures   INTEGER,
    time_in_hospital INTEGER,
    total_prior_visits INTEGER,
    meds_per_day     REAL,
    insulin_status   INTEGER,
    on_diabetes_med  INTEGER,
    created_at      TEXT
);

CREATE TABLE interventions (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id      INTEGER,
    rule_name       TEXT,
    action          TEXT,
    owner           TEXT,
    priority        TEXT,
    due_date        TEXT,
    status          TEXT DEFAULT 'Recommended',
    notes           TEXT,
    updated_at      TEXT,
    evidence_source TEXT,  -- JSON list of chunk refs
    readmitted_outcome TEXT,
    FOREIGN KEY (patient_id) REFERENCES patients(id)
);

CREATE TABLE IF NOT EXISTS intervention_history (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    intervention_id     INTEGER,
    status              TEXT,
    notes               TEXT,
    readmitted_outcome  TEXT,
    updated_at          TEXT,
    FOREIGN KEY (intervention_id) REFERENCES interventions(id)
);

CREATE TABLE reviews (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    patient_id  INTEGER,
    reviewer    TEXT,
    decision    TEXT,
    reason      TEXT,
    timestamp   TEXT,
    FOREIGN KEY (patient_id) REFERENCES patients(id)
);

CREATE TABLE rag_chunks (
    id      INTEGER PRIMARY KEY,
    source  TEXT,
    section TEXT,
    text    TEXT
);
""")

# Insert RAG chunks
for i, c in enumerate(all_chunks):
    cur.execute("INSERT INTO rag_chunks VALUES (?,?,?,?)",
                (i, c["source"], c["section"], c["text"]))

# Insert test-set patients
X_test_reset  = X_test.reset_index(drop=True)
y_test_reset  = y_test.reset_index(drop=True)
meta_test_reset = meta_test.reset_index(drop=True)
base_now = datetime.datetime.now()

for i in range(len(X_test_reset)):
    p     = float(proba_test[i])
    band  = bands[i]
    label = int(y_test_reset.iloc[i])
    row_meta = meta_test_reset.iloc[i]
    row_feat = X_test_reset.iloc[i]

    shap_row = shap_values[i]
    drivers  = get_drivers(shap_row, row_feat)

    rev_status = "Pending Review" if band == "High" else "Not Required"
    # Stagger arrival/discharge timestamps over 0.2 to 48 hours to represent patients discharged today
    hours_ago = round(0.2 + ((i * 17) % 48) + ((i * 5) % 10) * 0.1, 1)
    p_created_at = (base_now - datetime.timedelta(hours=hours_ago)).isoformat()

    cur.execute("""INSERT INTO patients
        (encounter_idx, risk_score, band, drivers, review_status, department,
         actual_label, race, age_group, age_mid, discharge_group, primary_diag, diag_code,
         number_inpatient, num_medications, med_changed, a1c_tested, a1c_result_gt7, a1c_result_gt8,
         number_emergency, number_outpatient, num_lab_procedures, num_procedures,
         time_in_hospital, total_prior_visits, meds_per_day, insulin_status, on_diabetes_med, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (i, p, band, json.dumps(drivers), rev_status,
         str(row_meta.get("department","")),
         label,
         str(row_meta.get("race","")),
         str(row_meta.get("age_group","")),
         float(row_feat.get("age_mid", 0) or 0),
         str(row_meta.get("discharge_group","")),
         str(row_meta.get("primary_diag_group","")),
         str(row_meta.get("diag_1","")),
         int(row_meta.get("number_inpatient", 0) or 0),
         int(row_meta.get("num_medications", 0) or 0),
         int(row_meta.get("med_changed", 0) or 0),
         int(row_feat.get("a1c_tested", 0) or 0),
         int(row_meta.get("a1c_result_gt7", 0) or 0),
         int(row_meta.get("a1c_result_gt8", 0) or 0),
         int(row_meta.get("number_emergency", 0) or 0),
         int(row_feat.get("number_outpatient", 0) or 0),
         int(row_feat.get("num_lab_procedures", 0) or 0),
         int(row_feat.get("num_procedures", 0) or 0),
         int(row_meta.get("time_in_hospital", 0) or 0),
         int(row_meta.get("total_prior_visits", 0) or 0),
         float(row_feat.get("meds_per_day", 0) or 0),
         int(row_feat.get("insulin_status", 0) or 0),
         int(row_feat.get("on_diabetes_med", 0) or 0),
         p_created_at
         ))
    patient_id = cur.lastrowid

    # Generate interventions
    interventions = generate_interventions(row_meta, band)
    driver_text = " ".join(d["label"] for d in drivers)
    diag_grp    = str(row_meta.get("primary_diag_group",""))

    for inv in interventions:
        query = f"{inv['action']} {inv['rule_name'].replace('_', ' ')} {driver_text} {diag_grp}"
        evidence = rag_retrieve(query, [inv["rule_name"]])
        evidence_json = json.dumps(evidence)
        cur.execute("""INSERT INTO interventions
            (patient_id, rule_name, action, owner, priority, due_date,
             status, notes, updated_at, evidence_source)
            VALUES (?,?,?,?,?,?,?,?,?,?)""",
            (patient_id, inv["rule_name"], inv["action"], inv["owner"],
             inv["priority"], inv["due_date"], "Recommended", "", p_created_at,
             evidence_json))

conn.commit()
conn.close()
print(f"  DB saved → {DB_PATH}")

# Save model and feature names
with open(MODEL_PATH, "wb") as f:
    pickle.dump({"model": model, "feature_names": all_feature_names,
                 "high_thresh": HIGH_THRESH, "medium_thresh": MEDIUM_THRESH}, f)

# Save band thresholds and comprehensive metrics for the dashboard
metrics = {
    "auc": float(auc),
    "high_band_recall": float(hr_recall),
    "high_band_precision": float(hr_prec),
    "high_band_lift": float(hr_lift),
    "test_cohort_size": int(len(X_test)),
    "prevalence": float(y_test.mean()),
    "high_thresh": float(HIGH_THRESH),
    "medium_thresh": float(MEDIUM_THRESH),
    "n_train": int(len(X_train)),
    "n_test": int(len(X_test)),
    "positive_rate": float(y_test.mean()),
    "auc_by_race": auc_by_race,
    "auc_by_age": auc_by_age,
}
with open("metrics.json", "w") as f:
    json.dump(metrics, f, indent=2)

print("\n✓ train.py complete.")
print(f"  readmit.db        → {DB_PATH}")
print(f"  rag_index.pkl     → {RAG_PATH}")
print(f"  xgb_model.pkl     → {MODEL_PATH}")
print(f"  metrics.json      → metrics.json")
