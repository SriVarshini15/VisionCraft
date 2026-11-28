from fastapi.testclient import TestClient
from app import app

with TestClient(app) as client:
    r = client.get('/api/worklist?limit=10')
    assert r.status_code == 200
    rows = r.json()
    print('Worklist row count:', len(rows))
    p0 = rows[0]
    print(f"Patient #{p0['id']}: band={p0['band']}, review_age={p0['review_age_str']}, risk={p0['risk_score']:.2%}, overdue={p0['is_overdue']}, actions={p0['action_count']}")
    print('Top drivers count:', len(p0['drivers']))
    if p0['drivers']:
        print('Top driver 0:', p0['drivers'][0])

    # Check sorting: High bands first
    bands_seen = [row['band'] for row in rows]
    print('Bands sequence:', bands_seen)
    assert all(b == 'High' for b in bands_seen[:5]), 'Top rows should be High band'

    # Check patient details
    pid = p0['id']
    p_res = client.get(f'/api/patients/{pid}')
    assert p_res.status_code == 200
    p = p_res.json()['patient']
    print('Structured indicators verified:', {
        'age_group': p.get('age_group'),
        'los': p.get('time_in_hospital'),
        'num_meds': p.get('num_medications'),
        'med_changed': p.get('med_changed'),
        'prior_inpatient': p.get('number_inpatient'),
        'a1c_tested': p.get('a1c_tested'),
        'insulin_status': p.get('insulin_status')
    })

    # Test review approval
    r_rev = client.post(f'/api/patients/{pid}/review', json={
        'reviewer': 'Dr. Robert Chen, MD',
        'decision': 'approve_all'
    })
    assert r_rev.status_code == 200
    print('Review sign-off response:', r_rev.json())

    # Test discharge summary
    r_sum = client.get(f'/api/patients/{pid}/discharge_summary')
    assert r_sum.status_code == 200
    print('Discharge summary length:', len(r_sum.json()['summary']))

print('ALL VERIFICATIONS SUCCESSFUL!')
