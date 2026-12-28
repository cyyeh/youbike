from collections import Counter
from heapq import nsmallest

from .config import DAY_TYPES, PRESETS, TOP_DRILL, TOP_PRESET, TOP_SLOT


def scaled(value, days):
    """Convert integer half-trips to tenths of daily trips, ties to even."""
    rounded, remainder = divmod(value * 5, days)
    return rounded + (2 * remainder > days or (2 * remainder == days and rounded % 2))


def half_trips(row, coarse):
    if not coarse:
        return [value * 2 for value in row]
    return [row[slot - slot % 2] for slot in range(48)]


def top_entries(items, limit, days, factor=1):
    best = nsmallest(limit, items, key=lambda item: (-item[1], item[0]))
    published = [(index, scaled(value * factor, days)) for index, value in best]
    return sorted(
        ((index, value) for index, value in published if value),
        key=lambda item: (-item[1], item[0]),
    )


class Aggregates:
    def __init__(self, size):
        self.size = size
        self.valid = 0
        self.active = set()
        self.rent = [[[0] * 48 for _ in range(size)] for _ in DAY_TYPES]
        self.returned = [[[0] * 48 for _ in range(size)] for _ in DAY_TYPES]
        self.od = [[Counter() for _ in range(48)] for _ in DAY_TYPES]

    def add(self, trip):
        origin, dest, group, slot, return_group, return_slot = trip
        self.valid += 1
        self.active.add(origin)
        self.active.add(dest)
        self.rent[group][origin][slot] += 1
        if return_group is not None:
            self.returned[return_group][dest][return_slot] += 1
        self.od[group][slot][origin * self.size + dest] += 1

    def outputs(self, stations, districts, days, coarse):
        active = sorted(self.active)
        si = {original: index for index, original in enumerate(active)}
        district_id = {district.id: index for index, district in enumerate(districts)}
        di = {original: district_id[stations[original].district_id] for original in active}
        tide, district_tide = self.tides(active, di, len(districts), days, coarse)
        flows, district_od, profiles = self.movements(stations, si, di, days, coarse)
        return active, tide, district_tide, flows, district_od, profiles

    def tides(self, active, di, district_count, days, coarse):
        tide = {}
        districts = {}
        for group, name in enumerate(DAY_TYPES):
            tide[name] = {}
            districts[name] = {}
            for event, counts in (("rent", self.rent[group]), ("return", self.returned[group])):
                district_counts = [[0] * 48 for _ in range(district_count)]
                tide[name][event] = []
                for original in active:
                    row = half_trips(counts[original], coarse)
                    tide[name][event].append([scaled(value, days[group]) for value in row])
                    district_row = district_counts[di[original]]
                    for slot, count in enumerate(row):
                        district_row[slot] += count
                districts[name][event] = [
                    [scaled(value, days[group]) for value in row] for row in district_counts
                ]
        return tide, districts

    def movements(self, stations, si, di, days, coarse):
        by_slot = {}
        for group, name in enumerate(DAY_TYPES):
            by_slot[name] = []
            for slot in range(0, 48, 2 if coarse else 1):
                counts = self.od[group][slot]
                rows = self.arcs(counts, TOP_SLOT, si, days[group], factor=1 if coarse else 2)
                by_slot[name].extend((rows, rows) if coarse else (rows,))

        presets = {}
        district_od = {}
        drill = {station.district_id: {} for station in (stations[i] for i in si)}
        for preset, (group, start, stop) in PRESETS.items():
            counts = Counter()
            for slot in range(start, stop):
                raw_slot = slot - slot % 2 if coarse else slot
                for pair, value in self.od[group][raw_slot].items():
                    counts[pair] += value if coarse else 2 * value
            presets[preset] = self.arcs(counts, TOP_PRESET, si, days[group])
            by_district = Counter()
            origins = {index: [] for index in si}
            destinations = {index: [] for index in si}
            for key, count in counts.items():
                origin, dest = divmod(key, self.size)
                by_district[(di[origin], di[dest])] += count
                if scaled(count, days[group]):
                    origins[origin].append((si[dest], count))
                    destinations[dest].append((si[origin], count))
            district_od[preset] = [
                [origin, dest, scaled(count, days[group])]
                for (origin, dest), count in sorted(by_district.items())
                if scaled(count, days[group])
            ]
            for index, out in origins.items():
                entry = drill[stations[index].district_id].setdefault(str(si[index]), {})
                entry[preset] = {
                    direction: [
                        [neighbor, value] for neighbor, value in top_entries(items, TOP_DRILL, days[group])
                    ]
                    for direction, items in (("out", out), ("in", destinations[index]))
                }
        return (
            {"by_slot": by_slot, "presets": presets, "top_n": {"slot": TOP_SLOT, "preset": TOP_PRESET}},
            district_od,
            {key: {"district_id": key, "stations": rows} for key, rows in drill.items()},
        )

    def arcs(self, counts, limit, si, days, factor=1):
        pairs = ((divmod(key, self.size), value) for key, value in counts.items())
        nonself = (
            ((si[origin], si[dest]), value)
            for (origin, dest), value in pairs if origin != dest
        )
        return [[origin, dest, value] for (origin, dest), value in top_entries(nonself, limit, days, factor)]
