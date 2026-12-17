"""Load the 311 extract and project it to metres."""

from pathlib import Path

import numpy as np
import pandas as pd
from pyproj import Transformer

from .config import BBOX_LAT, BBOX_LON, PROJECTED_CRS, SOURCE_CRS


def load_reports(csv_path: Path) -> pd.DataFrame:
    """Read the extract, drop duplicate requests, missing and out-of-borough coordinates."""
    reports = pd.read_csv(csv_path)
    reports = reports.drop_duplicates("unique_key").dropna(subset=["latitude", "longitude"])
    inside = reports.latitude.between(*BBOX_LAT) & reports.longitude.between(*BBOX_LON)
    return reports[inside]


def project(reports: pd.DataFrame) -> np.ndarray:
    """Return an (n, 2) array of UTM 18N easting and northing in metres."""
    to_utm = Transformer.from_crs(SOURCE_CRS, PROJECTED_CRS, always_xy=True)
    return np.array(to_utm.transform(reports.longitude.values, reports.latitude.values)).T


def unique_coordinates(xy: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Distinct coordinates and how many reports share each one."""
    return np.unique(xy, axis=0, return_counts=True)
