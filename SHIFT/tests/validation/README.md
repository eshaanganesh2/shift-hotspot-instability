# Validation tables

Rebuild these tables with `python pipeline/validate.py pipeline/shift_brooklyn_noise_2025.csv` (needs numpy, pandas and pyproj). `tests/test_pipeline.py` checks that the code reproduces them, and `tests/check_science.py` checks the app's convergence numbers against `convergence.csv`.

The tables come from a separate run of the experiment that counts reports at the reference lattice directly, without the app's aggregates. It uses the same 32 × 32 offset lattice, UTM zone 18N projection, 500 m reference lattice and eligibility rule (at least 20 weighted observations under every tested grid size, offset and weighting). The eight curated offsets are nested within the regular 4 × 4, 8 × 8, 16 × 16 and 32 × 32 subsets. Cutoffs use NumPy linear quantiles of eligible occupied cell counts, so ties can make the hotspot share differ slightly from the nominal top percentage. A fixed cutoff equals the unshifted grid's cutoff for that configuration. Site frequency is a share of grid offsets, not a probability of actual noise. Entropy is binary Shannon entropy in bits.

| File | Contents |
| --- | --- |
| `threshold_results.csv` | relative and fixed cutoffs compared for each configuration (18 rows) |
| `convergence.csv` | share of sites that ever flip at each sampling stage (90 rows) |
| `site_uncertainty.csv` | hotspot frequency and entropy for every reference site and configuration (7,560 rows) |
| `validation.json` | record and site counts, and the run time of one local run (not an interaction benchmark) |
| `extras.json` | the report's controls: resampling, time split, rotated and hexagonal grids (from `pipeline/robustness_extras.py`) |

Reference coordinates are regular lattice points, not individual report locations.
