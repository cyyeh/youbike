import calendar
from collections import Counter
import csv
from datetime import datetime
from functools import lru_cache
from io import TextIOWrapper
from itertools import chain
from pathlib import PurePosixPath
from zipfile import ZipFile

from .config import SHORT_SECONDS
from .stations import normalize, resolve_station

REQUIRED_FIELDS = ("rent_time", "rent_station", "return_time", "return_station", "rent")
FILTERS = ("parse_error", "out_of_month", "unmatched_station", "invalid_duration", "too_long", "same_station_short")
DUPLICATE_SAMPLE_LIMIT = 50_000


def read_calendar(path, month):
    year, number = map(int, month.split("-"))
    days = {}
    with path.open(encoding="utf-8-sig", newline="") as stream:
        for row in csv.DictReader(stream):
            value = row["西元日期"].strip().replace("-", "").replace("/", "")
            day = datetime.strptime(value, "%Y%m%d").date()
            if (day.year, day.month) != (year, number):
                continue
            flag = row["是否放假"].strip()
            if flag not in {"0", "2"} or day in days:
                raise ValueError(f"DGPA 日曆分類有誤或日期重複：{day}")
            days[day] = int(flag == "2")
    if len(days) != calendar.monthrange(year, number)[1]:
        raise ValueError(f"DGPA 日曆未涵蓋完整月份：{month}")
    return days


@lru_cache(maxsize=16_384)
def parse_timestamp(value):
    try:
        result = datetime.fromisoformat(value)
        if len(value) < 16 or value[10] not in {" ", "T"} or result.tzinfo is not None:
            return None
        return result
    except ValueError:
        return None


@lru_cache(maxsize=32_768)
def duration_seconds(value):
    hours, delimiter, rest = value.partition(":")
    minutes, _, seconds = rest.partition(":")
    if not delimiter or not (hours.isdecimal() and minutes.isdecimal() and seconds.isdecimal()):
        return None
    if len(hours) > 6 or len(minutes) != 2 or len(seconds) != 2:
        return None
    hours, minutes, seconds = int(hours), int(minutes), int(seconds)
    if minutes >= 60 or seconds >= 60:
        return None
    return hours * 3_600 + minutes * 60 + seconds


class IncompleteMonth(ValueError):
    def __init__(self, missing, profile):
        self.missing = missing
        self.profile = profile
        super().__init__(f"租借資料未涵蓋完整月份，缺借車日期：{missing}")


class Cleaner:
    def __init__(self, days, matches, max_duration_min):
        self.days = days
        self.matches = matches
        self.max_seconds = max_duration_min * 60
        self.rows = 0
        self.anomalies = Counter(dict.fromkeys((*FILTERS, "ambiguous_name"), 0))
        self.raw_dates = Counter()
        self.unmatched = Counter()
        self.matched = set()
        self.alias_hits = Counter()
        self.lookup = lru_cache(maxsize=8_192)(lambda name: resolve_station(name, self.matches))
        self.aligned_rows = 0
        self.in_scope_rows = 0
        self.return_outside = 0
        self.off_hour = 0
        self.duration_counts = Counter()

    def trip(self, values):
        self.rows += 1
        error, trip = self.classify(values) if values is not None else ("parse_error", None)
        if error:
            self.anomalies[error] += 1
        return trip

    def classify(self, values):
        rent, rent_name, back, back_name, duration = values
        rent = parse_timestamp(rent)
        back = parse_timestamp(back)
        if rent is None or back is None:
            return "parse_error", None
        rent_date, back_date = rent.date(), back.date()
        if rent_date not in self.days:
            return "out_of_month", None

        self.in_scope_rows += 1
        self.raw_dates[rent_date] += 1
        self.off_hour += bool(rent.minute or rent.second or rent.microsecond or back.minute or back.second or back.microsecond)
        rent_name, back_name = normalize(rent_name), normalize(back_name)
        origin, origin_ambiguous, origin_alias = self.lookup(rent_name)
        dest, dest_ambiguous, dest_alias = self.lookup(back_name)
        if origin_alias:
            self.alias_hits[rent_name, origin_alias] += 1
        if dest_alias:
            self.alias_hits[back_name, dest_alias] += 1
        if origin is None:
            self.unmatched[rent_name] += 1
        else:
            self.matched.add(rent_name)
        if dest is None:
            self.unmatched[back_name] += 1
        else:
            self.matched.add(back_name)
        self.anomalies["ambiguous_name"] += origin_ambiguous or dest_ambiguous
        if origin is None or dest is None:
            return "unmatched_station", None

        self.aligned_rows += 1
        seconds = duration_seconds(duration)
        if not seconds or back < rent:
            return "invalid_duration", None
        self.duration_counts[seconds] += 1
        if seconds > self.max_seconds:
            return "too_long", None
        if origin == dest and seconds < SHORT_SECONDS:
            return "same_station_short", None
        return_group = self.days.get(back_date)
        if return_group is None:
            self.return_outside += 1
        return None, (origin, dest, self.days[rent_date], slot(rent), return_group, slot(back))

    def alignment(self, district_mismatch):
        unmatched_stations = len(self.unmatched)
        return {
            "station_rate": len(self.matched) / (len(self.matched) + unmatched_stations) if self.in_scope_rows else 0,
            "trip_rate": self.aligned_rows / self.in_scope_rows if self.in_scope_rows else 0,
            "matched_stations": len(self.matched),
            "unmatched_stations": unmatched_stations,
            "district_mismatch": district_mismatch,
            "trip_denominator": self.in_scope_rows,
            "matched_trips": self.aligned_rows,
        }


