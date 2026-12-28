"""Fetch and checksum the public source snapshot for a target month."""

import argparse
from contextlib import contextmanager
import csv
from datetime import datetime, timezone
import fcntl
from hashlib import file_digest
import json
import os
from pathlib import Path
from subprocess import run
from tempfile import NamedTemporaryFile, TemporaryDirectory
from urllib.parse import quote

from .config import (
    DATA_GOV, DEFAULT_MONTH, LICENSE, MRT_LINES, MRT_STATIONS, NTPC_STATIONS,
    TPE_STATIONS, TRIP_INDEX, target_month,
)


def utc_now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def json_text(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def sha256(path):
    with path.open("rb") as stream:
        return file_digest(stream, "sha256").hexdigest()


@contextmanager
def directory_lock(directory, *, shared=False):
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(fd, fcntl.LOCK_SH if shared else fcntl.LOCK_EX)
        yield
    finally:
        os.close(fd)


def snapshot_records(folder):
    return json.loads((folder / "sources.json").read_text(encoding="utf-8"))


def verify_snapshot(folder):
    records = snapshot_records(folder)
    for filename, source in records.items():
        path = folder / filename
        if not path.is_file() or sha256(path) != source["sha256"]:
            raise ValueError(f"快取缺檔或校驗不符：{path}")
    return records


class Snapshot:
    def __init__(self, folder, refresh=False):
        self.folder = folder
        self.folder.mkdir(parents=True, exist_ok=True)
        self.records = snapshot_records(folder) if (folder / "sources.json").exists() else {}
        self.refresh = refresh

    def fetch(self, filename, name, url):
        path = self.folder / filename
        source = self.records.get(filename)
        if (
            not self.refresh and source and source["url"] == url
            and path.is_file() and sha256(path) == source["sha256"]
        ):
            return path

        print(f"下載 {name}", flush=True)
        with TemporaryDirectory(dir=self.folder, prefix=".download-") as temp:
            download_path = Path(temp) / filename
            # curl requests the same public endpoints as browsers. The catalog
            # rejects Python's default urllib user agent.
            run(
                ["curl", "--fail", "--silent", "--show-error", "--location",
                 "--retry", "2", "--connect-timeout", "15", "--max-time", "180",
                 "--proto", "=https", "--proto-redir", "=https", "--globoff",
                 "--output", str(download_path), quote(url, safe=":/?=&%+(),;@#")],
                check=True,
            )
            download_path.replace(path)
        self.records[filename] = {
            "name": name,
            "url": url,
            "retrieved_at": utc_now(),
            "sha256": sha256(path),
            "license": LICENSE,
        }
        with NamedTemporaryFile(
            dir=self.folder, mode="w", encoding="utf-8", prefix=".sources-", delete=False,
        ) as temp:
            temp.write(json_text(self.records))
        Path(temp.name).replace(self.folder / "sources.json")
        return path

    def distributions(self, dataset):
        path = self.fetch(f"catalog-{dataset}.json", f"資料集 {dataset} 索引", DATA_GOV + str(dataset))
        return load_json(path)["result"]["distribution"]


def load_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def resource_url(entries, predicate, label):
    matches = [row["resourceDownloadUrl"] for row in entries if predicate(row)]
    if len(matches) != 1:
        raise ValueError(f"{label}應有一個官方資源，找到 {len(matches)} 個")
    return matches[0]


def fetch_month(month, folder, refresh=False):
    folder.mkdir(parents=True, exist_ok=True)
    with directory_lock(folder):
        return fetch_sources(month, Snapshot(folder, refresh))


def fetch_sources(month, snapshot):
    year, number = map(int, month.split("-"))
    index = snapshot.fetch("trip-index.csv", "臺北 YouBike 2.0 租借資料月份索引", TRIP_INDEX)
    with index.open(encoding="utf-8-sig", newline="") as stream:
        rows = csv.DictReader(stream)
        matches = {row["fileURL"] for row in rows if row["fileinfo"].strip() == f"{year}年{number}月"}
    if len(matches) != 1:
        raise ValueError(f"官方索引中 {month} 的租借資料 ZIP 數量為 {len(matches)}，預期 1")
    snapshot.fetch("trips.zip", f"臺北 YouBike 2.0 租借紀錄 {month}", matches.pop())

    calendar_title = f"{year - 1911}年中華民國政府行政機關辦公日曆表"
    calendar = resource_url(
        snapshot.distributions(14718),
        lambda row: row["resourceFormat"] == "CSV" and row["resourceDescription"] == calendar_title,
        calendar_title,
    )
    snapshot.fetch("calendar.csv", calendar_title, calendar)
    district = resource_url(
        snapshot.distributions(7441), lambda row: row["resourceFormat"] == "SHP", "行政區界",
    )
    snapshot.fetch("districts.zip", "國土測繪中心鄉鎮市區界線", district)

    water = resource_url(
        snapshot.distributions(25781), lambda row: row["resourceFormat"] == "JSON", "河川河道索引",
    )
    water_index = snapshot.fetch("water-index.json", "水利署河川河道資源索引", water)
    water_urls = {row["資源網址"] for row in load_json(water_index) if row["檔案格式"] == "SHP"}
    if len(water_urls) != 1:
        raise ValueError("水利署河川河道應有一個 SHP 資源")
    snapshot.fetch("water.zip", "經濟部水利署河川河道", water_urls.pop())
    snapshot.fetch("mrt-lines.geojson", "臺北捷運局路網圖", MRT_LINES)
    snapshot.fetch("mrt-stations.geojson", "臺北捷運局車站點位圖", MRT_STATIONS)
    snapshot.fetch("tpe-stations.json", "臺北市 YouBike 2.0 站點", TPE_STATIONS)

    seen = set()
    for page in range(100):
        path = snapshot.fetch(
            f"ntpc-stations-{page:02}.json", f"新北市 YouBike 2.0 站點第 {page + 1} 頁",
            f"{NTPC_STATIONS}?page={page}&size=1000",
        )
        rows = load_json(path)
        if not isinstance(rows, list):
            raise ValueError("新北市站點 API 回傳格式應為陣列")
        if not rows and seen:
            break
        if not rows:
            raise ValueError("新北市站點 API 第一頁為空")
        ids = {row["sno"] for row in rows}
        if seen & ids:
            raise ValueError("新北市站點 API 分頁發生重複站點，請以 --refresh 重取")
        seen.update(ids)
    else:
        raise ValueError("新北市站點 API 未在前 100 頁回傳結尾")
    return snapshot.records


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--month", default=DEFAULT_MONTH, type=target_month)
    parser.add_argument("--raw-dir", type=Path, default=Path("data/raw"))
    parser.add_argument("--refresh", action="store_true")
    args = parser.parse_args()
    fetch_month(args.month, args.raw_dir / args.month, args.refresh)


if __name__ == "__main__":
    main()
