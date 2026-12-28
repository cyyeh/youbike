from shapely.geometry import box, shape

from pipeline.basemap import District, district_layer
from pipeline.stations import normalize, station_catalog


def test_normalizes_prefix_width_space_and_taiwan_variant():
    assert normalize("  ＹｏｕＢｉｋｅ２．０＿捷運台北站（１ 號出口）　") == "捷運臺北站(1號出口)"


def test_matches_dual_city_names_and_uses_polygon_codes():
    districts = [
        District("63000010", "甲區", "TPE", box(121.50, 25.00, 121.55, 25.05)),
        District("65000010", "乙區", "NTPC", box(121.45, 25.00, 121.50, 25.05)),
    ]
    taipei = [{
        "sno": "500101001", "sna": "YouBike2.0_公園（南）", "sarea": "官方分區",
        "longitude": 121.522222, "latitude": 25.011111,
    }]
    new_taipei = [
        {"sno": "500201001", "sna": "公園(南)", "sarea": "乙區", "lng": "121.49", "lat": "25.01"},
        {"sno": "500201002", "sna": "新北捷運站", "sarea": "乙區", "lng": "121.48", "lat": "25.01"},
        {"sno": "500201003", "sna": "無座標", "sarea": "乙區", "lng": "", "lat": 0},
        {"sno": "500201004", "sna": "不在雙北", "sarea": "乙區", "lng": 121.89, "lat": 25.51},
    ]
    stations, matches, rejected = station_catalog((("NTPC", new_taipei), ("TPE", taipei)), districts)
    origin, ambiguous = matches["公園(南)"]
    dest, unique = matches["新北捷運站"]
    assert ambiguous and not unique
    assert stations[origin].id == "500101001"
    assert stations[origin].district_id == "63000010"
    assert stations[origin].official_area != stations[origin].polygon_area
    assert stations[dest].district_id == "65000010"
    assert stations[dest].is_mrt == 1
    assert stations[origin].lon == 121.52222
    assert [row["reason"] for row in rejected] == ["invalid_coordinates", "no_city_district_or_name"]

    layer, settings = district_layer(districts, stations)
    geometries = {row["properties"]["district_id"]: shape(row["geometry"]) for row in layer["features"]}
    assert settings["district_simplify"] == "coverage"
    assert all(geometries[station.district_id].covers(station.point) for station in stations)


def test_placeholder_matches_one_character_and_requires_unique_official_station():
    from pipeline.stations import resolve_station

    names = {"瑠公公園": (0, False), "糖廍文化園區": (1, False), "公舘承德路口": (2, True)}
    assert resolve_station("?公公園", names) == (0, False, "瑠公公園")
    assert resolve_station("糖?文化園區", names) == (1, False, "糖廍文化園區")
    assert resolve_station("公?承德路口", names) == (None, False, None)
    assert resolve_station("?公園", names) == (None, False, None)
    assert resolve_station("?公公園", names | {"琉公公園": (3, False)}) == (None, False, None)

def test_keeps_cross_city_station_and_assigns_city_from_polygon():
    districts = [
        District("63000100", "內湖區", "TPE", box(121.60, 25.07, 121.625, 25.08)),
        District("65000110", "汐止區", "NTPC", box(121.625, 25.07, 121.64, 25.08)),
    ]
    source = [{
        "sno": "500214025", "sna": "忠山市民活動中心", "sarea": "汐止區",
        "lng": "121.62449", "lat": "25.0782",
    }]
    stations, matches, rejected = station_catalog((("NTPC", source),), districts)
    assert not rejected
    assert matches["忠山市民活動中心"] == (0, False)
    [station] = stations
    assert (station.source_city, station.official_area) == ("NTPC", "汐止區")
    assert (station.city, station.district_id, station.polygon_area) == ("TPE", "63000100", "內湖區")
