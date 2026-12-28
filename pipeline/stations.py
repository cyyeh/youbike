from collections import defaultdict
from dataclasses import dataclass
from functools import lru_cache
import math
import re
import unicodedata

from shapely.geometry import Point

from .basemap import COORDINATE_DECIMALS, DistrictIndex
from .fetch import load_json

FIELDS = ["id", "name", "city", "district_id", "lon", "lat", "is_mrt"]
PREFIX = re.compile(r"^youbike2\.0_", re.IGNORECASE)


@lru_cache(maxsize=8_192)
def normalize(name):
    text = "".join(unicodedata.normalize("NFKC", name).split())
    return PREFIX.sub("", text).replace("台", "臺")


@dataclass(frozen=True)
class Station:
    id: str
    name: str
    city: str
    district_id: str
    lon: float
    lat: float
    official_area: str
    polygon_area: str
    source_city: str

    @property
    def point(self):
        return Point(self.lon, self.lat)

    @property
    def is_mrt(self):
        return int("捷運" in self.name)

    def row(self):
        return [self.id, self.name, self.city, self.district_id, self.lon, self.lat, self.is_mrt]


def resolve_station(name, matches):
    if name in matches:
        index, ambiguous = matches[name]
        return index, ambiguous, None
    if "?" not in name or len(name.replace("?", "")) < 3:
        return None, False, None

    pattern = re.compile(".".join(re.escape(part) for part in name.split("?")))
    candidates = [candidate for candidate in matches if pattern.fullmatch(candidate)]
    if len(candidates) != 1:
        return None, False, None
    candidate = candidates[0]
    index, ambiguous = matches[candidate]
    if ambiguous:
        return None, False, None
    return index, False, candidate


def station_catalog(records, districts):
    district_index = DistrictIndex(districts)
    by_name = defaultdict(list)
    rejected = []
    raw_ids = set()
    for city, rows in records:
        for row in rows:
            station_id = str(row["sno"]).strip()
            name = normalize(row["sna"])
            if not station_id or station_id in raw_ids:
                raise ValueError(f"官方站點 ID 為空或重複：{station_id!r}")
            raw_ids.add(station_id)
            try:
                lon = float(row["longitude"] if city == "TPE" else row["lng"])
                lat = float(row["latitude"] if city == "TPE" else row["lat"])
                if not (math.isfinite(lon) and math.isfinite(lat)):
                    raise ValueError("nonfinite coordinates")
            except (TypeError, ValueError):
                rejected.append({"id": station_id, "name": name, "city": city, "reason": "invalid_coordinates"})
                continue
            area = (row["sarea"] or "").strip()
            district = district_index.locate(Point(lon, lat), city, area)
            if not district or not name:
                rejected.append({"id": station_id, "name": name, "city": city, "reason": "no_city_district_or_name"})
                continue
            lon = round(lon, COORDINATE_DECIMALS)
            lat = round(lat, COORDINATE_DECIMALS)
            by_name[name].append(Station(station_id, name, district.city, district.id, lon, lat, area, district.name, city))

    stations = sorted(
        (station for choices in by_name.values() for station in choices),
        key=lambda station: (station.source_city != "TPE", station.id),
    )
    indices = {station.id: i for i, station in enumerate(stations)}
    matches = {
        name: (
            indices[min(choices, key=lambda station: indices[station.id]).id],
            len(choices) > 1,
        )
        for name, choices in by_name.items()
    }
    return stations, matches, rejected


def load_stations(folder, districts, sources):
    taipei = load_json(folder / "tpe-stations.json")
    new_taipei = []
    for filename in sorted(sources):
        if filename.startswith("ntpc-stations-"):
            page = load_json(folder / filename)
            if not page:
                break
            new_taipei.extend(page)
    if not taipei or not new_taipei:
        raise ValueError("雙北官方站點快照缺資料")
    return station_catalog((("TPE", taipei), ("NTPC", new_taipei)), districts)
