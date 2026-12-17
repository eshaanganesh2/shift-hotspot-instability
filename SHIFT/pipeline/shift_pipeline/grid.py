"""Grid geometry: offsets, cell codes and the reference lattice of sites."""

import numpy as np

from .config import (
    CODE_BASE,
    CODE_PAD,
    LATTICE_MARGIN_M,
    LATTICE_SPACING_M,
    OFFSETS_PER_AXIS,
    SHOWCASE_OFFSETS,
)


def offsets() -> list[tuple[float, float]]:
    """All 1,024 offsets: the eight showcase alignments first, then the rest row by row."""
    n = OFFSETS_PER_AXIS
    ordered = list(SHOWCASE_OFFSETS)
    ordered += [(i / n, j / n) for j in range(n) for i in range(n) if (i / n, j / n) not in ordered]
    return ordered


def lookup(ordered: list[tuple[float, float]]) -> list[int]:
    """Map position j * 32 + i on the offset square to its index in `ordered`."""
    n = OFFSETS_PER_AXIS
    return [ordered.index((i / n, j / n)) for j in range(n) for i in range(n)]


def base_origin(xy: np.ndarray, size: float) -> np.ndarray:
    """Origin of the unshifted grid: the data's minimum, snapped down to the cell size."""
    return np.floor(xy.min(0) / size) * size


def cell_codes(points: np.ndarray, origin: np.ndarray, size: float) -> np.ndarray:
    """Integer code of the cell containing each point (see config.CODE_BASE)."""
    index = np.floor((points - origin) / size).astype(int)
    return (index[:, 0] + CODE_PAD) * CODE_BASE + index[:, 1] + CODE_PAD


def decode(code: int) -> list[int]:
    """Inverse of cell_codes for one cell: [i, j]."""
    return [int(code // CODE_BASE - CODE_PAD), int(code % CODE_BASE - CODE_PAD)]


def reference_lattice(xy: np.ndarray) -> np.ndarray:
    """Candidate sites every 500 m, at least 2 km inside the data's extent, as (n, 2)."""
    low = xy.min(0) + LATTICE_MARGIN_M
    high = xy.max(0) - LATTICE_MARGIN_M
    axes = [
        np.arange(np.ceil(a / LATTICE_SPACING_M) * LATTICE_SPACING_M, b, LATTICE_SPACING_M)
        for a, b in zip(low, high, strict=True)
    ]
    return np.array(np.meshgrid(*axes)).reshape(2, -1).T


def nested_stage_indices(ordered: list[tuple[float, float]]) -> dict[int, np.ndarray]:
    """Alignment indices for each convergence stage; each stage contains the previous one."""
    n = OFFSETS_PER_AXIS
    stages = {8: np.arange(8)}
    for side in (4, 8, 16, 32):
        step = n // side
        stages[side * side] = np.array(
            [
                index
                for index, (x, y) in enumerate(ordered)
                if round(x * n) % step == 0 and round(y * n) % step == 0
            ]
        )
    return stages
