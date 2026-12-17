"""Extra robustness analyses for the SHIFT report (E1-E4). Writes aggregates only.

E1  offset field and persistence distribution at the default setting (1,024 grids)
E2  grid position against two other sources of label change at the A1 grid:
    bootstrap resampling of the reports, and the January-June vs July-December maps
E3  why sites flip: each site's cell count relative to the hotspot cutoff
E4  beyond translation: rotated square grids and an equal-area hexagonal grid

Default setting throughout: 1.5 km cells, every report counts, top 20%, cutoff
recomputed per grid, the 420 common sites (read from app/data/science.json).

Usage (from pipeline/):
    python robustness_extras.py shift_brooklyn_noise_2025.csv --out ../tests/validation/extras.json
"""

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from shift_pipeline.config import MIN_ELIGIBLE  # noqa: E402
from shift_pipeline.grid import base_origin, lookup, offsets  # noqa: E402
from shift_pipeline.source import load_reports, project  # noqa: E402

SIZE = 1500.0
QUANTILE = 0.8  # top 20% of eligible cells
SEED = 20261209
N_BOOT = 200
N_SPLITS = 50
ANGLES = (0.0, 7.5, 15.0, 22.5, 30.0, 37.5, 45.0)
STEPS = 8  # 8 x 8 translations per geometry, like the 64-grid convergence stage
DEFAULT_KEY = "1500-0-1-relative"


def classify(point_keys, weights, site_keys):
    """Hotspot flags at the sites for one partition given as integer cell keys."""
    keys, inverse = np.unique(point_keys, return_inverse=True)
    counts = np.bincount(inverse, weights=weights)
    cutoff = np.quantile(counts[counts >= MIN_ELIGIBLE], QUANTILE)
    pos = np.clip(np.searchsorted(keys, site_keys), 0, len(keys) - 1)
    site_counts = np.where(keys[pos] == site_keys, counts[pos], 0.0)
    return site_counts >= cutoff, site_counts, float(cutoff)


def square_keys(points, origin, size, angle_deg=0.0, pivot=None):
    """Cell keys of a square grid rotated by angle_deg about pivot, with the given origin."""
    if angle_deg:
        t = np.radians(angle_deg)
        rot = np.array([[np.cos(t), np.sin(t)], [-np.sin(t), np.cos(t)]])  # rotate by -t
        points = (points - pivot) @ rot.T + pivot
    index = np.floor((points - origin) / size).astype(np.int64)
    return (index[:, 0] + 10_000) * 100_000 + (index[:, 1] + 10_000)


def hex_keys(points, origin, side):
    """Cell keys of a pointy-top hexagonal grid with the given side length."""
    p = (points - origin) / side
    q = np.sqrt(3) / 3 * p[:, 0] - p[:, 1] / 3
    r = 2 / 3 * p[:, 1]
    x, z = q, r
    y = -x - z
    rx, ry, rz = np.round(x), np.round(y), np.round(z)
    dx, dy, dz = np.abs(rx - x), np.abs(ry - y), np.abs(rz - z)
    fix_x = (dx > dy) & (dx > dz)
    fix_z = ~fix_x & (dy <= dz)
    rx = np.where(fix_x, -ry - rz, rx)
    rz = np.where(fix_z, -rx - ry, rz)
    return (rx.astype(np.int64) + 10_000) * 100_000 + (rz.astype(np.int64) + 10_000)


