"""Recompute the validation tables in tests/validation from the raw extract.

python pipeline/validate.py pipeline/shift_brooklyn_noise_2025.csv
"""

import argparse
import json
import time
from pathlib import Path

from shift_pipeline.source import load_reports, project
from shift_pipeline.validation import build_tables

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("raw", type=Path, help="CSV written by pipeline/fetch_data.py")
    parser.add_argument("--out", type=Path, default=ROOT / "tests" / "validation")
    args = parser.parse_args()

    started = time.perf_counter()
    reports = load_reports(args.raw)
    thresholds, convergence, sites, meta = build_tables(project(reports))
    thresholds.to_csv(args.out / "threshold_results.csv", index=False)
    convergence.to_csv(args.out / "convergence.csv", index=False)
    sites.to_csv(args.out / "site_uncertainty.csv", index=False)
    meta = dict(
        records=len(reports),
        **meta,
        elapsed_seconds=time.perf_counter() - started,
        benchmark_scope="Python aggregation and experimental calculations plus CSV export",
    )
    (args.out / "validation.json").write_text(json.dumps(meta, indent=2))
    print(json.dumps(meta, indent=2))
    print(thresholds.query("grid_m == 1500 and top_percent == 20").to_string(index=False))


if __name__ == "__main__":
    main()
