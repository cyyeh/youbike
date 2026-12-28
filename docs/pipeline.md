# YouBike 2.0 離線資料管線

發布月份為 **2026-09**。官方索引更新至 2026-10，該 ZIP 缺 10 月 24 日借車紀錄，管線以完整日期覆蓋檢查拒絕發布。對照 [9 月建置報告](../reports/pipeline-report-2026-09.md)及[10 月來源檢查](../reports/pipeline-report-2026-10.md)。

## 建置與重跑

使用 Linux、Python 3.12 以上及 `curl`。安裝依賴與第一次下載需連網，資料建置與前端讀取都可使用本地快取。

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m pipeline.build --month 2026-09 --out public/data
.venv/bin/python -m pytest -q
```

下載快取預設在 `data/raw/YYYY-MM/`，可透過 `--raw-dir` 更換父目錄。以 `--refresh` 重新抓取仍在更新中的官方資產。已下載的快取可獨立校驗與重跑。

```sh
.venv/bin/python -m pipeline.fetch --month 2026-09 --raw-dir data/raw
.venv/bin/python -m pipeline.build --month 2026-09 --raw-dir data/raw --skip-download \
  --out data/rebuild/2026-09 --report-dir data/rebuild/reports
```

替換 `--month` 為官方索引中的月份。更換 `--out` 可並存多組結果，`--report-dir` 預設為 `reports/`。同一路徑重建時，管線先在相鄰暫存目錄建好完整資料集，再發布 JSON 與 GeoJSON，最後替換 `metadata.json`。請在建置完成後使用整個輸出目錄。`--max-duration-min` 預設為 240 分鐘。索引缺月、來源無法讀取、校驗不符、租借日缺日或輸出超過體積預算時，命令回傳非零。原始 CSV ZIP、站點快取與雜湊索引留在本地，不隨 Git 或前端發布。

## 來源與清洗

- 租借資料從臺北市政府交通局的 ZIP 以 `zipfile` 和 UTF-8 串流逐列讀取。無標題列的舊檔按官方欄位順序辨識六欄與七欄版本。行程無唯一識別碼，報告只抽查前 50,000 筆完整欄位的自然重複，保留這些行程接受相同的清洗規則。原始騎乘時間採官方 `rent` 欄位，單位為秒。
- 當月且借、還時間可解析的紀錄用於對齊。名稱做 Unicode NFKC、去所有空白及 `YouBike2.0_` 前綴，並統一「台／臺」。同名以臺北站點表優先，其次官方 `sno` 升序。官方租借檔中的 `?` 可對應一個字元，至少要有三個原樣字元，且完整比對後僅一個市府站點候選，才接受對齊。歷史已撤站或改名而無官方站表座標時排除。
- 站點使用建置日保存的臺北、新北官方快照。新北以大小 1,000 分頁讀取到空頁。點落區採雙北原始行政區界與 `covers`，以涵蓋站點的多邊形決定發布城市與行政區。共界命中多區時，依 `sarea`、來源城市、`TOWNCODE` 擇一。`sarea` 也可能標示校區。跨界站保留，來源與空間歸屬的差異記在 `metadata.json`。
- 清洗順序為解析失敗、借車不在當月、任一站無雙北座標與行政區、騎乘時間無效（空缺、格式無效、零值或負數、還車早於借車）、超過時長上限、同站借還小於 60 秒。每筆只列第一個剔除原因。
- 使用 DGPA 行事曆的上班與放假分類，借出、還入各按其事件時間，O-D 按借車時間。查明來源整月整點化時，每小時各均分一半到兩格，然後以稀疏 O-D 計數及站點整數陣列聚合。跨月還車只保留本月借出與 O-D。
- 行政區從國土測繪中心 TGOS SHP 的全國行政區主圖層擷取雙北 41 區。原始行政區取 TWD97 經緯度，捷運與河川取 TWD97 TM2 121 分帶。行政區在公尺座標使用共界簡化，逐步選取確認所有發布點仍在對應區的最大候選容差（40、20、10、5、2、1、0 公尺）。最新數值以 metadata 為準。捷運線簡化容差為 10 公尺，車站只做投影轉換。水利署河川圖資保留淡水河、基隆河、新店溪、大漢溪、景美溪，裁切至雙北行政區聯集外擴 1 公里，再以 15 公尺簡化。所有輸出使用 WGS84，座標保留最多五位小數。
- 官方來源 URL、下載 UTC 時間、SHA-256、授權、各種異常、站名／筆數對齊率與逐檔位元組數都在 `metadata.json`。有關統計口徑及所有檔案可查 [資料契約](data-schema.md)。

授權與來源：[租借紀錄](https://data.gov.tw/dataset/150635)、[國土測繪中心行政區界](https://data.gov.tw/dataset/7441)、[水利署河川河道](https://data.gov.tw/dataset/25781)、[DGPA 辦公日曆](https://data.gov.tw/dataset/14718)。
