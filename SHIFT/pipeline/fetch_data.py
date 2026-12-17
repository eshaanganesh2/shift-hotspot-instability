"""Fetch a reproducible 2025 Brooklyn residential-noise sample for SHIFT.
Usage: pip install requests; then NYC_APP_TOKEN='...' python pipeline/fetch_data.py
[--out FILE] [--force].
Token is optional; it is read from the environment, never written to output.
The file is written only after every page has arrived, and an existing file
(such as the extract shipped with the submission) is kept unless --force is given.
"""

import argparse
import csv
import os
import sys
import time
from pathlib import Path

import requests

URL = "https://data.cityofnewyork.us/resource/erm2-nwe9.json"
OUTPUT = Path(__file__).resolve().parent / "shift_brooklyn_noise_2025.csv"
FIELDS = [
    "unique_key",
    "created_date",
    "complaint_type",
    "descriptor",
    "borough",
    "latitude",
    "longitude",
    "community_board",
]
PAGE_SIZE = 10000
MAX_ROWS = 100000  # initial bounded sample; raise after validating data quality
WHERE = (
    "borough = 'BROOKLYN' AND complaint_type = 'Noise - Residential' "
    "AND created_date >= '2025-01-01T00:00:00' "
    "AND created_date < '2026-01-01T00:00:00' "
    "AND latitude IS NOT NULL AND longitude IS NOT NULL"
)


def main():
    parser = argparse.ArgumentParser(description="Download the SHIFT extract from NYC Open Data.")
    parser.add_argument("--out", type=Path, default=OUTPUT, help=f"CSV to write (default {OUTPUT})")
    parser.add_argument("--force", action="store_true", help="replace the file if it exists")
    args = parser.parse_args()
    output = args.out.resolve()
    if output.exists() and not args.force:
        parser.exit(
            1,
            f"{output} already exists (the shipped extract?). "
            "Use --out for a new file or --force to replace it.\n",
        )
    partial = output.with_name(output.name + ".part")
    try:
        total = download(partial)
    except BaseException:
        partial.unlink(missing_ok=True)
        raise
    partial.replace(output)
    print(f"Saved {total} records to {output}")
    if total == MAX_ROWS:
        print("Reached the configured sample cap; this is not the full population.")


def download(partial):
    headers = {}
    token = os.environ.get("NYC_APP_TOKEN", "").strip()
    if token:
        headers["X-App-Token"] = token
    session = requests.Session()
    total = 0
    with partial.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=FIELDS)
        writer.writeheader()
        for offset in range(0, MAX_ROWS, PAGE_SIZE):
            params = {
                "$select": ",".join(FIELDS),
                "$where": WHERE,
                "$order": "created_date ASC, unique_key ASC",
                "$limit": min(PAGE_SIZE, MAX_ROWS - offset),
                "$offset": offset,
            }
            for attempt in range(5):
                try:
                    response = session.get(URL, params=params, headers=headers, timeout=60)
                    response.raise_for_status()
                    rows = response.json()
                    if not isinstance(rows, list):
                        raise ValueError("Expected a JSON array")
                    break
                except (requests.RequestException, ValueError) as exc:
                    if attempt == 4:
                        raise RuntimeError(f"API fetch failed at offset {offset}: {exc}") from exc
                    time.sleep(2**attempt)
            for row in rows:
                writer.writerow({k: row.get(k, "") for k in FIELDS})
            total += len(rows)
            print(f"Fetched {total} rows", flush=True)
            if len(rows) < params["$limit"]:
                break
    return total


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(str(e), file=sys.stderr)
        sys.exit(1)
