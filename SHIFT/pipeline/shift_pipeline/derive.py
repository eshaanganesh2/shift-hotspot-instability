"""Stage 2: derive the app's per-configuration views from the stage-1 aggregates.

Works from app/data/experiment.json alone, so it can be re-run without the raw extract.
science.json key: "{size}-{weighting}-{quantile index}-{policy}", policy relative|fixed.
- relative: each alignment uses its own cutoff; fixed: every alignment uses A1's cutoff.
"""

import base64

import numpy as np

from .config import HOTSPOT_QUANTILES, MIN_ELIGIBLE
from .grid import nested_stage_indices
from .metrics import (
    disagreement_with_a1_pct,
    ensemble_disagreement_pct,
    ever_reversal_pct,
    persistence,
)

POLICIES = ("relative", "fixed")


def counts_at_sites(states: list[dict], sites: np.ndarray, size: int) -> np.ndarray:
    """(alignment, site) counts of the cell containing each common site."""
    rows = []
    for state in states:
        cells = {(i, j): n for i, j, n in state["cells"]}
        index = np.floor((sites - np.array(state["origin"])) / size).astype(int)
        rows.append([cells.get(tuple(ij), 0) for ij in index])
    counts = np.array(rows)
    assert counts.min() >= MIN_ELIGIBLE, "common sites must be eligible everywhere"
    return counts


def hotspot_flags(counts: np.ndarray, states: list[dict], q: int, policy: str) -> np.ndarray:
    """(alignment, site) hotspot flags under a cutoff policy."""
    if policy == "fixed":
        return counts >= states[0]["thresholds"][q]
    cutoffs = np.array([state["thresholds"][q] for state in states])
    return counts >= cutoffs[:, None]


def build_science(experiment: dict) -> dict:
    """Payload for app/data/science.json (atlas, A1 field, instability, convergence)."""
    stages = nested_stage_indices([tuple(o) for o in experiment["offsets"]])
    first = next(iter(experiment["sets"].values()))
    sites = np.array(first["atlas"][0])[:, :2]
    science = {}
    for key, partition in experiment["sets"].items():
        size = int(key.split("-")[0])
        counts = counts_at_sites(partition["states"], sites, size)
        for q in range(len(HOTSPOT_QUANTILES)):
            relative = hotspot_flags(counts, partition["states"], q, "relative")
            fixed = hotspot_flags(counts, partition["states"], q, "fixed")
            convergence = [
                [n, ever_reversal_pct(relative[idx]), ever_reversal_pct(fixed[idx])]
                for n, idx in stages.items()
            ]
            for policy, flags in zip(POLICIES, (relative, fixed), strict=True):
                p = persistence(flags)
                science[f"{key}-{q}-{policy}"] = {
                    "atlas": [
                        [int(x), int(y), float(v)] for (x, y), v in zip(sites, p, strict=True)
                    ],
                    "field": disagreement_with_a1_pct(flags).tolist(),
                    "unstable": ever_reversal_pct(flags),
                    "convergence": convergence,
                }
    return science


def build_field(experiment: dict, science: dict) -> dict:
    """Payload for app/data/flags.json: packed hotspot flags and ensemble disagreement.

    bits: base64 of NumPy packbits of the 1,024 x 420 flag matrix (row-major, MSB first).
    """
    field = {}
    for key, view in science.items():
        size, w, q, policy = key.split("-")
        states = experiment["sets"][f"{size}-{w}"]["states"]
        sites = np.array(view["atlas"])[:, :2]
        flags = hotspot_flags(counts_at_sites(states, sites, int(size)), states, int(q), policy)
        # The packed flags must agree with the published atlas and field.
        assert np.allclose(persistence(flags), np.array(view["atlas"])[:, 2])
        assert np.allclose(disagreement_with_a1_pct(flags), view["field"], atol=0.011)
        field[key] = {
            "bits": base64.b64encode(np.packbits(flags, axis=1).tobytes()).decode(),
            "ensemble": ensemble_disagreement_pct(flags).tolist(),
        }
    return field
