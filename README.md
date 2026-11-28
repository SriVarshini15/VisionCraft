# Hospital Readmission Risk & Care Coordination Assistant

Decision-support tool for 30-day readmission risk in diabetic inpatients (1999–2008 UCI dataset).
**Clinician review required before any action reaches coordinators or patients.**

## Run Steps

```bash
# 1. Install Python dependencies
pip install -r requirements.txt

# 2. Install & build the React UI (PowerShell compatible)
cd frontend; npm install; npm run build; cd ..

# 3. Train the model, build DB and RAG index (takes ~3–5 min)
python train.py

# 4. Start the application (API + UI on one port)
python app.py
# → Open http://localhost:8000
```

## Demo Flow
Worklist → click a High-risk patient → view drivers + interventions + evidence → Approve → Follow-up Tracker shows the action → mark Completed → Dashboard updates.

## Disclaimer
Decision support only. Trained on diabetic inpatients, 1999–2008. Not validated for clinical use. Replace `kb/*.md` with your hospital's protocols before deployment.
