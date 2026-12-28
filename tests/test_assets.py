import json
from pathlib import Path

import pytest
from shapely.geometry import Point, shape

from pipeline.basemap import mrt_layer


def test_mrt_line_rounding_drops_only_collapsed_parts(tmp_path):
    source = tmp_path / "mrt.geojson"
    source.write_text(json.dumps({
        "type": "FeatureCollection",
        "crs": {"type": "name", "properties": {"name": "EPSG:4326"}},
        "features": [{
            "type": "Feature",
            "properties": {"RouteName": "測試線"},
            "geometry": {"type": "MultiLineString", "coordinates": [
                [[121.50, 25.01], [121.5000001, 25.01]],
                [[121.50, 25.01], [121.52, 25.03]],
            ]},
        }],
    }), encoding="utf-8")
    [feature] = mrt_layer(source, "RouteName", "MultiLineString")["features"]
    geometry = shape(feature["geometry"])
    assert geometry.is_valid
    assert len(geometry.geoms) == 1
    assert list(geometry.geoms[0].coords) == [(121.50, 25.01), (121.52, 25.03)]


@pytest.mark.skipif(not Path("public/data/metadata.json").is_file(), reason="先建置發布資料")
def test_published_static_data():
    root = Path("public/data")

    def read(path):
        return json.loads((root / path).read_text(encoding="utf-8"))

    metadata = read("metadata.json")
    files = {path.relative_to(root).as_posix(): path.stat().st_size for path in root.rglob("*") if path.is_file()}
    assert files == metadata["files"]
    total_initial = sum(size for path, size in files.items() if not path.startswith("drill/"))
    assert total_initial == metadata["sizes"]["initial_bytes"] <= 4_000_000
    shards = [path for path in files if path.startswith("drill/")]
    assert max(files[path] for path in shards) == metadata["sizes"]["largest_drill_bytes"] <= 400_000

    scope = read("districts.json")
    polygons = {}
    for path in files:
        if path.startswith("basemap/"):
            for feature in read(path)["features"]:
                geometry = shape(feature["geometry"])
                assert geometry.is_valid and not geometry.is_empty, (path, feature["properties"])
                if path == "basemap/districts.geojson":
                    polygons[feature["properties"]["district_id"]] = geometry
    assert set(scope["ids"]) == polygons.keys()
    stations = read("stations.json")["rows"]
    assert len({row[0] for row in stations}) == len(stations) == metadata["quality"]["published_stations"]
    for _, _, _, district, lon, lat, _ in stations:
        assert polygons[district].covers(Point(lon, lat))

    station_tide = read("tide.json")
    flows = read("flows.json")
    for day in ("weekday", "holiday"):
        slots = flows["by_slot"][day]
        assert len(slots) == 48
        assert all(len(arcs) <= flows["top_n"]["slot"] for arcs in slots)
        if metadata["time_resolution_minutes"] == 60:
            assert slots[::2] == slots[1::2]
        for data, size in ((station_tide, len(stations)), (scope["tide"], len(polygons))):
            for rows in data[day].values():
                assert len(rows) == size
                assert all(len(row) == 48 and all(type(v) is int and v >= 0 for v in row) for row in rows)
                if metadata["time_resolution_minutes"] == 60:
                    assert all(row[::2] == row[1::2] for row in rows)

    presets = {"am_peak", "pm_peak", "weekday_all", "holiday_all"}
    assert set(flows["presets"]) == presets == set(scope["od"])
    for arcs in (*flows["presets"].values(), *flows["by_slot"]["weekday"], *flows["by_slot"]["holiday"]):
        assert all(0 <= o < len(stations) and 0 <= d < len(stations) and o != d and v > 0 for o, d, v in arcs)
        assert arcs == sorted(arcs, key=lambda row: (-row[2], row[0], row[1]))

    indexed = set()
    for path in shards:
        shard = read(path)
        for key, station in shard["stations"].items():
            si = int(key)
            assert si not in indexed
            assert stations[si][3] == shard["district_id"]
            indexed.add(si)
            assert set(station) == presets
            for entry in station.values():
                assert set(entry) == {"out", "in"}
                for arcs in entry.values():
                    assert len(arcs) <= metadata["rules"]["station_drill_top"]
                    assert all(0 <= d < len(stations) and v > 0 for d, v in arcs)
                    assert arcs == sorted(arcs, key=lambda row: (-row[1], row[0]))
    assert indexed == set(range(len(stations)))
    assert metadata["rows"]["valid"] + sum(
        count for rule, count in metadata["anomalies"].items() if rule != "ambiguous_name"
    ) == metadata["rows"]["raw"]
