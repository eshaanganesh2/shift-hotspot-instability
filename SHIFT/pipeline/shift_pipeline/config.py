"""Experiment constants. Changing any of these changes the published results."""

GRID_SIZES_M = (1000, 1500, 2000)
"""Square cell side lengths, in metres."""

OFFSETS_PER_AXIS = 32
"""Each grid is shifted by u/32 and v/32 of a cell, u, v in 0..31: 1,024 positions."""

SHOWCASE_OFFSETS = (
    (0, 0),
    (0.25, 0.25),
    (0.5, 0.5),
    (0.75, 0.75),
    (0, 0.5),
    (0.5, 0),
    (0.25, 0.75),
    (0.75, 0.25),
)
"""The curated alignments A1-A8 (fractions of a cell). A1 is the unshifted grid."""

MIN_ELIGIBLE = 20
"""A cell needs at least this many weighted observations to be classified."""

HOTSPOT_QUANTILES = (0.9, 0.8, 0.7)
"""Cut-offs for the top 10%, 20% and 30% of eligible cells (NumPy linear quantiles)."""

WEIGHTINGS = ("reports", "unique_coordinates")
"""0: every report counts; 1: each distinct coordinate counts once."""

LATTICE_SPACING_M = 500
LATTICE_MARGIN_M = 2000
"""Reference lattice of candidate sites, kept 2 km inside the data's extent."""

CODE_BASE = 32
CODE_PAD = 2
"""Cells are encoded as (i + 2) * 32 + (j + 2); all indices must fit in 0..1023."""

BBOX_LAT = (40.55, 40.75)
BBOX_LON = (-74.06, -73.83)
SOURCE_CRS = 4326  # WGS 84 longitude, latitude
PROJECTED_CRS = 32618  # UTM zone 18N, metres

NESTED_STAGES = (8, 16, 64, 256, 1024)
"""Convergence study: A1-A8, then regular 4x4, 8x8, 16x16 and 32x32 offset grids."""
