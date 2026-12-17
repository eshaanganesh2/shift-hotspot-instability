"""Validation tables: the independent experiment behind tests/validation/*.csv.

Recomputes counts at the reference lattice directly from the reports (without the app's
aggregates) and summarises instability for every configuration:
- threshold results: relative vs fixed cutoffs, entropy, always/never/sometimes-hot sites;
- convergence: ever-reversal for the nested stages 8, 16, 64, 256, 1,024;
- site uncertainty: hotspot frequency and entropy for each common site.
"""

import numpy as np
import pandas as pd

from .config import GRID_SIZES_M, HOTSPOT_QUANTILES, MIN_ELIGIBLE, WEIGHTINGS
from .grid import base_origin, cell_codes, nested_stage_indices, offsets, reference_lattice
from .metrics import binary_entropy, ever_reversal_pct, persistence

TOP_PERCENT = (10, 20, 30)


def lattice_counts(xy: np.ndarray):
    """Counts at every reference site and the cutoffs, per (size, weighting) and alignment."""
    coordinates, multiplicity = np.unique(xy, axis=0, return_counts=True)
    weightings = (multiplicity, np.ones(len(coordinates), int))
    lattice = reference_lattice(xy)
    ordered = offsets()
    common = np.ones(len(lattice), bool)
    by_config = {}
    for size in GRID_SIZES_M:
        origin0 = base_origin(xy, size)
        counts = [[], []]
        cutoffs = [[], []]
        for shift in ordered:
            origin = origin0 + np.array(shift) * size
            codes = cell_codes(coordinates, origin, size)
            site_codes = cell_codes(lattice, origin, size)
            assert codes.min() >= 0 and max(codes.max(), site_codes.max()) < 1024
            assert site_codes.min() >= 0
            for w, weights in enumerate(weightings):
                cell_counts = np.bincount(codes, weights=weights, minlength=1024).astype(int)
                assert cell_counts.sum() == weights.sum()
                counts[w].append(cell_counts[site_codes])
                cutoffs[w].append(
                    np.quantile(cell_counts[cell_counts >= MIN_ELIGIBLE], HOTSPOT_QUANTILES)
                )
                common &= cell_counts[site_codes] >= MIN_ELIGIBLE
        for w in range(2):
            by_config[size, w] = (np.array(counts[w]), np.array(cutoffs[w]))
    return lattice, common, by_config, ordered, len(coordinates)


def build_tables(xy: np.ndarray):
    """Return (threshold results, convergence, site uncertainty) as DataFrames, plus metadata."""
    lattice, common, by_config, ordered, n_unique = lattice_counts(xy)
    stages = nested_stage_indices(ordered)
    threshold_rows, convergence_rows, site_rows = [], [], []
    for (size, w), (counts, cutoffs) in by_config.items():
        counts = counts[:, common]
        weighting = WEIGHTINGS[w]
        for q, top in enumerate(TOP_PERCENT):
            relative = counts >= cutoffs[:, q, None]
            fixed = counts >= cutoffs[0, q]
            assert np.array_equal(relative[0], fixed[0])  # A1 is identical under both
            baseline = relative[0]
            fixed_change = fixed != baseline
            relative_change = relative != baseline
            p = persistence(relative)
            entropy = binary_entropy(p)
            mixed = (p > 0) & (p < 1)
            threshold_rows.append(
                dict(
                    grid_m=size,
                    weighting=weighting,
                    top_percent=top,
                    relative_unstable_pct=ever_reversal_pct(relative),
                    fixed_unstable_pct=ever_reversal_pct(fixed),
                    mean_relative_change_pct=100 * relative_change.mean(),
                    mean_fixed_change_pct=100 * fixed_change.mean(),
                    threshold_adds_change_pct=100 * (relative_change & ~fixed_change).mean(),
                    threshold_cancels_change_pct=100 * (fixed_change & ~relative_change).mean(),
                    mean_entropy_bits=entropy.mean(),
                    always_hot=int((p == 1).sum()),
                    never_hot=int((p == 0).sum()),
                    sometimes_hot=int(mixed.sum()),
                    baseline_threshold=float(cutoffs[0, q]),
                )
            )
            for n, idx in stages.items():
                convergence_rows.append(
                    dict(
                        grid_m=size,
                        weighting=weighting,
                        top_percent=top,
                        alignments=n,
                        relative_unstable_pct=ever_reversal_pct(relative[idx]),
                        fixed_unstable_pct=ever_reversal_pct(fixed[idx]),
                    )
                )
            for i, (x, y) in enumerate(lattice[common]):
                site_rows.append(
                    dict(
                        grid_m=size,
                        weighting=weighting,
                        top_percent=top,
                        easting=int(x),
                        northing=int(y),
                        hotspot_frequency=p[i],
                        entropy_bits=entropy[i],
                    )
                )
            # The change decomposition is exact.
            assert (
                abs(
                    (relative_change.mean() - fixed_change.mean())
                    - (
                        (relative_change & ~fixed_change).mean()
                        - (fixed_change & ~relative_change).mean()
                    )
                )
                < 1e-12
            )
    meta = dict(
        unique_coordinates=n_unique,
        common_sites=int(common.sum()),
        scenarios=len(GRID_SIZES_M) * 2 * len(TOP_PERCENT) * 2 * len(ordered),
    )
    return (
        pd.DataFrame(threshold_rows),
        pd.DataFrame(convergence_rows),
        pd.DataFrame(site_rows),
        meta,
    )
