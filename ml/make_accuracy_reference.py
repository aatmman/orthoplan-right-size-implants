"""Collect measured numbers into ml/accuracy_reference.json (embedded in every exported case JSON)."""
import json, re, sys
sys.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parents[1]))
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]; ML = ROOT / 'ml'
ens = json.loads((ML / 'results_ensemble.json').read_text())
single = json.loads((ML / 'results_single_models.json').read_text())
clin = json.loads((ML / 'results_clinical_sim.json').read_text())
from ml.bench_drr import EVAL
def agg(rows):
    ev = [v for k, v in rows.items() if k.split('_')[0] in EVAL]
    return dict(dice=round(100 * sum(r['dice'] for r in ev) / len(ev), 2), hd95_mm=round(sum(r['hd95'] for r in ev) / len(ev), 2),
                asd_mm=round(sum(r['asd'] for r in ev) / len(ev), 2))
singles = {k.replace('|', ' ').replace('dice=', 'ckpt val_dice=').replace('acc=', 'ckpt val_acc='): agg(v) for k, v in single.items() if 'merge=' not in k}
merge = {'relu': agg(single['AttentionUnet|dice=0.94'])['dice'], 'prelu': agg(single['AttentionUnet|dice=0.94|merge=prelu'])['dice'],
         'identity': agg(single['AttentionUnet|dice=0.94|merge=identity'])['dice']}
e = ens['eval']['ENSEMBLE(top-calib)+LCC+fill']
nb_hp = None
log = (ML / 'data' / 'preprocess_eval.log')
ref = {
  'ensemble_members': [m.replace('__', ' ') for m in ens['selected']],
  'drr_heldout': {'protocol': 'NAAMII TotalSeg-Femur DRR protocol re-implemented (ml/drr.py); 4 calibration + 20 evaluation test subjects',
                  'n_subjects': len(EVAL), 'n_cases': 2 * len(EVAL), 'single_models': dict(sorted(singles.items(), key=lambda kv: -kv[1]['dice'])),
                  'ensemble': dict(dice=round(e['dice'] * 100, 2), hd95_mm=round(e['hd95'], 2), asd_mm=round(e['asd'], 2)),
                  'attunet_merge_variants': merge},
  'clinical_sim_heldout': {'n': clin['translator']['n'], 'raw': clin['raw']['dice'], 'bgsub40': clin['bgsub40']['dice'],
                           'notebook_highpass': 54.48, 'translator': clin['translator']['dice'],
                           'translator+ensemble': clin['translator+ensemble']['dice'], 'translator+ensemble_hd95_mm': clin['translator+ensemble']['hd95_mm'],
                           'drr+ensemble': clin['drr+ensemble']['dice'],
                           'note': 'notebook_highpass measured on a separate cached render set of the same 40 cases (ml/eval_preprocess.py)'},
  'real_film': 'no ground truth; see reconstruction_qa (self-consistency only)',
}
(ML / 'accuracy_reference.json').write_text(json.dumps(ref, indent=1)); print(json.dumps(ref, indent=1)[:1500])
