"""Build local GeoJSON and compact frontend JSON from a verified month snapshot."""

import argparse
from collections import Counter
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from .aggregate import Aggregates
from .basemap import (
    COORDINATE_DECIMALS, MRT_TOLERANCE_M, RIVER_NAMES, WATER_BUFFER_M,
    WATER_TOLERANCE_M, district_layer, mrt_layer, read_districts, water_layer,
)
from .clean import FILTERS, Cleaner, IncompleteMonth, read_calendar, read_trips
from .config import DAY_TYPES, DEFAULT_MONTH, PRESETS, SHORT_SECONDS, TOP_DRILL, target_month
from .fetch import directory_lock, fetch_month, json_text, utc_now, verify_snapshot
from .stations import FIELDS, load_stations

INITIAL_LIMIT = 4_000_000
DRILL_LIMIT = 400_000
REVERSAL_LABELS = {
    "district_reversed": "臺北市行政區早晚淨值反號",
    "od_reverse_rate": "早尖峰前 100 組 O-D 在晚尖峰有反向流",
    "mrt_am_gt_pm": "平日最忙 30 個捷運周邊站早尖峰淨值大於晚尖峰",
}


def write_json(folder, path, data):
    dest = folder / path
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(json_text(data), encoding="utf-8")


def reversal(tide, stations, flows, district_tide, districts):
    def amount(data, index, event, preset):
        _, start, stop = PRESETS[preset]
        return sum(data["weekday"][event][index][start:stop])

    def peak_nets(data, index):
        return tuple(
            amount(data, index, "rent", preset) - amount(data, index, "return", preset)
            for preset in ("am_peak", "pm_peak")
        )

    def metric(count, total, threshold):
        return {"count": count, "total": total, "rate": count / total if total else 0, "threshold": threshold}

    entries = []
    nets = {}
    for si, station in enumerate(stations):
        net = peak_nets(tide, si)
        nets[si] = net
        if station.is_mrt:
            weekday_volume = sum(amount(tide, si, event, "weekday_all") for event in ("rent", "return"))
            entries.append((weekday_volume, si, station.name, *net))
    entries = sorted(entries, key=lambda row: (-row[0], row[1]))[:30]
    flipped = [row for row in entries if row[3] * row[4] < 0]
    district_nets = [
        peak_nets(district_tide, index)
        for index, district in enumerate(districts) if district.city == "TPE"
    ]
    am = {(o, d): value for o, d, value in flows["presets"]["am_peak"]}
    pm = {(o, d): value for o, d, value in flows["presets"]["pm_peak"]}
    am_top = flows["presets"]["am_peak"][:100]
    pairs = [
        (o, d, value, pm[d, o])
        for (o, d), value in am.items()
        if (d, o) in pm and stations[o].is_mrt != stations[d].is_mrt
        and value > am.get((d, o), 0) and pm[d, o] > pm.get((o, d), 0)
        and nets[o][0] > 0 > nets[o][1] and nets[d][0] < 0 < nets[d][1]
    ]
    pairs.sort(key=lambda row: (-min(row[2:]), row[0], row[1]))
    return {
        "sample_size": len(entries),
        "reversed": len(flipped),
        "rate": len(flipped) / len(entries) if entries else 0,
        "target_rate": 0.6,
        "district_reversed": metric(
            sum(morning * evening < 0 for morning, evening in district_nets), len(district_nets), 2 / 3,
        ),
        "od_reverse_rate": metric(sum((d, o) in pm for o, d, _ in am_top), len(am_top), 0.8),
        "mrt_am_gt_pm": metric(sum(morning > evening for _, _, _, morning, evening in entries), len(entries), 0.7),
        "station_examples": [
            {"si": si, "name": name, "am_net": am, "pm_net": pm}
            for _, si, name, am, pm in flipped[:5]
        ],
        "od_examples": [
            {"am_origin_si": o, "am_dest_si": d, "am_origin": stations[o].name,
             "am_dest": stations[d].name, "am_flow": am, "pm_reverse_flow": pm}
            for o, d, am, pm in pairs[:10]
        ],
    }


