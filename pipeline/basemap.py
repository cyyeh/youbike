from contextlib import contextmanager
from dataclasses import dataclass
from io import BytesIO
from pathlib import PurePosixPath
from zipfile import ZipFile

from pyproj import CRS, Transformer
import shapefile
from shapely import (
    coverage_is_valid, coverage_simplify, make_valid, orient_polygons, remove_repeated_points, transform, union_all,
)
from shapely.geometry import MultiLineString, MultiPolygon, mapping, shape
from shapely.strtree import STRtree

from .fetch import load_json

DISTRICT_TOLERANCES_M = (40, 20, 10, 5, 2, 1, 0)
WATER_TOLERANCE_M = 15
WATER_BUFFER_M = 1_000
MRT_TOLERANCE_M = 10
COORDINATE_DECIMALS = 5
RIVER_NAMES = ("淡水河", "基隆河", "新店溪", "大漢溪", "景美溪")
CITIES = {"臺北市": "TPE", "新北市": "NTPC"}
METRIC_CRS = CRS.from_epsg(3826)
WGS84 = CRS.from_epsg(4326)


def reproject(geometry, source, dest):
    transformer = Transformer.from_crs(source, dest, always_xy=True)
    return transform(geometry, transformer.transform, interleaved=False)


def quantize(geometry):
    return transform(geometry, lambda coordinates: coordinates.round(COORDINATE_DECIMALS))


def polygonal(geometry):
    if geometry.geom_type in {"Polygon", "MultiPolygon"}:
        return geometry
    polygons = []
    for part in geometry.geoms:
        if part.geom_type == "Polygon":
            polygons.append(part)
        elif part.geom_type == "MultiPolygon":
            polygons.extend(part.geoms)
    return MultiPolygon(polygons)


def valid_polygon(geometry):
    return polygonal(make_valid(geometry)) if not geometry.is_valid else polygonal(geometry)


def feature(geometry, **properties):
    return {"type": "Feature", "geometry": mapping(geometry), "properties": properties}


def collection(features):
    return {"type": "FeatureCollection", "features": list(features)}


@contextmanager
def zipped_shapes(path, stem_prefix=""):
    with ZipFile(path) as archive:
        files = [
            PurePosixPath(name) for name in archive.namelist()
            if name.lower().endswith(".shp") and PurePosixPath(name).stem.upper().startswith(stem_prefix)
        ]
        if len(files) != 1:
            raise ValueError(f"{path} 應含一個 SHP 圖層")
        shp = files[0]
        crs = CRS.from_wkt(archive.read(str(shp.with_suffix(".prj"))).decode("utf-8-sig"))
        with shapefile.Reader(
            shp=BytesIO(archive.read(str(shp))),
            dbf=BytesIO(archive.read(str(shp.with_suffix(".dbf")))),
            shx=BytesIO(archive.read(str(shp.with_suffix(".shx")))),
            encoding="utf-8",
        ) as reader:
            yield reader, crs


@dataclass(frozen=True)
class District:
    id: str
    name: str
    city: str
    geometry: object


def read_districts(path):
    districts = []
    with zipped_shapes(path, "TOWN_MOI") as (reader, crs):
        for record in reader.iterShapeRecords():
            fields = record.record.as_dict()
            city = CITIES.get(fields["COUNTYNAME"].replace("台", "臺"))
            if city:
                geometry = reproject(shape(record.shape.__geo_interface__), crs, WGS84)
                districts.append(District(fields["TOWNCODE"], fields["TOWNNAME"], city, valid_polygon(geometry)))
    if not districts or len({district.id for district in districts}) != len(districts):
        raise ValueError("雙北行政區界缺資料或 TOWNCODE 重複")
    return sorted(districts, key=lambda district: district.id)


def district_layer(districts, stations):
    metric = [reproject(d.geometry, WGS84, METRIC_CRS) for d in districts]
    coverage = bool(coverage_is_valid(metric))
    index = {district.id: i for i, district in enumerate(districts)}
    for tolerance in DISTRICT_TOLERANCES_M:
        simplified = (
            coverage_simplify(metric, tolerance) if coverage
            else [geom.simplify(tolerance, preserve_topology=True) for geom in metric]
        ) if tolerance else metric
        output = [
            orient_polygons(valid_polygon(quantize(reproject(geom, METRIC_CRS, WGS84))))
            for geom in simplified
        ]
        if all(output[index[station.district_id]].covers(station.point) for station in stations):
            return collection(
                feature(geom, district_id=d.id, name=d.name, city=d.city)
                for geom, d in zip(output, districts, strict=True)
            ), {
                "district_tolerance_m": tolerance,
                "district_simplify": "coverage" if coverage else "topology_per_polygon",
            }
    raise ValueError("輸出的行政區界無法涵蓋所有已對齊站點")


def water_layer(path, districts):
    with zipped_shapes(path) as (reader, crs):
        area = reproject(union_all([d.geometry for d in districts]), WGS84, crs)
        clip = area.buffer(WATER_BUFFER_M)
        groups = {name: [] for name in RIVER_NAMES}
        for item in reader.iterShapeRecords():
            name = item.record.as_dict()["RIVER_NAME"].strip()
            if name in groups:
                geometry = valid_polygon(shape(item.shape.__geo_interface__))
                if geometry.intersects(clip):
                    groups[name].append(geometry)
        features = []
        for name, geoms in groups.items():
            if not geoms:
                raise ValueError(f"水利署河川河道未取得{name}的雙北範圍幾何")
            geometry = valid_polygon(union_all(geoms).intersection(clip))
            geometry = geometry.simplify(WATER_TOLERANCE_M, preserve_topology=True)
            output = orient_polygons(valid_polygon(quantize(reproject(geometry, crs, WGS84))))
            features.append(feature(output, name=name))
    return collection(features)


def mrt_layer(path, name_field, geometry_type):
    document = load_json(path)
    crs = CRS.from_user_input(document["crs"]["properties"]["name"])
    features = []
    for item in document["features"]:
        geometry = shape(item["geometry"])
        if geometry_type == "MultiLineString":
            geometry = geometry.simplify(MRT_TOLERANCE_M, preserve_topology=True)
            if geometry.geom_type == "LineString":
                geometry = MultiLineString([geometry])
        if geometry.geom_type != geometry_type:
            raise ValueError(f"{path} 應含 {geometry_type}，實際為 {geometry.geom_type}")
        output = quantize(reproject(geometry, crs, WGS84))
        if geometry_type == "MultiLineString":
            # Coordinate rounding can collapse short source fragments to a point.
            parts = [remove_repeated_points(line) for line in output.geoms if line.length > 0]
            if not parts:
                raise ValueError(f"{path} 路線 {item['properties'][name_field]} 無有效線段")
            output = MultiLineString(parts)
        features.append(feature(output, name=item["properties"][name_field]))
    if not features:
        raise ValueError(f"{path} 無捷運圖資")
    return collection(features)


class DistrictIndex:
    def __init__(self, districts):
        self.districts = districts
        self.tree = STRtree([district.geometry for district in districts])

    def locate(self, point, source_city, area):
        hits = (self.districts[i] for i in self.tree.query(point, predicate="covered_by"))
        return min(
            hits,
            key=lambda district: (district.name != area, district.city != source_city, district.id),
            default=None,
        )
