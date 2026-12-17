"""Build local Brooklyn context from a saved NYC DCP NTA GeoJSON export."""

import argparse
import hashlib
import json
from math import floor, log2
from pathlib import Path

from pyproj import Transformer
from shapely.geometry import Point, mapping, shape
from shapely.ops import transform, unary_union

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "app" / "data"
SOURCE = "https://data.cityofnewyork.us/resource/9nt8-h7nd.geojson?borocode=3"
TOLERANCE = 25  # meters
LABELS = {
    "Greenpoint",
    "Williamsburg",
    "Bushwick (East)",
    "Fort Greene",
    "Red Hook",
    "Park Slope",
    "East New York (North)",
    "Flatbush",
    "Bay Ridge",
    "Bensonhurst",
    "Canarsie",
    "Prospect Park",
}


def build(source, retrieved):
    raw = source.read_bytes()
    export = json.loads(raw)
    project = Transformer.from_crs(4326, 32618, always_xy=True).transform
    inverse = Transformer.from_crs(32618, 4326, always_xy=True).transform
    areas = [
        (feature["properties"], transform(project, shape(feature["geometry"])))
        for feature in export["features"]
        if feature["properties"]["borocode"] == "3"
    ]
    assert len(areas) == 69
    borough = unary_union([geom for _, geom in areas])
    assert borough.is_valid

    experiment = json.loads((DATA / "experiment.json").read_text())
    science = json.loads((DATA / "science.json").read_text())
    states = experiment["sets"]["1500-0"]["states"]
    edges = experiment["sets"]["1500-0"]["edges"]
    atlas = {(x, y): p for x, y, p in science["1500-0-1-relative"]["atlas"]}
    initial = json.loads((DATA / "initial.json").read_text())

    def case(kind, xy, sample):
        point = Point(xy)
        matches = [props for props, geom in areas if geom.contains(point)]
        assert len(matches) == 1
        props = matches[0]
        pair = [states[0], states[sample]]
        ids = [
            tuple(floor((v - o) / 1500) for v, o in zip(xy, st["origin"], strict=True))
            for st in pair
        ]
        counts = [
            next(n for i, j, n in st["cells"] if (i, j) == cell)
            for st, cell in zip(pair, ids, strict=True)
        ]
        retained = sum(e[4] for e in edges[sample] if tuple(e[:4]) == ids[0] + ids[1])
        p = atlas.get(tuple(xy))
        return {
            "kind": kind,
            "xy": xy,
            "lonLat": inverse(*xy),
            "sample": sample,
            "name": props["ntaname"],
            "nta": props["nta2020"],
            "persistence": p,
            "entropy": (
                -p * log2(p) - (1 - p) * log2(1 - p)
                if p and p < 1
                else (0 if p is not None else None)
            ),
            "counts": counts,
            "retained": retained,
            "thresholds": [st["thresholds"][1] for st in pair],
        }

    cases = [
        case("Hotspot appears", initial["example"]["reference_xy_m"], 1),
        case("Always a hotspot", [590000, 4504500], 1),
        case("Near-even split", list(min(atlas, key=lambda xy: abs(atlas[xy] - 0.5))), 1),
    ]
    assert cases[0]["counts"] == [886, 4621] and cases[0]["retained"] == 206
    assert cases[1]["persistence"] == 1
    assert cases[2]["entropy"] > 0.999
    labels = [
        {"name": props["ntaname"], "xy": list(geom.representative_point().coords[0])}
        for props, geom in areas
        if props["ntaname"] in LABELS
    ]
    simplified = borough.simplify(TOLERANCE, preserve_topology=True)
    return {
        "source": SOURCE,
        "retrieved": retrieved,
        "sourceSHA256": hashlib.sha256(raw).hexdigest(),
        "toleranceMeters": TOLERANCE,
        "borough": {
            "type": "Feature",
            "properties": {"name": "Brooklyn", "method": "Union of 69 Brooklyn NTAs"},
            "geometry": mapping(transform(inverse, simplified)),
        },
        "projectedRings": mapping(simplified)["coordinates"],
        "projectedCRS": "EPSG:32618",
        "labels": labels,
        "cases": cases,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--retrieved", required=True, help="Source retrieval date (YYYY-MM-DD)")
    parser.add_argument("--output", type=Path, default=DATA / "geography.json")
    args = parser.parse_args()
    args.output.write_text(
        json.dumps(build(args.source, args.retrieved), separators=(",", ":")) + "\n"
    )
