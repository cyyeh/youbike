from datetime import date
import re

DEFAULT_MONTH = "2026-09"
DATA_GOV = "https://data.gov.tw/api/v2/rest/dataset/"
TRIP_INDEX = (
    "https://tcgbusfs.blob.core.windows.net/dotapp/"
    "youbike_second_ticket_opendata/YouBikeHis.csv"
)
TPE_STATIONS = "https://tcgbusfs.blob.core.windows.net/dotapp/youbike/v2/youbike_immediate.json"
NTPC_STATIONS = (
    "https://data.ntpc.gov.tw/api/datasets/010e5b15-3823-4b20-b401-b1cf000550c5/json"
)
MRT_LINES = (
    "https://data.taipei/api/dataset/afccd2ac-75b1-4362-9099-45983e332776/"
    "resource/1139b06e-8128-4a07-8148-f27f038bd8b4/download"
)
MRT_STATIONS = (
    "https://data.taipei/api/dataset/758e5ae0-e6ee-448b-81f5-316eb68a5ba7/"
    "resource/a63e3278-9d10-4916-9f24-e5a4d78afb31/download"
)
LICENSE = "政府資料開放授權條款-第1版"
DAY_TYPES = ("weekday", "holiday")
PRESETS = {
    "am_peak": (0, 14, 18),
    "pm_peak": (0, 35, 39),
    "weekday_all": (0, 0, 48),
    "holiday_all": (1, 0, 48),
}
TOP_SLOT = 300
TOP_PRESET = 500
TOP_DRILL = 10
SHORT_SECONDS = 60


def target_month(value):
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}", value):
        raise ValueError("月份格式須為 YYYY-MM")
    date.fromisoformat(f"{value}-01")
    return value
