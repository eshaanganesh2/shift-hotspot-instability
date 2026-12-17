"""Science checks on the shipped data. Run from the project root: python tests/check_science.py

Recomputes every classification from the cell counts in app/data/experiment.json and checks it
against the packed flags, atlas, fields and convergence rows the app displays.
"""

import base64
import csv
import json
import math
from collections import Counter
from pathlib import Path

import numpy as np

r = Path(__file__).resolve().parents[1]
s = json.loads((r / "app/data/science.json").read_text())
assert len(s) == 36
for key, v in s.items():
    assert len(v["atlas"]) == 420
    assert len(v["field"]) == 1024
    ever = 100 * sum(0 < a[2] < 1 for a in v["atlas"]) / 420
    assert math.isclose(v["unstable"], ever, abs_tol=1e-8), key
    assert all(0 <= a[2] <= 1 for a in v["atlas"])
    assert all(0 <= x <= 100 for x in v["field"])
    final = v["convergence"][-1][2 if key.endswith("fixed") else 1]
    assert math.isclose(v["unstable"], final, abs_tol=1e-8), key
print("36 configurations: atlas, field, instability and convergence consistency passed")

# Reconstruct classifications from cell counts, independently of packed flags.

data = r / "app" / "data"
experiment = json.loads((data / "experiment.json").read_text())
packed = json.loads((data / "flags.json").read_text())
offsets = np.asarray(experiment["offsets"])
lookup = experiment["lookup"]
assert sorted(lookup) == list(range(1024))
assert all(tuple(offsets[index] * 32) == (pos % 32, pos // 32) for pos, index in enumerate(lookup))
coordinates = np.asarray(s["1500-0-1-relative"]["atlas"])[:, :2]
assert len(set(map(tuple, coordinates))) == 420 and np.all(coordinates % 500 == 0)

for setting, partition in experiment["sets"].items():
    size = int(setting.split("-")[0])
    states = partition["states"]
    original = {(i, j): n for i, j, n in states[0]["cells"]}
    assert len(states) == len(partition["edges"]) == 1024
    counts_at_sites = []
    thresholds = []
    for sample, (state, edges) in enumerate(zip(states, partition["edges"], strict=True)):
        counts = {(i, j): n for i, j, n in state["cells"]}
        assert sum(counts.values()) == (100000 if setting.endswith("-0") else 22739)
        assert np.allclose(
            state["origin"], np.asarray(partition["origin"]) + offsets[sample] * size
        )
        eligible = [n for n in counts.values() if n >= 20]
        assert np.allclose(np.quantile(eligible, [0.9, 0.8, 0.7]), state["thresholds"])
        source, target = Counter(), Counter()
        for i, j, a, b, n in edges:
            assert n > 0
            source[i, j] += n
            target[a, b] += n
        assert source == original and target == counts, (setting, sample)
        ij = np.floor((coordinates - state["origin"]) / size).astype(int)
        counts_at_sites.append([counts.get(tuple(index), 0) for index in ij])
        thresholds.append(state["thresholds"])
    counts_at_sites = np.asarray(counts_at_sites)
    thresholds = np.asarray(thresholds)
    assert counts_at_sites.min() >= 20
    for q in range(3):
        for policy in ("relative", "fixed"):
            key = f"{setting}-{q}-{policy}"
            cutoffs = thresholds[:, q, None] if policy == "relative" else thresholds[0, q]
            flags = counts_at_sites >= cutoffs
            actual = np.frombuffer(base64.b64decode(packed[key]["bits"]), dtype=np.uint8).reshape(
                1024, 53
            )
            assert np.array_equal(actual, np.packbits(flags, axis=1)), key  # includes zero padding
            atlas = np.asarray(s[key]["atlas"])
            assert np.array_equal(atlas[:, :2], coordinates)
            assert np.allclose(flags.mean(axis=0), atlas[:, 2])
            assert np.allclose((flags != flags[0]).mean(axis=1) * 100, s[key]["field"])
            persistence = flags.mean(axis=0)
            ensemble = np.abs(flags - persistence).mean(axis=1) * 1024 / 1023 * 100
            assert np.allclose(ensemble, packed[key]["ensemble"])
            for a, b in ((0, 1), (42, 703), (1023, 1023)):
                distances = (flags != flags[a]).mean(axis=1)
                assert distances[a] == 0
                assert distances[b] == (flags[a] != flags[b]).mean()
                assert math.isclose(distances.sum() * 100 / 1023, ensemble[a])

geo = json.loads((data / "geography.json").read_text())
default = experiment["sets"]["1500-0"]
relative = s["1500-0-1-relative"]
persistences = {tuple(row[:2]): row[2] for row in relative["atlas"]}
for example in geo["cases"]:
    sample = example["sample"]
    indices, counts, cutoffs = [], [], []
    for index in (0, sample):
        state = default["states"][index]
        cell = tuple(
            math.floor((v - o) / 1500) for v, o in zip(example["xy"], state["origin"], strict=True)
        )
        indices.extend(cell)
        counts.append(next(n for i, j, n in state["cells"] if (i, j) == cell))
        cutoffs.append(state["thresholds"][1])
    overlap = sum(e[4] for e in default["edges"][sample] if e[:4] == indices)
    assert counts == example["counts"] and cutoffs == example["thresholds"]
    assert overlap == example["retained"] and overlap <= min(counts)
    assert persistences.get(tuple(example["xy"])) == example["persistence"]
assert [c["nta"] for c in geo["cases"]] == ["BK0203", "BK0302", "BK1602"]
assert geo["cases"][0]["persistence"] is None
assert geo["cases"][1]["persistence"] == 1
assert geo["cases"][2]["persistence"] == 516 / 1024
print(
    "Verified 36,864 classifications by alignment, all partition and edge totals,",
    "packed flags, ensemble metrics and case statistics",
)

validation = r / "tests" / "validation"
for row in csv.DictReader((validation / "convergence.csv").read_text().splitlines()):
    weight = 0 if row["weighting"] == "reports" else 1
    top = [10, 20, 30].index(int(row["top_percent"]))
    key = f"{row['grid_m']}-{weight}-{top}-relative"
    stage = next(stage for stage in s[key]["convergence"] if stage[0] == int(row["alignments"]))
    assert math.isclose(stage[1], float(row["relative_unstable_pct"]))
    assert math.isclose(stage[2], float(row["fixed_unstable_pct"]))
print("All 90 sampling stages match the validation table")
