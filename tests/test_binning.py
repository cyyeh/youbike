import calendar
from datetime import date, datetime

from shapely.geometry import box

from pipeline.aggregate import Aggregates, half_trips, scaled
from pipeline.basemap import District
from pipeline.clean import Cleaner, read_calendar, slot
from pipeline.stations import Station


def test_all_48_bins_half_hour_boundaries_and_rounding():
    observed = [
        slot(datetime(2026, 10, 1, hour, minute))
        for hour in range(24) for minute in (0, 29, 30, 59)
    ]
    assert observed == [i for i in range(48) for _ in range(2)]
    assert half_trips([4, 0] * 24, True) == [4] * 48
    assert half_trips([1, 3] * 24, False) == [2, 6] * 24
    assert [scaled(value, 20) for value in (1, 2, 6, 10, 14)] == [0, 0, 2, 2, 4]


def test_official_calendar_holiday_and_working_weekend(tmp_path):
    path = tmp_path / "calendar.csv"
    rows = ["西元日期,星期,是否放假,備註"]
    for day in range(1, calendar.monthrange(2026, 10)[1] + 1):
        holiday = day == 9 or date(2026, 10, day).weekday() >= 5 and day != 3
        rows.append(f"202610{day:02d},一,{2 if holiday else 0},")
    path.write_text("\n".join(rows), encoding="utf-8-sig")
    days = read_calendar(path, "2026-10")
    assert days[date(2026, 10, 9)] == 1
    assert days[date(2026, 10, 3)] == 0
    assert len(days) == 31


def test_preset_weighting_return_day_totals_and_drill():
    dates = {date(2026, 10, 2): 0, date(2026, 10, 3): 1, date(2026, 10, 4): 1}
    state = Cleaner(dates, {"捷運甲": (0, False), "乙": (1, False)}, 240)
    aggregates = Aggregates(2)
    vocabulary = [
        ("2026-10-02 07:00:00", "乙", "2026-10-02 08:00:00", "捷運甲", "00:12:00"),
        ("2026-10-02 17:00:00", "捷運甲", "2026-10-02 17:00:00", "乙", "00:12:00"),
        ("2026-10-02 19:00:00", "捷運甲", "2026-10-02 20:00:00", "乙", "00:12:00"),
        ("2026-10-02 23:00:00", "捷運甲", "2026-10-03 00:00:00", "乙", "00:12:00"),
        ("2026-10-03 08:00:00", "乙", "2026-10-03 08:00:00", "乙", "00:12:00"),
    ]
    for row in vocabulary:
        aggregates.add(state.trip(row))

    stations = [
        Station("1", "捷運甲", "TPE", "A", 121.5, 25, "甲區", "甲區", "TPE"),
        Station("2", "乙", "NTPC", "B", 121.4, 25, "乙區", "乙區", "NTPC"),
    ]
    districts = [
        District("A", "甲區", "TPE", box(121.5, 24.9, 121.6, 25.1)),
        District("B", "乙區", "NTPC", box(121.4, 24.9, 121.5, 25.1)),
    ]
    active, tide, districts_tide, flows, districts_od, drill = aggregates.outputs(stations, districts, (1, 2), True)
    assert active == [0, 1]
    assert len(flows["by_slot"]["weekday"]) == 48
    assert flows["by_slot"]["weekday"][14] == flows["by_slot"]["weekday"][15] == [[1, 0, 5]]
    assert flows["presets"]["am_peak"] == [[1, 0, 10]]
    assert flows["presets"]["pm_peak"] == [[0, 1, 10]]
    assert flows["presets"]["holiday_all"] == []
    assert tide["holiday"]["return"][1][:2] == [2, 2]
    assert districts_tide["weekday"]["rent"][0][34:36] == [5, 5]
    assert districts_od["holiday_all"] == [[1, 1, 5]]
    assert drill["A"]["stations"]["0"]["am_peak"]["in"] == [[1, 10]]
    assert drill["B"]["stations"]["1"]["holiday_all"]["out"] == [[1, 5]]

    _, precise, _, exact_flows, _, _ = aggregates.outputs(stations, districts, (1, 2), False)
    assert precise["weekday"]["rent"][1][14:16] == [10, 0]
    assert exact_flows["presets"]["pm_peak"] == [[0, 1, 10]]

def test_arcs_use_published_indices_for_equal_weights_and_rounded_ties():
    aggregates = Aggregates(3)
    si = {0: 2, 1: 0, 2: 1}
    values = {1: 10, 5: 10, 7: 9}
    assert aggregates.arcs(values, 1, si, days=20) == [[0, 1, 2]]
    assert aggregates.arcs(values, 3, si, days=20) == [[0, 1, 2], [1, 0, 2], [2, 0, 2]]
