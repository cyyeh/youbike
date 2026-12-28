# YouBike 2.0 潮汐資料格式契約（v1）

所有檔案都在 `public/data/`，使用無縮排 UTF-8 JSON，前端可由相對路徑 `data/…` 載入。每次建置重新分配索引，所有檔案須來自同一次建置。

## 全域約定

| 項目 | 約定 |
| --- | --- |
| 座標 | WGS84，`[lon, lat]`，最多小數五位 |
| 時段 | `slot` 為 0–47 的整數，當地時間午夜起每 30 分鐘一格，區間含起點、排除終點 |
| 時間精度 | 官方記錄只有整點時，計數均分至該小時兩格，`metadata.time_resolution_minutes = 60`。提供更細時間的月份直接按記載時間分箱，此欄為 30 |
| 日別 `day_type` | `weekday` 為 DGPA 上班日（含補班），`holiday` 為 DGPA 放假日（含休息的週末、國定假日與補假） |
| 數值 | 日均趟次 ×10 的非負整數，`v / 10` 為每日平均趟數。淨值可正可負。 |
| 日均分母 | 使用目標月該日別的行事曆天數，包括無騎乘的格。採最接近的整數，同距取偶數。各預設區間在捨入前加總，直接相加單格輸出可能有尾差。 |
| 淨值 | `net = rent − return`。正數代表淨借出，負數代表淨還入。 |
| 時間歸屬 | O-D 依借車日別與時段。站點／行政區潮汐的借出及還入各用其事件日期與時間。本月借、下月還的行程保留借出及 O-D，還車事件不列入本月。 |
| 站點索引 | `si` 為 `stations.rows` 的零基整數索引，`id` 為官方站點 `sno` 字串 |
| 行政區索引 | `di` 為 `districts.ids` 的零基整數索引，`district_id` 為內政部 `TOWNCODE` 字串，如 `63000010` |
| 預設區間 | `am_peak` 平日 07:00–09:00、slot 14–17。`pm_peak` 平日 17:30–19:30、slot 35–38。`weekday_all` 平日全天。`holiday_all` 假日全天。 |

## 靜態檔

| 檔案 | 結構與欄位 |
| --- | --- |
| `stations.json` | `{fields, rows}`。固定欄位依序為 `id, name, city, district_id, lon, lat, is_mrt`，其中前四項是字串，`city` 為站點所落行政區的 `TPE` 或 `NTPC`，座標為數值，`is_mrt` 為站名含「捷運」時的 1，否則為 0。收錄當月有效行程的所有借還站點。 |
| `tide.json` | `{weekday:{rent, return}, holiday:{rent, return}}`。每種事件為按 `si` 排列的二維陣列，每站固定 48 格，無事件填 0。前端按區間加總各自的 `rent` 與 `return` 取得淨值。 |
| `flows.json` | `{by_slot:{weekday,holiday}, presets, top_n:{slot,preset}}`。`by_slot[day_type][slot]` 與 `presets[preset]` 是 `[o_si,d_si,v]` 陣列。以原始權重選取前列配對，原始權重相同時按發布後的起、迄站索引遞增選取。陣列按發布值 `v` 降序，同 `v` 按起、迄站索引遞增，排除同站及 `v = 0` 的配對。現行上限為單格 300 組、各預設區間 500 組。 |
| `districts.json` | `{ids,names,tide,od}`，`ids` 與 `names` 為對應的字串陣列。`tide` 同 `tide.json`，索引改用 `di`。`od[preset]` 為 `[o_di,d_di,v]` 陣列，含區內移動，省略顯示值為零的配對，按起區、迄區索引遞增。前端按選定區過濾後排序取前幾條。 |
| `drill/{district_id}.json` | `{district_id,stations}`，`stations` 以字串化的 `si` 為鍵。`stations[si][preset]` 含 `out:[[d_si,v],…]` 與 `in:[[o_si,v],…]`，各按原始權重取前 10 組，原始權重相同時按發布後的對端索引遞增選取。發布時按 `v` 降序，同 `v` 按對端索引遞增。含同站有效行程，省略顯示值為零的配對；夜間無配對時是空陣列。該區有有效行程站點時才產生分片。淨值與 24 小時走勢從 `tide.json` 計算。 |

以下各 GeoJSON 是 RFC 7946 `FeatureCollection`。所有 `properties` 欄位皆為字串。

| 檔案 | 幾何 | `properties` |
| --- | --- | --- |
| `basemap/districts.geojson` | Polygon 或 MultiPolygon | `district_id, name, city` |
| `basemap/water.geojson` | Polygon 或 MultiPolygon | `name` |
| `basemap/mrt_lines.geojson` | MultiLineString | `name` |
| `basemap/mrt_stations.geojson` | Point | `name` |

