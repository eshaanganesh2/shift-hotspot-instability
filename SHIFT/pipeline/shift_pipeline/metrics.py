"""Classification metrics over the 1,024 alignments (rows) and the common sites (columns)."""

import numpy as np


def ever_reverses(flags: np.ndarray) -> np.ndarray:
    """Per site: hotspot under some alignments but not all."""
    return flags.any(0) & ~flags.all(0)


def ever_reversal_pct(flags: np.ndarray) -> float:
    """Share of sites (percent) that change classification at least once."""
    return 100 * ever_reverses(flags).mean()


def persistence(flags: np.ndarray) -> np.ndarray:
    """Per site: fraction of alignments under which it is a hotspot."""
    return flags.mean(0)


def binary_entropy(p: np.ndarray) -> np.ndarray:
    """Shannon entropy in bits, with 0 log 0 = 0 (0 when always or never hot, 1 at p = 0.5)."""
    bits = np.zeros(len(p))
    mixed = (p > 0) & (p < 1)
    q = p[mixed]
    bits[mixed] = -q * np.log2(q) - (1 - q) * np.log2(1 - q)
    return bits


def disagreement_with_a1_pct(flags: np.ndarray) -> np.ndarray:
    """Per alignment: percent of sites whose class differs from A1 (row 0)."""
    return (flags != flags[0]).mean(1) * 100


def ensemble_disagreement_pct(flags: np.ndarray) -> np.ndarray:
    """Per alignment: mean disagreement with every other alignment, in percent."""
    k = len(flags)
    p = persistence(flags)
    return np.where(flags, 1 - p, p).mean(1) * k / (k - 1) * 100