def slot(timestamp):
    return 2 * timestamp.hour + timestamp.minute // 30


def quantiles(counts):
    total = sum(counts.values())
    if total == 0:
        return {}
    thresholds = [(round((total - 1) * fraction) + 1, key) for key, fraction in (
        ("min", 0), ("p05", 0.05), ("median", 0.5), ("p95", 0.95), ("max", 1),
    )]
    result = {}
    running = 0
    for value, count in sorted(counts.items()):
        running += count
        while thresholds and running >= thresholds[0][0]:
            _, key = thresholds.pop(0)
            result[key] = value
    return result


def read_trips(path, consume, cleaner):
    nulls = Counter()
    bike_types = Counter()
    infodates = Counter()
    all_columns = set()
    sample = set()
    duplicate_rows = sample_rows = 0
    with ZipFile(path) as archive:
        files = sorted(
            name for name in archive.namelist()
            if PurePosixPath(name).suffix.lower() == ".csv"
            and "__MACOSX" not in PurePosixPath(name).parts
        )
        if not files:
            raise ValueError("租借紀錄 ZIP 缺少 CSV")
        for filename in files:
            with archive.open(filename) as member, TextIOWrapper(member, encoding="utf-8-sig", newline="") as stream:
                reader = csv.reader(stream, strict=True)
                first = next(reader, [])
                fields = [name.strip() for name in first]
                if (
                    len(first) in {6, 7}
                    and parse_timestamp(first[0]) is not None
                    and parse_timestamp(first[2]) is not None
                ):
                    # The publisher documents these positions. Some historical
                    # archives start with data rather than a header.
                    optional = ["bike_type"] if len(first) == 7 else []
                    fields = [*REQUIRED_FIELDS, *optional, "infodate"]
                    reader = chain((first,), reader)
                if len(fields) != len(set(fields)) or not set(REQUIRED_FIELDS) <= set(fields):
                    raise ValueError(f"{filename} 欄位不符：{fields}")
                all_columns.update(fields)
                columns = [fields.index(field) for field in REQUIRED_FIELDS]
                bike_type = fields.index("bike_type") if "bike_type" in fields else None
                infodate = fields.index("infodate") if "infodate" in fields else None
                for line in reader:
                    if len(line) != len(fields):
                        cleaner.trip(None)
                        continue
                    nulls.update(fields[i] for i, cell in enumerate(line) if not cell)
                    if bike_type is not None:
                        bike_types[line[bike_type]] += 1
                    if infodate is not None:
                        infodates[line[infodate]] += 1
                    if sample_rows < DUPLICATE_SAMPLE_LIMIT:
                        row = tuple(line)
                        duplicate_rows += row in sample
                        sample.add(row)
                        sample_rows += 1
                    trip = cleaner.trip([line[i] for i in columns])
                    if trip is not None:
                        consume(trip)
    profile = {
        "csv_members": files,
        "columns": sorted(all_columns),
        "null_values": {field: nulls[field] for field in sorted(all_columns)},
        "bike_types": dict(bike_types),
        "infodates": dict(sorted(infodates.items())),
        "rent_dates": {day.isoformat(): count for day, count in sorted(cleaner.raw_dates.items())},
        "sample_exact_duplicate_rows": duplicate_rows,
        "duplicate_sample_rows": sample_rows,
        "off_hour_rows": cleaner.off_hour,
        "duration_seconds": quantiles(cleaner.duration_counts),
    }
    if set(cleaner.days) != set(cleaner.raw_dates):
        missing = sorted(day.isoformat() for day in cleaner.days.keys() - cleaner.raw_dates.keys())
        raise IncompleteMonth(missing, profile)
    return profile
