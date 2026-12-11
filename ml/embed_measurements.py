"""Store core/measure.py measurements in each demo case JSON, so the static (no-API) app shows the same
validated values as the live API instead of the browser's unvalidated estimate."""
import sys, json
from dataclasses import asdict
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]; sys.path.insert(0, str(ROOT))
from core.measure import FemurHipMeasurer, load_mesh

for stl in sorted((ROOT / 'data/precomputed').glob('*.stl')):
    mesh, q = load_mesh(stl); m = asdict(FemurHipMeasurer().measure(mesh, q))
    print(stl.stem, m['head_diameter_mm'], m['neck_shaft_angle_deg'], m['neck_shaft_angle_confidence'], m['nsa_shaft_length_mm'], m['canal_width_mm'])
    for j in [ROOT / 'data/precomputed' / f'{stl.stem}.json', ROOT / 'frontend/public/demo-data' / f'{stl.stem}.json']:
        if not j.exists(): continue
        d = json.loads(j.read_text()); d['measurements'] = m
        j.write_text(json.dumps(d, indent=2))
