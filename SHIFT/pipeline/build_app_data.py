"""Build the data files the SHIFT app loads.

From the raw extract (stage 1 and stage 2):
    python pipeline/build_app_data.py --raw pipeline/shift_brooklyn_noise_2025.csv

From the existing aggregates only (stage 2; no raw extract needed):
    python pipeline/build_app_data.py --from-aggregates
Add --check to compare with the files in app/data instead of writing them.
"""

import argparse
import json
import sys
import time
from pathlib import Path

from shift_pipeline.derive import build_field, build_science

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "app" / "data"


def dump(payload: dict) -> str:
    """Compact JSON, the format the app ships."""
    return json.dumps(payload, separators=(",", ":"))


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--raw", type=Path, help="CSV written by pipeline/fetch_data.py")
    source.add_argument(
        "--from-aggregates", action="store_true", help="start from app/data/experiment.json"
    )
    parser.add_argument("--out", type=Path, default=DATA, help="output folder (default: app/data)")
    parser.add_argument(
        "--check", action="store_true", help="compare with existing files; write nothing"
    )
    args = parser.parse_args()

    started = time.perf_counter()
    if args.raw:
        # Stage 1 needs pandas and pyproj; stage 2 alone needs only NumPy.
        from shift_pipeline.aggregate import build_experiment
        from shift_pipeline.source import load_reports, project

        experiment = build_experiment(project(load_reports(args.raw)))
        print(
            f"stage 1: {experiment['common']} common sites, {time.perf_counter() - started:.1f} s"
        )
    else:
        experiment = json.loads((DATA / "experiment.json").read_text())
    science = build_science(experiment)
    field = build_field(experiment, science)
    print(f"stage 2: {len(science)} configurations, {time.perf_counter() - started:.1f} s")

    outputs = {"science.json": science, "flags.json": field}
    if args.raw:
        outputs = {"experiment.json": experiment, **outputs}
    ok = True
    for name, payload in outputs.items():
        text = dump(payload)
        target = args.out / name
        if args.check:
            same = target.exists() and target.read_text() == text
            ok &= same
            print(f"{name}: {'identical' if same else 'DIFFERS'}")
        else:
            target.write_text(text)
            print(f"wrote {target.relative_to(ROOT) if target.is_relative_to(ROOT) else target}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