## `metadata.json`

| 欄位 | 型別與意義 |
| --- | --- |
| `schema_version, month, generated_at` | 字串，分別是 `"1"`、`YYYY-MM` 與 UTC ISO 8601 時間 |
| `time_resolution_minutes, slot_minutes` | 整數，來源分箱依據（60 或 30）與發佈格長（30） |
| `days, holidays` | `days` 為 `{weekday:int,holiday:int}`，`holidays` 為 DGPA 所有當月放假日的 `YYYY-MM-DD` 字串陣列 |
| `rows` | `{raw:int,valid:int}` |
| `anomalies` | 各鍵為非負整數。`parse_error, out_of_month, unmatched_station, invalid_duration, too_long, same_station_short` 依首次命中計入剔除。`ambiguous_name` 為同名選站的另計行程數。 |
| `alignment` | `station_rate, trip_rate` 為 0–1 比率。站名分母為 `matched_stations + unmatched_stations`，使用正規化後的來源站名去重。筆數分母 `trip_denominator` 為時間可解析且借車日期在本月的筆數，分子 `matched_trips` 為借、還均可對齊的筆數。其餘整數 `district_mismatch` 為發布站點中官方 `sarea` 或來源城市與空間歸屬不同的站數。 |
| `rules` | 整數 `same_station_short_sec, max_duration_min, station_drill_top`，字串陣列 `filter_order`，字串 `timezone, calendar, time_allocation, rounding, od_day_and_slot, returns_outside_month, station_normalization, station_tie_break, station_placeholder, district_assignment, csv_processing` |
| `vectors` | 整數 `coordinate_decimals, district_tolerance_m, water_tolerance_m, water_clip_buffer_m, mrt_tolerance_m`，字串 `district_simplify, district_scope` 及字串陣列 `water_names` |
| `quality` | 整數 `published_stations, official_catalog_with_district, returns_outside_month`，`catalog_rejected` 為 `{id,name,city,reason}` 字串物件陣列，`unmatched_top` 元素為 `[站名,端點數]`，`placeholder_matches` 元素為 `[來源站名,官方站名,端點數]`，`district_mismatches` 元素為 `[id, name, 官方 sarea, 空間區名]`，包含來源城市不符的站點。`cross_city_stations` 是跨界站的 `{id,name,source_city,city,district_id}` 字串物件陣列 |
| `profile` | `csv_members,columns` 為字串陣列。`null_values,bike_types,infodates,rent_dates,duration_seconds` 為字串到非負整數的物件，依序存空字串計數、車種次數、原始資料日期次數、可解析當月借車日期次數、有效秒數的分位。`sample_exact_duplicate_rows,duplicate_sample_rows,off_hour_rows` 為整數。分位的鍵為 `min,p05,median,p95,max`。 |
| `reversal` | 整數 `sample_size,reversed`，數值 `rate,target_rate`，呈現原捷運周邊站反號指標與歷史門檻。新增 `district_reversed,od_reverse_rate,mrt_am_gt_pm`，每項為 `{count:int,total:int,rate:number,threshold:number}`，定義見下。站點例子 `station_examples` 元素為 `{si,name,am_net,pm_net}`，O-D 例子 `od_examples` 元素為 `{am_origin_si,am_dest_si,am_origin,am_dest,am_flow,pm_reverse_flow}`。站名為字串，其餘例子欄位為整數。 |
| `sources` | 元素為 `{name,url,retrieved_at,sha256,license}` 的陣列，各欄位為字串。URL 用於來源追溯。 |
| `files` | 輸出相對路徑到檔案實際 bytes 的對照，包含 `metadata.json` 本身 |
| `sizes` | `{initial_bytes:int,largest_drill_bytes:int}`。前者為 `files` 中除 `drill/` 以外檔案的實際 bytes 總和。 |

三項現行反轉指標都以發布的日均資料重算，達標條件為 `rate >= threshold`。

| 指標 | 母體與分子 | 門檻 |
| --- | --- | --- |
| `district_reversed` | 臺北市行政區中，平日早晚尖峰 `net` 正負號相反的區數 | 2/3 |
| `od_reverse_rate` | `flows.presets.am_peak` 前 100 組（不足取全）中，反向配對也出現在 `flows.presets.pm_peak` 的組數 | 80% |
| `mrt_am_gt_pm` | 依平日全天借還總量排序的前 30 個 `is_mrt = 1` 站（不足取全，同量按 `si`），其中 `am_net > pm_net` 的站數 | 70% |

新增欄位維持 v1 可讀，欄位刪除或既有型別／語意變更須升版。
