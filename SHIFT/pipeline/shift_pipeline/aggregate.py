"""Stage 1: count reports in every grid position and record how they move between cells.

For each grid size, weighting and of the 1,024 offsets this produces
- the occupied cells and their counts, and the top-10/20/30% hotspot cutoffs;
- the exact transitions from the unshifted grid (A1): how many observations an A1 cell
  shares with each cell of the shifted grid (the ribbons and matrix in the app);
- hotspot flags at the reference lattice, used to find the 420 common sites and to
  summarise instability.
Only aggregates are written: no individual report coordinates leave this stage.
"""

import numpy as np

from .config import GRID_SIZES_M, HOTSPOT_QUANTILES, MIN_ELIGIBLE, OFFSETS_PER_AXIS
from .grid import base_origin, cell_codes, decode, lookup, offsets, reference_lattice

CELLS = 1024  # 32 x 32 code space (see config.CODE_BASE)


def _partition(codes: np.ndarray, weights: np.ndarray, base_codes: np.ndarray):
    """Counts per cell, cutoffs, and A1-to-current transition edges for one grid position."""
    counts = np.bincount(codes, weights=weights, minlength=CELLS).astype(int)
    pairs, pair_index = np.unique(base_codes * CELLS + codes, return_inverse=True)
    shared = np.bincount(pair_index, weights=weights).astype(int)
    # Conservation: every observation is in exactly one cell and one transition.
    assert counts.sum() == shared.sum() == weights.sum()
    cutoffs = np.quantile(counts[counts >= MIN_ELIGIBLE], HOTSPOT_QUANTILES)
    return counts, cutoffs, pairs, shared


def build_experiment(xy: np.ndarray) -> dict:
    """Build the payload stored as app/data/experiment.json."""
    coordinates, multiplicity = np.unique(xy, axis=0, return_counts=True)
    weightings = (multiplicity, np.ones(len(coordinates), int))
    lattice = reference_lattice(xy)
    ordered = offsets()

    sets, flags_by_set, eligible_by_set = {}, {}, []
    for size in GRID_SIZES_M:
        origin0 = base_origin(xy, size)
        base_codes = cell_codes(coordinates, origin0, size)
        states = [[], []]
        edges = [[], []]
        flags = [[], []]
        eligible = [[], []]
        for shift in ordered:
            origin = origin0 + np.array(shift) * size
            codes = cell_codes(coordinates, origin, size)
            site_codes = cell_codes(lattice, origin, size)
            assert codes.min() >= 0 and codes.max() < CELLS
            assert site_codes.min() >= 0 and site_codes.max() < CELLS
            for w, weights in enumerate(weightings):
                counts, cutoffs, pairs, shared = _partition(codes, weights, base_codes)
                states[w].append(
                    {
                        "origin": origin.tolist(),
                        "cells": [[*decode(c), int(counts[c])] for c in np.flatnonzero(counts)],
                        "thresholds": cutoffs.tolist(),
                    }
                )
                edges[w].append(
                    [
                        [*decode(p // CELLS), *decode(p % CELLS), int(n)]
                        for p, n in zip(pairs, shared, strict=True)
                    ]
                )
                eligible[w].append(counts[site_codes] >= MIN_ELIGIBLE)
                flags[w].append(counts[site_codes, None] >= cutoffs)
        for w in range(2):
            key = f"{size}-{w}"
            sets[key] = {"states": states[w], "edges": edges[w], "origin": origin0.tolist()}
            flags_by_set[key] = np.array(flags[w])  # (alignment, site, quantile)
            eligible_by_set.append(np.array(eligible[w]).all(0))

    # Common sites: eligible under every size, weighting and alignment.
    common = np.logical_and.reduce(eligible_by_set)
    assert common.any(), "no reference site is eligible under every configuration"
    sites = np.flatnonzero(common)
    for key, partition in sets.items():
        f = flags_by_set[key][:, common, :]
        partition["field"] = np.round((f != f[0]).mean(1) * 100, 3).tolist()
        partition["unstable"] = np.round((f.any(0) & ~f.all(0)).mean(0) * 100, 3).tolist()
        partition["atlas"] = [
            [
                [int(lattice[i, 0]), int(lattice[i, 1]), round(float(f[:, j, q].mean()), 4)]
                for j, i in enumerate(sites)
            ]
            for q in range(len(HOTSPOT_QUANTILES))
        ]
    return {
        "sets": sets,
        "offsets": ordered,
        "lookup": lookup(ordered),
        "n": OFFSETS_PER_AXIS,
        "common": int(common.sum()),
    }
