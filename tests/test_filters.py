from datetime import date
from zipfile import ZipFile

import pytest

from pipeline.clean import FILTERS, Cleaner, duration_seconds, read_trips


def values(*, rent="2026-10-31 08:00:00", origin="甲", back="2026-10-31 08:00:00",
           dest="乙", duration="00:02:00"):
    return rent, origin, back, dest, duration


def cleaner():
    return Cleaner({date(2026, 10, 31): 1}, {"甲": (0, False), "乙": (1, True)}, 240)


@pytest.mark.parametrize(("row", "rule"), [
    (values(rent="2026-10-35 00:00:00", origin="不明", duration="-00:15:00"), "parse_error"),
    (values(rent="2026-11-01 08:00:00", origin="不明"), "out_of_month"),
    (values(origin="不明", duration="-00:15:00"), "unmatched_station"),
    (values(duration=""), "invalid_duration"),
    (values(duration="-00:00:01"), "invalid_duration"),
    (values(duration="00:00:00"), "invalid_duration"),
    (values(duration="00:00:60"), "invalid_duration"),
    (values(back="2026-10-31 07:00:00"), "invalid_duration"),
    (values(duration="04:00:01", dest="甲"), "too_long"),
    (values(duration="00:00:59", dest="甲"), "same_station_short"),
    (None, "parse_error"),
])
def test_first_matching_filter_is_exclusive(row, rule):
    state = cleaner()
    assert state.trip(row) is None
    assert {key: state.anomalies[key] for key in FILTERS if state.anomalies[key]} == {rule: 1}


def test_duration_edges_cross_midnight_and_alignment_denominator():
    state = cleaner()
    assert state.trip(values(dest="甲", duration="00:01:00")) == (0, 0, 1, 16, 1, 16)
    assert state.trip(values(duration="04:00:00")) == (0, 1, 1, 16, 1, 16)
    assert state.trip(values(rent="2026-10-31 23:00:00", back="2026-11-01 00:00:00")) == (0, 1, 1, 46, None, 0)
    assert state.trip(values(origin="不明", dest="不明")) is None
    assert state.trip(values(duration="0:01:02", dest="甲")) == (0, 0, 1, 16, 1, 16)
    assert state.return_outside == 1
    assert state.unmatched["不明"] == 2
    assert state.anomalies["ambiguous_name"] == 2
    alignment = state.alignment(0)
    assert alignment["matched_stations"] == 2
    assert alignment["unmatched_stations"] == 1
    assert alignment["trip_rate"] == 4 / 5
    assert duration_seconds("00:01:02") == 62


def test_streams_csv_bom_and_bad_row_without_loading_the_member(tmp_path):
    path = tmp_path / "trips.zip"
    trip = ",".join(values())
    with ZipFile(path, "w") as archive:
        archive.writestr(
            "202610.csv", "\ufeffrent_time,rent_station,return_time,return_station,rent\n"
            f"{trip}\nmissing,columns\n{trip}\n",
        )
    state = cleaner()
    valid = []
    profile = read_trips(path, valid.append, state)
    assert len(valid) == 2
    assert profile["sample_exact_duplicate_rows"] == 1
    assert profile["duplicate_sample_rows"] == 2
    assert profile["off_hour_rows"] == 0
    assert state.rows == 3
    assert state.anomalies["parse_error"] == 1


def test_missing_rental_day_rejects_month(tmp_path):
    from pipeline.clean import IncompleteMonth

    path = tmp_path / "trips.zip"
    with ZipFile(path, "w") as archive:
        archive.writestr(
            "202610.csv", "rent_time,rent_station,return_time,return_station,rent\n"
            + ",".join(values()) + "\n",
        )
    state = Cleaner(
        {date(2026, 10, 30): 0, date(2026, 10, 31): 1},
        {"甲": (0, False), "乙": (1, False)},
        240,
    )
    with pytest.raises(IncompleteMonth) as error:
        read_trips(path, [].append, state)
    assert error.value.missing == ["2026-10-30"]


@pytest.mark.parametrize("bike_type", [[], ["一般車"]])
def test_supports_historical_archives_without_column_headers(tmp_path, bike_type):
    path = tmp_path / "trips.zip"
    first_row = ",".join((*values(), *bike_type, "2026-10-31"))
    with ZipFile(path, "w") as archive:
        archive.writestr("202610.csv", "\ufeff" + first_row + "\n")
    state = cleaner()
    valid = []
    profile = read_trips(path, valid.append, state)
    assert len(valid) == 1
    assert profile["infodates"] == {"2026-10-31": 1}
    assert profile["bike_types"] == ({"一般車": 1} if bike_type else {})
