# 整合驗收 第 2 輪：複驗（2026-12-28）

第 1 輪的 F1–F9 都已修正並通過複驗。所有驗收標準在本機與 Harness Relay 實機預覽中都是零錯誤。

## 複驗指令與結果
- `npm ci --include=dev`、`npm run typecheck`、`npm test`（18 項）、`npm run build`：都以代碼 0 結束。postbuild `check-dist.mjs` 回報 CSP asset scan passed（3 個 HTML／JS／CSS 檔）。JS 266.94 kB（gzip 90.51 kB），CSS 20.93 kB（gzip 5.50 kB）。
- Relay `preview_verify`（Dockerfile，快照 `25d316e5…`）：1280×800 與 320×700 都是 ok=true、HTTP 200。consoleErrors 和 failedRequests 都是空的，4 個 canvas 都有畫面，blankPage=false。
- 本機嚴格 CSP 互動測試（`default-src 'none'`，不允許 unsafe-inline）在 1280 與 320 寬度跑完以下互動，Console 錯誤、CSP 違規和請求失敗都是 0：三種模式、播放（07:00→08:30）、拖曳到 18:00、←→ 與空白鍵、捷運圖層開關、清江國小鑽取（早尖峰 +28.8，晚尖峰 −24.5）、萬華區鑽取、直接點地圖。
- 在 320×700、320×568、768、1024、1280、1440 寬度，`scrollWidth` 都等於視窗寬度，也沒有小於 11px 的文字。

## F1–F9 複驗
| # | 結果 | 證據 |
|---|---|---|
| F1 README | 通過 | 根目錄 `README.md` 涵蓋：Harness Relay 製作標註、線上預覽與原始碼連結、地圖操作、免金鑰官方來源、2026-09 清洗規則與對齊率（98.564%／99.756%）、把換月結果寫到 `data/rebuild/` 的指令、前端建置與 Pages 發布。 |
| F2 手機抽屜遮擋 | 通過 | 320×700 與 320×568 選取站點或行政區後，目標都在抽屜上方的可見地圖區（320×568 地圖 y 106–256，抽屜從 256 開始）。 |
| F3 Y 軸刻度裁切 | 通過 | 對照圖的刻度顯示為「1.2萬」「5868.4」，桌面與 320px 都完整。 |
| F4 圖例尺寸 | 通過 | 圖例樣本依尺度產生，早尖峰 6／11.9／23.8，晚尖峰 3.3／6.5／13。 |
| F5 全天時間軸 | 通過 | 平假日對照時整條軌道高亮，與 00:00–24:00 標籤一致。 |
| F6 全區弧線 | 通過 | 全區縮放時，前 12 條主要流向加粗並以白色顯示。 |
| F7 標籤 | 通過 | 同站不同出口合併成一個標籤（捷運公館站、捷運北投站），標籤也避開縮放鈕。 |
| F8 1024px | 通過 | 1024×700 改為單欄，地圖寬 1024px。 |
| F9 時間軸色帶 | 通過 | 時間軸下方有「早尖峰／晚尖峰」文字圖例。 |

## 不阻擋的觀察
- 在 320×568 開啟鑽取抽屜時，地圖可見高度約 150px，縮放鈕和捷徑鈕占掉不少空間。內容仍可操作，抽屜也能捲動。

## GitHub 發布與 Pages 線上實測
- Repository：https://github.com/cyyeh/youbike（公開，預設分支 `main`）。description 為「大臺北 YouBike 2.0 早晚通勤潮汐互動地圖與可換月重跑離線資料管線（React + TypeScript + Vite + Python）｜全程透過 Harness Relay 製作」，homepage 設為 Pages 網址。
- Pages 的發布來源是 GitHub Actions（`build_type=workflow`）。工作流程 `deploy-pages.yml` 首次執行（Run 52312873631）的 build 與 deploy 都成功，typecheck、test、build 與 CSP 掃描也都在 CI 上通過。
- 線上網站：https://cyyeh.github.io/youbike/ 。在 `/youbike/` 子路徑下，`index.html`、`./assets/*`、`data/metadata.json`、`data/tide.json`、`data/basemap/districts.geojson`、`data/drill/63000030.json` 和 `favicon.svg` 都回 HTTP 200。
- 對線上網站跑同一套互動腳本（1280×800 與 320×700），Console 錯誤、CSP 違規和請求失敗都是 0，4 個 canvas 都有畫面。清江國小早尖峰 +28.8、晚尖峰 −24.5，萬華區鑽取和直接點地圖都正常。GitHub Pages 本身不送 CSP 標頭，嚴格 CSP 相容性以 Relay 預覽與本機嚴格 CSP 測試為準。

![320px 鑽取：站點位於抽屜上方](r2-m320-station-am.jpg)
![GitHub Pages 線上：桌面早尖峰](r2-pages-desktop-am.jpg)