def report_text(metadata):
    m = metadata
    rows, a, r, profile = m["rows"], m["alignment"], m["reversal"], m["profile"]
    metrics = [r[key] for key in REVERSAL_LABELS]
    passed = all(metric["rate"] >= metric["threshold"] for metric in metrics)
    cross_city = m["quality"]["cross_city_stations"]
    lines = [
        f"# YouBike 2.0 資料管線報告（{m['month']}）",
        "",
        f"掃描 {rows['raw']:,} 筆，保留 {rows['valid']:,} 筆，剔除 {rows['raw'] - rows['valid']:,} 筆。",
        f"以旅行端點的正規化獨立站名計算，對齊 {a['matched_stations']:,} 站，"
        f"{a['unmatched_stations']:,} 站未對齊，對齊率 {a['station_rate']:.3%}。",
        f"以當月且時間可解析的行程計算，借還站均對齊 {a['matched_trips']:,}／"
        f"{a['trip_denominator']:,} 筆，對齊率 {a['trip_rate']:.3%}。",
        f"有效行程涉及 {m['quality']['published_stations']:,} 站，"
        f"其中 {a['district_mismatch']} 站的來源城市或官方站區與空間歸屬不同。",
        f"跨界站共 {len(cross_city)} 站，依點落區保留並發布。",
        "",
        *[
            f"- {station['name']}（{station['id']}）來源為 {station['source_city']}，"
            f"發布於 {station['city']}／{station['district_id']}。"
            for station in cross_city
        ],
        "",
        f"DGPA 分類為平日 {m['days']['weekday']} 天、假日 {m['days']['holiday']} 天。",
        f"當月紀錄的非整點時間列數為 {profile['off_hour_rows']:,}；時間精度設定為 "
        f"{m['time_resolution_minutes']} 分鐘。",
        f"{m['quality']['returns_outside_month']:,} 筆有效行程於下月還車。"
        "行程保留於本月借車與 O-D，還車事件在本月還入曲線之外。",
        "",
        "## 清洗與原始資料檢查",
        "",
        "| 規則 | 筆數 |",
        "| --- | ---: |",
        *[f"| `{key}` | {m['anomalies'][key]:,} |" for key in FILTERS],
        "",
        f"另有 {m['anomalies']['ambiguous_name']:,} 筆命中同名站選擇，計入診斷而不計入剔除。"
        f"前 {profile['duplicate_sample_rows']:,} 筆完整欄位有 {profile['sample_exact_duplicate_rows']:,} 筆重複列。"
        "公開欄位無行程 ID，欄位相同的列可能是不同趟，全部依清洗規則處理。",
        "",
        "| 欄位 | 空白列數 |",
        "| --- | ---: |",
        *[f"| `{key}` | {count:,} |" for key, count in profile["null_values"].items()],
        "",
        "騎乘秒數分位（站點已對齊、時長有效及先於超時過濾）"
        + "、".join(f"{key} = {count:,}" for key, count in profile["duration_seconds"].items()) + "。",
        "車種分布" + "、".join(f"{key or '空白'} {count:,} 筆" for key, count in profile["bike_types"].items()) + "。",
        f"官方編碼佔位符經唯一名稱對齊的端點共 "
        f"{sum(row[2] for row in m['quality']['placeholder_matches']):,} 筆。",
        "逐日筆數、佔位符與各站區文字差異及來源快取的下載時間、SHA-256 與授權見 `metadata.json`。",
        "",
        "| 未對齊站名（前 20） | 借或還端點筆數 |",
        "| --- | ---: |",
        *[f"| {name or '（空白）'} | {count:,} |" for name, count in m["quality"]["unmatched_top"]],
        "",
        "## 早晚尖峰反轉",
        "",
        f"依平日全天借出與還入日均總和排序，前 {r['sample_size']} 個站名含「捷運」的 YouBike 站中，"
        f"{r['reversed']} 站淨值正負號相反（{r['rate']:.1%}）。淨值正為淨借出，負為淨還入。",
        f"原站點反號門檻 {r['target_rate']:.0%} 保留作歷史對照。",
        "",
        "依現行三項門檻，本月" + ("全部達標。" if passed else "有指標未達標。"),
        "",
        "| 驗收指標 | 實測 | 門檻 | 結果 |",
        "| --- | ---: | ---: | --- |",
        *[
            f"| {label} | {metric['count']}/{metric['total']}（{metric['rate']:.1%}） | "
            f"{metric['threshold']:.1%} | {'達標' if metric['rate'] >= metric['threshold'] else '未達標'} |"
            for label, metric in zip(REVERSAL_LABELS.values(), metrics, strict=True)
        ],
        "",
        "| 捷運站附近的 YouBike 站 | 早尖峰日均淨值 | 晚尖峰日均淨值 |",
        "| --- | ---: | ---: |",
        *[f"| {row['name']} | {row['am_net'] / 10:+.1f} | {row['pm_net'] / 10:+.1f} |" for row in r["station_examples"]],
        "",
        "| 早尖峰起站 → 迄站 | 早尖峰正向日均 | 晚尖峰反向日均 |",
        "| --- | ---: | ---: |",
        *[f"| {row['am_origin']} → {row['am_dest']} | {row['am_flow'] / 10:.1f} | "
          f"{row['pm_reverse_flow'] / 10:.1f} |" for row in r["od_examples"]],
        "",
        "尖峰為借車時段的 O-D，站點淨值則按借、還各自時刻。半小時的權重取自整點均分；"
        "車程中的個人通勤目的無法由資料識別。",
        "",
        "## 體積與來源",
        "",
        f"- 初始載入 {m['sizes']['initial_bytes']:,} bytes，最大站點鑽取分片 "
        f"{m['sizes']['largest_drill_bytes']:,} bytes，合計 {sum(m['files'].values()):,} bytes。",
        "- 發布範圍與欄位定義見相同版本的 [資料契約](../docs/data-schema.md)。",
        "- 授權為政府資料開放授權條款第 1 版。來源及版本指紋如下。",
        "",
        *[f"- [{source['name']}]({source['url'].replace(' ', '%20').replace('(', '%28').replace(')', '%29')})"
          f" · `{source['retrieved_at']}` · `{source['sha256']}`" for source in m["sources"]],
        "",
    ]
    return "\n".join(lines)


