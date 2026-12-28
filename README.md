# 大臺北 YouBike 2.0 潮汐地圖

> 本專案全程透過 [Harness Relay](https://harnessrelay.app/) 製作，從需求釐清、資料管線與前端開發，到整合驗收與發布設定。

- [線上預覽（GitHub Pages）](https://cyyeh.github.io/youbike/)
- [原始碼（GitHub）](https://github.com/cyyeh/youbike)

這是一張用臺北市官方歷史租借紀錄製作的互動地圖。透過雙北站點座標、行政區界、水系與捷運路網，可以觀察通勤時段的借還熱區與接駁潮汐。前端以 React、TypeScript、Vite 和 Canvas 2D 建置，預聚合資料、向量底圖、程式與樣式皆由同源靜態檔載入。

## 怎麼看地圖

- 用 **00:00–24:00** 時間軸播放或拖曳，或切換 **平日早尖峰（07:00–09:00）**、**平日晚尖峰（17:30–19:30）** 和 **平假日對照**。支援空白鍵播放或暫停，以及左右鍵逐格移動。
- 弧線從借車站指向還車站，顯示兩端的移動關係。紅色節點代表淨借出，藍色代表淨還入，節點大小代表淨差額。可以開關捷運站點及路線圖層。
- 點選或搜尋 YouBike 站點或行政區，查看主要來源與去向、借還差額及 24 小時趨勢。想看接駁反轉，可先選清江國小，再來回切換早晚尖峰，觀察它與捷運奇岩站之間的流向。

## 官方免金鑰資料

| 資料 | 維護機關與來源 |
| --- | --- |
| YouBike 2.0 去識別化逐筆租借紀錄 | 臺北市政府交通局 [租借紀錄資料集](https://data.gov.tw/dataset/150635) |
| 雙北 YouBike 2.0 站點座標 | [臺北市站點 JSON](https://tcgbusfs.blob.core.windows.net/dotapp/youbike/v2/youbike_immediate.json)、[新北市站點 JSON](https://data.ntpc.gov.tw/api/datasets/010e5b15-3823-4b20-b401-b1cf000550c5/json?page=0&size=1000) |
| 臺北捷運路線與車站 | 臺北市政府捷運工程局 [路網圖](https://data.taipei/api/dataset/afccd2ac-75b1-4362-9099-45983e332776/resource/1139b06e-8128-4a07-8148-f27f038bd8b4/download)、[車站點位圖](https://data.taipei/api/dataset/758e5ae0-e6ee-448b-81f5-316eb68a5ba7/resource/a63e3278-9d10-4916-9f24-e5a4d78afb31/download) |
| 行政區界與水系 | 國土測繪中心 [鄉鎮市區界線](https://data.gov.tw/dataset/7441)、經濟部水利署 [河川河道](https://data.gov.tw/dataset/25781) |
| 平日與假日分類 | 行政院人事行政總處 [政府行政機關辦公日曆表](https://data.gov.tw/dataset/14718) |

租借母體為臺北市發布的紀錄。新北站表用於對齊有出現在紀錄中的跨市端點。資料來源版本、下載時間、SHA-256 與政府資料開放授權條款第 1 版標註見 [metadata.json](public/data/metadata.json)。

## 發布資料與清洗口徑

發布月為 **2026-09**，涵蓋 20 個平日、10 個假日。掃描 6,914,555 筆，保留 6,882,481 筆，剔除 32,074 筆。2026-10 的原始 ZIP 缺 10 月 24 日借車資料，管線的完整日期檢查拒絕發布該月。詳見 [9 月建置報告](reports/pipeline-report-2026-09.md)與[10 月來源檢查](reports/pipeline-report-2026-10.md)。

- **站點對齊。** 先正規化前綴、空白、全半形及「台／臺」，再匹配雙北官方站表並以座標落點判定行政區。官方檔中的問號只在條件足以唯一識別站點時補齊。
- **對齊率。** 站名對齊率為 **98.564%**（3,020／3,064 個正規化獨立端點站名）。當月且時間可解析的 6,914,555 筆行程中，6,897,708 筆的借還兩端均有雙北座標與行政區，行程對齊率為 **99.756%**。
- **異常處理。** 依序剔除解析失敗、借車不在當月、任一端無雙北座標與行政區、騎乘時間無效、超過 240 分鐘，以及同站借還未滿 60 秒的紀錄。每筆僅計第一個剔除原因。原始資料無行程 ID，欄位完全相同的列依同一套規則處理。
- **時間與單位。** 借出與還入按各自事件時間統計，起訖按借車時間統計。原始時間只到整點，每小時均分為兩格，晚尖峰的半點邊界是推估值。趟次依日別取日均，淨值為借出減還入。

## 離線管線換月重跑

需要 Linux、Python 3.12 以上及 `curl`。以下以 2026-08 示範，把重建資料與報告寫入 `data/rebuild/`。

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt

month=2026-08
.venv/bin/python -m pipeline.fetch --month "$month" --raw-dir data/raw
.venv/bin/python -m pipeline.build --month "$month" --raw-dir data/raw --skip-download \
  --out "data/rebuild/$month" --report-dir data/rebuild/reports
.venv/bin/python -m pytest -q
```

將 `month` 改成官方索引已有的完整月份。首次下載與依賴安裝需要連網。下載後可使用經校驗的本地快取離線重建。前端建置使用版本控制內的 `public/data/`，首屏資料約 3.2 MB，站點明細依行政區分片並按需載入。更多參數與欄位定義見[管線說明](docs/pipeline.md)及[資料契約](docs/data-schema.md)。

## 前端建置與啟動

需要 Node.js 22.12 以上及 npm。

```sh
npm ci --include=dev
npm run typecheck
npm test
npm run build
npm run preview
```

本機建置預覽使用 `http://localhost:4173/`，開發模式可用 `npm run dev`。Harness Relay 預覽使用根目錄 [Dockerfile](Dockerfile)。`npm run build` 會自動執行嚴格 CSP 產物掃描。

GitHub Pages 的發布來源設為 **GitHub Actions**。[部署工作流程](.github/workflows/deploy-pages.yml)在 `main` 更新時執行檢查、建置並發布 `dist/`。Vite 使用 `base: './'`，瀏覽器以頁面位置解析 `data/`，產物可放在 `/youbike/` 子路徑。