def ever_reversal(flags):
    return float(100 * (flags.any(0) & ~flags.all(0)).mean())


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("csv")
    parser.add_argument("--science", default=str(HERE.parent / "app" / "data" / "science.json"))
    parser.add_argument("--out", default="extras.json")
    args = parser.parse_args()

    reports = load_reports(Path(args.csv))
    xy = project(reports)
    coords, inverse, mult = np.unique(xy, axis=0, return_inverse=True, return_counts=True)
    inverse = inverse.ravel()
    weights = mult.astype(float)
    origin0 = base_origin(xy, SIZE)
    science = json.loads(Path(args.science).read_text())[DEFAULT_KEY]
    sites = np.array([[x, y] for x, y, _ in science["atlas"]], float)
    rng = np.random.default_rng(SEED)
    out = {"setting": DEFAULT_KEY, "reports": int(len(xy)), "sites": int(len(sites))}

    # ---- full 1,024-grid sweep at the default setting (reproduces science.json)
    ordered = offsets()
    flags, ratios = [], []
    for shift in ordered:
        origin = origin0 + np.array(shift) * SIZE
        hot, site_counts, cutoff = classify(
            square_keys(coords, origin, SIZE), weights, square_keys(sites, origin, SIZE)
        )
        flags.append(hot)
        ratios.append(site_counts / cutoff)
    flags, ratios = np.array(flags), np.array(ratios)
    field = (flags != flags[0]).mean(1) * 100
    out["check"] = {
        "field_max_abs_diff_vs_science": float(np.abs(np.round(field, 3) - science["field"]).max()),
        "ever_reversal": ever_reversal(flags),
        "ever_reversal_science": science["unstable"],
    }

    # ---- E1: offset field on the 32 x 32 offset square, and persistence
    n = 32
    order = lookup(ordered)
    out["E1"] = {
        "field_grid": [
            [round(float(field[order[j * n + i]]), 3) for i in range(n)] for j in range(n)
        ],
        "field_mean": float(field[1:].mean()),
        "field_max": float(field.max()),
        "persistence": [round(float(v), 4) for v in flags.mean(0)],
    }

    # ---- E2a: bootstrap the reports at the A1 grid
    a1_point, a1_site = square_keys(coords, origin0, SIZE), square_keys(sites, origin0, SIZE)
    base = flags[0]
    boot = []
    for _ in range(N_BOOT):
        w = rng.multinomial(len(xy), weights / weights.sum()).astype(float)
        boot.append(classify(a1_point, w, a1_site)[0])
    boot = np.array(boot)
    d_boot = (boot != base).mean(1) * 100
    # matched comparator: A1 plus 200 random other grid positions
    pick = np.concatenate([[0], rng.choice(np.arange(1, len(ordered)), N_BOOT, replace=False)])
    d_grid = (flags[pick[1:]] != base).mean(1) * 100
    out["E2_bootstrap"] = {
        "n": N_BOOT,
        "D_mean": float(d_boot.mean()),
        "D_p2_5": float(np.percentile(d_boot, 2.5)),
        "D_p97_5": float(np.percentile(d_boot, 97.5)),
        "D_max": float(d_boot.max()),
        "ever_reversal": ever_reversal(np.vstack([base, boot])),
        "grid_D_mean": float(d_grid.mean()),
        "grid_D_p2_5": float(np.percentile(d_grid, 2.5)),
        "grid_D_p97_5": float(np.percentile(d_grid, 97.5)),
        "grid_ever_reversal": ever_reversal(flags[pick]),
        "boot_D": [round(float(v), 3) for v in d_boot],
        "grid_D": [round(float(v), 3) for v in d_grid],
    }

    # ---- E2b: first half of the year vs second half, and random halves of equal size
    dates = pd.to_datetime(reports["created_date"]).to_numpy()
    first = dates < np.datetime64("2025-07-01")
    w1 = np.bincount(inverse[first], minlength=len(coords)).astype(float)
    w2 = np.bincount(inverse[~first], minlength=len(coords)).astype(float)
    time_d = []
    for k in range(len(ordered)):
        origin = origin0 + np.array(ordered[k]) * SIZE
        pk, sk = square_keys(coords, origin, SIZE), square_keys(sites, origin, SIZE)
        time_d.append((classify(pk, w1, sk)[0] != classify(pk, w2, sk)[0]).mean() * 100)
    split_d = []
    for _ in range(N_SPLITS):
        mask = np.zeros(len(xy), bool)
        mask[rng.choice(len(xy), int(first.sum()), replace=False)] = True
        r1 = np.bincount(inverse[mask], minlength=len(coords)).astype(float)
        r2 = np.bincount(inverse[~mask], minlength=len(coords)).astype(float)
        split_d.append(
            (classify(a1_point, r1, a1_site)[0] != classify(a1_point, r2, a1_site)[0]).mean() * 100
        )
    out["E2_time"] = {
        "reports_first_half": int(first.sum()),
        "reports_second_half": int((~first).sum()),
        "D_A1": float(time_d[0]),
        "D_mean_over_grids": float(np.mean(time_d)),
        "random_split_D_mean": float(np.mean(split_d)),
        "random_split_D_p97_5": float(np.percentile(split_d, 97.5)),
        "random_split_D_max": float(np.max(split_d)),
        "random_split_D": [round(float(v), 3) for v in split_d],
        "D_over_grids": [round(float(v), 3) for v in time_d],
    }

    # ---- E3: count relative to the cutoff
    p = flags.mean(0)
    med = np.median(ratios, 0)
    log_med = np.log2(np.maximum(med, 1e-9))
    contested = (p > 0.1) & (p < 0.9)
    bands = {}
    for lo, hi in ((0, 0.25), (0.25, 0.5), (0.5, 1.0), (1.0, 99)):
        m = (np.abs(log_med) >= lo) & (np.abs(log_med) < hi)
        bands[f"{lo}-{hi}"] = {"sites": int(m.sum()), "contested": int((m & contested).sum())}
    spread = np.log2(np.percentile(ratios, 90, 0) / np.maximum(np.percentile(ratios, 10, 0), 1e-9))
    out["E3"] = {
        "median_ratio": [round(float(v), 4) for v in med],
        "persistence": [round(float(v), 4) for v in p],
        "abs_log2_bands": bands,
        "median_p10_p90_spread_log2": float(np.median(spread)),
    }

    # ---- E4: rotated squares and hexagons, 8 x 8 translations each
    geoms = {}
    for angle in ANGLES:
        f = []
        for u in range(STEPS):
            for v in range(STEPS):
                origin = origin0 + np.array([u, v]) / STEPS * SIZE
                f.append(
                    classify(
                        square_keys(coords, origin, SIZE, angle, origin0),
                        weights,
                        square_keys(sites, origin, SIZE, angle, origin0),
                    )[0]
                )
        geoms[f"square {angle:g}"] = np.array(f)
    side = np.sqrt(2 * SIZE**2 / (3 * np.sqrt(3)))
    a1v, a2v = np.array([np.sqrt(3) * side, 0]), np.array([np.sqrt(3) / 2 * side, 1.5 * side])
    f = []
    for u in range(STEPS):
        for v in range(STEPS):
            origin = origin0 + u / STEPS * a1v + v / STEPS * a2v
            f.append(
                classify(hex_keys(coords, origin, side), weights, hex_keys(sites, origin, side))[0]
            )
    geoms["hexagon"] = np.array(f)
    out["E4"] = {
        name: {
            "ever_reversal": ever_reversal(g),
            "D_mean": float(((g != g[0]).mean(1) * 100)[1:].mean()),
            "always_hot": int((g.mean(0) >= 0.9).sum()),
            "D_base_vs_square_A1": float((g[0] != base).mean() * 100),
        }
        for name, g in geoms.items()
    }
    allg = np.vstack(list(geoms.values()))
    out["E4_all"] = {
        "grids": int(len(allg)),
        "ever_reversal": ever_reversal(allg),
        "always_hot": int((allg.mean(0) >= 0.9).sum()),
        "never_hot": int((allg.mean(0) <= 0.1).sum()),
    }
    out["E4_hex_side_m"] = float(side)

    Path(args.out).write_text(json.dumps(out, indent=1))
    summary = {k: v for k, v in out.items() if k not in ("E1", "E3")}
    for k in ("E2_bootstrap", "E2_time"):
        summary[k] = {
            kk: vv for kk, vv in out[k].items() if not kk.endswith("_D") and kk != "D_over_grids"
        }
    print(json.dumps(summary, indent=1))


if __name__ == "__main__":
    main()