def finalize_metadata(stage, metadata):
    files = {
        path.relative_to(stage).as_posix(): path.stat().st_size
        for path in sorted(stage.rglob("*")) if path.is_file()
    }
    files["metadata.json"] = 0
    metadata["files"] = files
    largest = max((size for path, size in files.items() if path.startswith("drill/")), default=0)
    metadata["sizes"] = {"initial_bytes": 0, "largest_drill_bytes": largest}
    while True:
        initial = sum(size for path, size in files.items() if not path.startswith("drill/"))
        metadata["sizes"]["initial_bytes"] = initial
        size = len(json_text(metadata).encode("utf-8"))
        if size == files["metadata.json"]:
            break
        files["metadata.json"] = size
    if initial > INITIAL_LIMIT or largest > DRILL_LIMIT:
        raise ValueError(f"前端資料超出體積預算：初始 {initial}、最大分片 {largest} bytes")
    write_json(stage, "metadata.json", metadata)


def build_files(stage, month, folder, sources, max_duration_min):
    days = read_calendar(folder / "calendar.csv", month)
    day_counts = tuple(Counter(days.values())[i] for i in range(2))
    if not all(day_counts):
        raise ValueError("辦公日曆缺一種日別，無法計算日均")
    districts = read_districts(folder / "districts.zip")
    stations, matches, rejected = load_stations(folder, districts, sources)
    cleaner = Cleaner(days, matches, max_duration_min)
    aggregates = Aggregates(len(stations))
    print(f"串流清洗 {month} 租借紀錄", flush=True)
    try:
        profile = read_trips(folder / "trips.zip", aggregates.add, cleaner)
    except IncompleteMonth as error:
        error.rows = cleaner.rows
        raise
    if not aggregates.valid:
        raise ValueError("沒有通過清洗的紀錄")
    coarse = profile["off_hour_rows"] == 0
    active, tide, district_tide, flows, district_od, drill = aggregates.outputs(
        stations, districts, day_counts, coarse,
    )
    published = [stations[index] for index in active]
    print(f"建置 {month} 本地圖資與 {len(published):,} 站預聚合檔", flush=True)
    district_map, simplify = district_layer(districts, published)
    for path, data in {
        "stations.json": {"fields": FIELDS, "rows": [station.row() for station in published]},
        "tide.json": tide,
        "flows.json": flows,
        "districts.json": {"ids": [d.id for d in districts], "names": [d.name for d in districts],
                           "tide": district_tide, "od": district_od},
        "basemap/districts.geojson": district_map,
        "basemap/water.geojson": water_layer(folder / "water.zip", districts),
        "basemap/mrt_lines.geojson": mrt_layer(folder / "mrt-lines.geojson", "RouteName", "MultiLineString"),
        "basemap/mrt_stations.geojson": mrt_layer(folder / "mrt-stations.geojson", "NAME", "Point"),
    }.items():
        write_json(stage, path, data)
    for key, data in drill.items():
        write_json(stage, f"drill/{key}.json", data)

    different = [
        [station.id, station.name, station.official_area, station.polygon_area]
        for station in published
        if station.official_area != station.polygon_area or station.source_city != station.city
    ]
    cross_city = [
        {"id": station.id, "name": station.name, "source_city": station.source_city,
         "city": station.city, "district_id": station.district_id}
        for station in published if station.source_city != station.city
    ]
    metadata = {
        "schema_version": "1",
        "month": month,
        "generated_at": utc_now(),
        "time_resolution_minutes": 60 if coarse else 30,
        "slot_minutes": 30,
        "days": dict(zip(DAY_TYPES, day_counts, strict=True)),
        "holidays": [day.isoformat() for day, group in sorted(days.items()) if group],
        "rows": {"raw": cleaner.rows, "valid": aggregates.valid},
        "anomalies": dict(cleaner.anomalies),
        "alignment": cleaner.alignment(len(different)),
        "rules": {
            "same_station_short_sec": SHORT_SECONDS,
            "max_duration_min": max_duration_min,
            "filter_order": list(FILTERS),
            "timezone": "Asia/Taipei",
            "calendar": "DGPA_0_workday_2_holiday",
            "time_allocation": "uniform_split_within_hour" if coarse else "recorded_half_hour",
            "rounding": "nearest_tenth_half_even",
            "od_day_and_slot": "rent",
            "returns_outside_month": "exclude_return_event_only",
            "station_normalization": "NFKC; remove whitespace and YouBike2.0_ prefix; 台→臺",
            "station_tie_break": "TPE source before NTPC source, then ascending official sno",
            "station_placeholder": "each ASCII ? matches one codepoint; require three literal characters and exactly one official station",
            "district_assignment": "dual-city full-resolution covers; matching sarea, source city, then ascending TOWNCODE",
            "csv_processing": "zipfile/TextIOWrapper incremental CSV records; sparse OD counters per group and slot",
            "station_drill_top": TOP_DRILL,
        },
        "vectors": {
            **simplify,
            "coordinate_decimals": COORDINATE_DECIMALS,
            "water_names": list(RIVER_NAMES),
            "water_tolerance_m": WATER_TOLERANCE_M,
            "water_clip_buffer_m": WATER_BUFFER_M,
            "mrt_tolerance_m": MRT_TOLERANCE_M,
            "district_scope": "TPE_and_NTPC",
        },
        "quality": {
            "published_stations": len(published),
            "official_catalog_with_district": len(stations),
            "catalog_rejected": rejected,
            "unmatched_top": cleaner.unmatched.most_common(20),
            "placeholder_matches": [[raw, name, count] for (raw, name), count in cleaner.alias_hits.most_common()],
            "district_mismatches": different,
            "cross_city_stations": cross_city,
            "returns_outside_month": cleaner.return_outside,
        },
        "profile": profile,
        "reversal": reversal(tide, published, flows, district_tide, districts),
        "sources": [sources[filename] for filename in sorted(sources)],
    }
    finalize_metadata(stage, metadata)
    return metadata


