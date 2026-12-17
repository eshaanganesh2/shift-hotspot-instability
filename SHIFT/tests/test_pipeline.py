"""Pipeline checks. Run from the project root: python tests/test_pipeline.py

1. Stage 2 reproduces the shipped app/data/science.json and flags.json byte for byte
   from app/data/experiment.json (no raw data needed).
2. If the raw extract is present (pipeline/shift_brooklyn_noise_2025.csv), stage 1
   reproduces app/data/experiment.json byte for byte, and the validation tables
   reproduce the files in tests/validation.
"""

import json
import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))

from shift_pipeline.derive import build_field, build_science  # noqa: E402

DATA = ROOT / "app" / "data"
EXTRACT = ROOT / "pipeline" / "shift_brooklyn_noise_2025.csv"
VALIDATION = ROOT / "tests" / "validation"


def compact(payload: dict) -> str:
    return json.dumps(payload, separators=(",", ":"))


def check_stage2() -> None:
    experiment = json.loads((DATA / "experiment.json").read_text())
    science = build_science(experiment)
    assert compact(science) == (DATA / "science.json").read_text()
    assert compact(build_field(experiment, science)) == (DATA / "flags.json").read_text()
    print("stage 2: science.json and flags.json reproduced byte for byte")


def check_stage1() -> None:
    if not EXTRACT.exists():
        print("raw extract not present; skipped the stage 1 and validation checks")
        return
    # Stage 1 needs pandas and pyproj (requirements.txt).
    from shift_pipeline.aggregate import build_experiment
    from shift_pipeline.source import load_reports, project
    from shift_pipeline.validation import build_tables

    xy = project(load_reports(EXTRACT))
    assert compact(build_experiment(xy)) == (DATA / "experiment.json").read_text()
    print("stage 1: experiment.json reproduced byte for byte from the raw extract")

    thresholds, convergence, sites, _ = build_tables(xy)
    for name, table in (("threshold_results", thresholds), ("convergence", convergence)):
        assert table.to_csv(index=False) == (VALIDATION / f"{name}.csv").read_text(), name
    # A few entropies can differ in the last digit between floating-point libraries.
    shipped = pd.read_csv(VALIDATION / "site_uncertainty.csv")
    pd.testing.assert_frame_equal(
        sites.reset_index(drop=True), shipped, check_dtype=False, rtol=1e-12
    )
    print("validation tables reproduced (site entropies to 12 significant digits)")


if __name__ == "__main__":
    check_stage2()
    check_stage1()
