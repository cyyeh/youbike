# 離線資料管線實作計畫（架構師 → 資料管線工程師）

> 介面契約見 `docs/data-schema.md`（v1，產出與其不符時請改契約並在對話中說明）。
> 實作偏差記錄於 [管線說明](pipeline.md)。官方 2026-10 缺 10 月 24 日借車紀錄，交付月份改為 2026-09。

## 1. 資料來源端點（寫入 `pipeline/config.py`，動態解析，勿寫死檔名）
| 來源 | 端點 | 備註 |
|---|---|---|
| 租借紀錄月份索引 | `https://tcgbusfs.blob.core.windows.net/dotapp/youbike_second_ticket_opendata/YouBikeHis.csv` | 欄 `fileinfo`=「2026年10月」→ `fileURL`（zip，2026-10 約 144 MB，內含 `202610.csv`，UTF-8） |
| 租借 CSV 欄位 | `rent_time,rent_station,return_time,return_station,rent,bike_type,infodate` | **借/還時間皆截斷至整點**（實測樣本 100% 為 `HH:00:00`）；`rent`=騎乘時長 `HH:MM:SS`；站名無代碼、無「YouBike2.0_」前綴 |
| 臺北站點 | `https://tcgbusfs.blob.core.windows.net/dotapp/youbike/v2/youbike_immediate.json` | `sno,sna,sarea,latitude,longitude` |
| 新北站點 | `https://data.ntpc.gov.tw/api/datasets/010e5b15-3823-4b20-b401-b1cf000550c5/json?page={n}&size=1000` | 分頁至空陣列；`lat,lng` 為字串 |
| 捷運路線 | `https://data.taipei/api/dataset/afccd2ac-75b1-4362-9099-45983e332776/resource/1139b06e-8128-4a07-8148-f27f038bd8b4/download` | GeoJSON **EPSG:3826**，17 條 MultiLineString，`RouteName` |
| 捷運車站 | `https://data.taipei/api/dataset/758e5ae0-e6ee-448b-81f5-316eb68a5ba7/resource/a63e3278-9d10-4916-9f24-e5a4d78afb31/download` | GeoJSON **EPSG:3826**，124 點，`NAME` |
| 行政區界 | data.gov.tw 資料集 7441 API：`https://data.gov.tw/api/v2/rest/dataset/7441` → `distribution[].resourceDownloadUrl`（TGOS SHP zip，約 13 MB） | 篩 `COUNTYNAME ∈ {臺北市,新北市}`，`TOWNCODE` 作 `district_id` |
| 國定假日 | data.gov.tw 資料集 14718 API → 取「{民國年}年中華民國政府行政機關辦公日曆表」（非 Google 版）CSV | UTF-8 BOM；第 3 欄 `2`=放假、`0`=上班 |
| 水系 | 經濟部水利署 [河川河道](https://data.gov.tw/dataset/25781) | 透過官方 JSON 索引取得 SHP，保留淡水河、基隆河、新店溪、大漢溪及景美溪 |

## 2. 目錄結構
```
pipeline/            config.py fetch.py stations.py clean.py aggregate.py basemap.py build.py
tests/               fixtures/(迷你 CSV、站點 JSON) test_stations.py test_filters.py test_binning.py
docs/                data-schema.md  pipeline.md(使用說明)  pipeline-plan.md(本檔)
public/data/         契約檔（入庫）
reports/             pipeline-report-YYYY-MM.md（入庫）
data/raw/YYYY-MM/    原始快取（.gitignore）
requirements.txt     pyproj shapely pyshp pytest（.venv 加入 .gitignore；不需 Node）
```
CLI：`python -m pipeline.build --month 2026-10 --out public/data [--raw-dir data/raw] [--skip-download] [--max-duration-min 240]`

## 3. 清洗與對齊規格
- 以 `zipfile` 串流逐列讀取，不解壓到磁碟；記憶體 < 2 GB。
- 站名正規化：NFKC、去「YouBike2.0_」前綴、去空白、全半形括號統一。臺北優先、再新北；同名跨市→取臺北並計 `ambiguous_name`。
- 剔除規則（依序，每筆只計第一個命中）：`parse_error` → `out_of_month`（rent_time 不在目標月）→ `unmatched_station`（借或還站無雙北座標）→ `invalid_duration`（缺值、≤0、還車整點早於借車整點）→ `too_long`（> max-duration-min）→ `same_station_short`（同站且 < 60 秒）。
- 站點→行政區：point-in-polygon 指派 `district_id`；與官方 `sarea` 不一致數寫入報告。
- 對齊率：站點數基準與筆數基準兩種；報告列出未對齊站名 Top 20（含筆數）。

## 4. 分箱與聚合
- 48 格（slot = 分鐘/30）。來源僅整點精度 → 每筆的整點計數**均分**至 `2h`、`2h+1` 兩格各 0.5，於 metadata 標 `time_resolution_minutes: 60`。
- 日別：依 DGPA 日曆，放假=holiday，上班=weekday（含補班日）。借出依 rent 日期與時段，還入依 return 日期與時段。
- 日均 = 總量 / 該日別天數（2026-10：weekday 20 天、holiday 11 天）。
- 預設區間：`am_peak` 平日 slot 14–17、`pm_peak` 平日 slot 35–38、`weekday_all`、`holiday_all`。

## 5. 驗收條件
1. `pytest` 全過（對齊、各剔除規則、均分分箱、日別判定、尖峰格加總）。
2. 掃描官方 2026-10 全量並驗證完整性。來源缺日時拒絕發布，另以最近完整月份建置（本次以 `--month 2026-09` 完成下載、解析與輸出）。
3. metadata.json 與報告含：月份、原始/有效筆數、各規則剔除數、雙北站點對齊率（站/筆）、來源 URL+取得時間+sha256、各日別天數。
4. 潮汐反轉（2026-12-28 架構師修訂。原本的「捷運站淨值反號 ≥ 60%」會受調度補車影響：捷運站整天都是淨借出，所以這一項只列入報告、不阻擋）。以下三項都要達標：
   - (a) 臺北市行政區 `am_peak` 與 `pm_peak` 淨值反號 ≥ 2/3。
   - (b) `am_peak` 前 100 組 O-D 中，≥ 80% 在 `pm_peak` 有反向流。
   - (c) 平日最繁忙 30 個捷運站中，≥ 70% 的 `am_net > pm_net`（早晨淨借出較強）。
   - 2026-09 實測：(a) 9/12、(b) 87/100、(c) 23/30；原始指標為 9/30。
5. 體積：初始載入檔（metadata+stations+flows+tide+districts+basemap/*）合計 ≤ 4 MB；每個 drill 分片 ≤ 400 KB。
6. 所有 `stations[].district_id` 皆存在於 `basemap/districts.geojson`；輸出無任何外部 URL 依賴。