def publish(stage, out, metadata):
    out.mkdir(parents=True, exist_ok=True)
    with directory_lock(out):
        files = metadata["files"]
        for name in files:
            if name == "metadata.json":
                continue
            target = out / name
            target.parent.mkdir(parents=True, exist_ok=True)
            (stage / name).replace(target)
        for path in (out / "drill").glob("*.json"):
            if re.fullmatch(r"[0-9]{8}\.json", path.name) and f"drill/{path.name}" not in files:
                path.unlink()
        (stage / "metadata.json").replace(out / "metadata.json")


def write_report(directory, month, text):
    with TemporaryDirectory(prefix=".report-", dir=directory) as temp:
        path = Path(temp) / f"pipeline-report-{month}.md"
        path.write_text(text, encoding="utf-8")
        path.replace(directory / path.name)


def report_incomplete(error, month, sources):
    source = sources["trips.zip"]
    rows = [
        f"| {day} | {count:,} |"
        for day, count in sorted({**error.profile["rent_dates"], **dict.fromkeys(error.missing, 0)}.items())
    ]
    return "\n".join([
        f"# YouBike 2.0 資料管線報告（{month}，來源缺日）",
        "",
        f"掃描 {error.rows:,} 筆官方租借紀錄，缺借車日期為 " + "、".join(error.missing) + "。",
        "缺少完整月份覆蓋率，管線以失敗狀態結束；本次日均統計與靜態檔未發布。",
        "日期以租借紀錄的借車時間計算。租借索引與 data.taipei 指向同一份月份 ZIP。",
        "",
        "| 借車日期 | 原始筆數 |",
        "| --- | ---: |",
        *rows,
        "",
        f"來源：[臺北市公共自行車 2.0 租借紀錄](https://data.gov.tw/dataset/150635)，"
        f"[當月 ZIP]({source['url']})，下載時間 `{source['retrieved_at']}`，"
        f"SHA-256 `{source['sha256']}`。",
        "",
    ])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--month", default=DEFAULT_MONTH, type=target_month)
    parser.add_argument("--out", type=Path, default=Path("public/data"))
    parser.add_argument("--report-dir", type=Path, default=Path("reports"))
    parser.add_argument("--raw-dir", type=Path, default=Path("data/raw"))
    downloads = parser.add_mutually_exclusive_group()
    downloads.add_argument("--skip-download", action="store_true")
    downloads.add_argument("--refresh", action="store_true")
    parser.add_argument("--max-duration-min", type=int, default=240)
    args = parser.parse_args()
    if args.max_duration_min <= 0:
        parser.error("--max-duration-min 須為正數")

    folder = args.raw_dir / args.month
    if not args.skip_download:
        fetch_month(args.month, folder, args.refresh)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.report_dir.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=f".{args.out.name}-build-", dir=args.out.parent) as temp:
        stage = Path(temp)
        try:
            with directory_lock(folder, shared=True):
                sources = verify_snapshot(folder)
                metadata = build_files(stage, args.month, folder, sources, args.max_duration_min)
        except IncompleteMonth as error:
            write_report(args.report_dir, args.month, report_incomplete(error, args.month, sources))
            parser.exit(1, f"{error}\n")
        report = report_text(metadata)
        publish(stage, args.out, metadata)
    write_report(args.report_dir, args.month, report)
    print(json_text({"month": args.month, "rows": metadata["rows"], "alignment": metadata["alignment"],
                     "sizes": metadata["sizes"], "reversal": metadata["reversal"]["rate"]}), flush=True)


if __name__ == "__main__":
    main()
