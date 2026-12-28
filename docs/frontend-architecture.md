# 前端架構與介面規格（v1，依 docs/data-schema.md v1）

## 1. 技術棧與嚴格 CSP
- Vite + React 18 + TypeScript（strict）；執行期依賴只用 `react`、`react-dom`、`d3-geo`、`d3-zoom`、`d3-selection`；測試用 `vitest`。不用 UI／狀態庫、不用 Worker。
- `index.html` 只放 charset、`viewport`（`width=device-width, initial-scale=1, viewport-fit=cover`）、title、`<link rel="icon" href="./favicon.svg">`（檔案放 public/）與單一 `<script type="module" src="/src/main.tsx">`。禁止 `rel="manifest"`、內聯 script／style、`dangerouslySetInnerHTML`、HTML 字串 `style=""`（React `style` prop 走 CSSOM 可用）。
- `vite.config.ts`：`base:'./'`、`build.assetsInlineLimit:0`（不產 data: URI）、`build.modulePreload:{polyfill:false}`、`preview:{host:'0.0.0.0',port:4173,strictPort:true,allowedHosts:true}`。
- 資料以 `new URL('data/…', document.baseURI)` 相對路徑 fetch；字型用系統堆疊 `system-ui,-apple-system,"PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif`。
- 禁 `eval`／`new Function`／`blob:`／外部網址；正常路徑不得 `console.error/warn`，載入失敗改顯示介面錯誤卡。
- `scripts/check-dist.mjs`（`postbuild` 自動執行）：掃 dist 的 html/js/css，若有無 src 的 `<script>`、`rel="manifest"`、`src=/href=/url(/@import` 指向 http(s)、`new Worker`、`eval(`、`new Function`、`data:` 資源即失敗。
- 預覽：`package-lock.json` 必備；另給 `Dockerfile`（node:22-alpine → `npm ci` → `npm run build` → `npx vite preview`，EXPOSE 4173）與 `.dockerignore`（node_modules、dist、.venv、data/）。

## 2. 檔案結構與資料流
- `src/data/types.ts`（契約型別）、`load.ts`（平行載入 metadata/stations/tide/flows/districts＋4 個 basemap；驗 `schema_version==="1"`、tide 列數＝stations 列數；drill 分片按 TOWNCODE 快取，點擊才載）。
- `src/lib/`（純函式，皆有單元測試）：`time.ts`（slot↔"HH:MM"、區間標籤）、`aggregate.ts`（區間加總、站／區淨值、OD 篩選排序、模式→preset/drill key）、`arcs.ts`（二次貝茲控制點、取點）、`color.ts`（雙向色階）、`search.ts`（正規化與排序）、`mrt.ts`（路線→色、轉乘站）。
- `src/map/`：`MapView.tsx`（可多實例，props：dayType、flows、tide 區間、selection、共享 zoom transform）、`projection.ts`、`layers/{basemap,mrt,flows,nodes}.ts`、`hitTest.ts`。
- `src/ui/`：`ModeSwitch`、`Timeline`、`LayerToggles`、`Legend`、`SearchBox`、`DrillPanel`、`TrendChart`、`ComparePanel`、`DataInfo`、`BottomSheet`；樣式 `src/styles/app.css`（CSS 變數）。
- 狀態：`App` 單一 `useReducer`：`{mode:'am'|'pm'|'compare'|'free', dayType, slot, useSlot, playing, speed, layers, selection:{kind:'station',si}|{kind:'district',di}|null, transform}`；衍生值以 `useMemo` 呼叫 lib 純函式。

## 3. 地圖渲染（Canvas 2D 疊層＋少量 SVG）
- 投影：`geoMercator().fitExtent` 到站點經緯度 2%–98% 分位框（留 24px 邊）；各 GeoJSON 以 `geoPath(projection)` 預先轉成 `Path2D` 一次；縮放只改 `ctx.setTransform(dpr·k,0,0,dpr·k,dpr·x,dpr·y)`，線寬除以 k。ResizeObserver 重算尺寸與 DPR。
- 疊層由下而上：底圖（深色 `#121a22`，區界 `#2a3644`，水系 `#1d3a52`；行政區淨值著色 18% 不透明）→ 捷運 → 站點節點 → 弧線（rAF 動畫）→ SVG（選取外框、少量標籤）。只有弧線層每幀重繪，其餘在 slot／縮放／選取變更時重繪。
- d3-zoom：`scaleExtent [1,16]`、限制平移範圍、雙擊放大，畫布 `touch-action:none`；另有 ＋／−／重設 按鈕。點擊位移小於 5px 才算點選：先找 10px 內最近站點（快取投影座標），否則用 `geoContains` 判斷行政區。

## 4. 視覺編碼（深色主題，色盤已驗證 CVD）
- 雙向色階：淨借出（net>0）`#ef5b4c` ← 中點灰 `#5b6470` → 淨還入（net<0）`#3d9be9`。節點半徑 `2+10·√(|net|/max)` px，上限 12px，縮放時維持同一像素大小。尖峰與全天視圖依區間站點淨差額的 P95 縮放，逐格播放使用該日別固定的單格 P95。
- 弧線：控制點＝中點＋單位法向量（方向向量逆時針轉 90°）×0.18·弦長，讓往返弧線分在兩側。漸層由紅（借車站）到藍（還車站），亮色粒子沿起→訖移動。全區視角的前 12 條弧線加深色襯線並加粗，較長的流向加上箭頭。全區未選取時，粒子集中在前 36 條流向。`prefers-reduced-motion` 時以箭頭表示方向。桌面最多顯示 200 條弧線，窄於 768px 時最多顯示 100 條。
- 捷運：文湖 `#C48C31`（木柵線、內湖線）、淡水信義 `#E3002C`（淡水線、信義線、信義線東延段）、松山新店 `#008659`（新店線、碧潭支線、松山線、小南門線）、中和新蘆 `#F8B61C`（中和線、新莊線、蘆洲線）、板南 `#0070BD`（板橋線、南港線）、環狀 `#FFDB00`；以 55% 不透明、2.5px 繪製。站點畫小白點；轉乘站畫白色雙圈並標站名，判定為 `mrt_stations` 同名重複者，加上固定清單（比對前去掉結尾「站」並做台→臺正規化；資料寫法如「台北車站」「中正紀念堂」無「站」）：臺北車、民權西路、東門、古亭、中正紀念堂、西門、忠孝新生、忠孝復興、大安、南港展覽館、北投、七張、大橋頭）。
- 標註當期淨借出、淨還入各前 3 名的站名，捷運站不同出口合併顯示，標籤避開縮放按鈕。選取後強調選取對象及主要來源與去向弧線。
- 圖例包含色階條、目前節點尺度的四分之一／二分之一／上限樣本、弧線說明、捷運路線色及轉乘符號。

## 5. 時間軸與模式
- 一鍵模式：**早尖峰**＝平日、slot 14–17、`flows.presets.am_peak`、drill 用 `am_peak`；**晚尖峰**＝平日、35–38、`pm_peak`；**平日 vs 假日**＝`weekday_all` 與 `holiday_all`，桌面 ≥1024px 左右兩張同步縮放的地圖，窄螢幕用 A/B 切換，並顯示 ComparePanel（日均總趟次、尖峰占比、24 小時總借車雙曲線：平日實線、假日虛線）。
- Timeline：`input[type=range]` 0–47，底層畫出早晚尖峰色帶，並標示目前時段（如「07:30–08:00」）；有播放／暫停、0.5/1/2/4× 播速（每格 800ms/速）、播完從頭循環；空白鍵切換播放，←→ 逐格。拖曳或播放即 `useSlot=true`，改用 `flows.by_slot[dayType][slot]`；在早／晚尖峰模式下，會轉成平日的 `free` 模式。在對照模式下，兩張圖會同步顯示同一格。`free` 模式可切平日／假日。
- 時段只到整點，48 格由每小時平分，時間軸旁標示推估口徑及兩種尖峰色帶。全天對照高亮整條時間軸，選定半小時或開始播放後顯示滑桿。

## 6. 鑽取、搜尋、資料說明
- 站點面板：站名、行政區、捷運徽章；當期借出、還入、淨值（帶正負號，並附「淨借出／淨還入」文字，單位為趟/日，取到小數一位）；Top 5 去向與來源，可展開到 10 筆，點擊清單項即切換到該站；drill 期間：早晚尖峰模式用該 preset，其他模式用 `weekday_all` 或 `holiday_all`，並標明所用期間。
- 行政區面板：資料取自 `districts.tide` 與 `od[preset]`，列出前 5 個去向區與來源區（不含本區），區內移動另列一行；地圖上高亮多邊形，並在各區 `geoPath.centroid` 之間畫弧線。
- TrendChart（SVG）：48 格，借出紅線、還入藍線；尖峰時段加底色；目前時段畫垂直線；可切換平日／假日；hover 或觸控時顯示該格數值。
- SearchBox：用 combobox ARIA；搜尋涵蓋 3018 站與 41 區；比對前做 NFKC、台→臺、去空白；排序為開頭相符優先，其次包含；最多 12 筆。選取後地圖移至該站或該區，並開啟鑽取面板。
- DataInfo：用 `<dialog>`。內容：月份、平日 20 天與假日 10 天、原始→有效筆數、站名與行程對齊率、各項異常筆數與規則（同站借還未滿 60 秒、超過 240 分、站點無法對應…）、三項反轉指標（附達標標記）、來源名稱與授權（網址只顯示文字）。另提供「推薦觀察」：取 `reversal.od_examples` 前 3 筆，點一下即切到早尖峰並選取該起站。

## 7. 響應式（全狀態無整頁橫向捲動）
- `html,body,#root{height:100%;margin:0;overflow:hidden}`，`.app` 使用 grid，高度 `100dvh`，所有子格 `min-width:0`。
- ≥1280px：側欄 300px＋地圖＋右側鑽取面板 360px，時間軸放在地圖欄底部。768–1279px 以頂列按鈕開啟搜尋與圖層控制，鑽取時才從地圖右側分配面板空間。平假日雙圖維持在 ≥1024px 啟用。
- <768px：頂列與模式切換放在地圖上方，鑽取抽屜位於地圖與時間軸之間。抽屜展開前後均保留獨立的地圖區域，地圖投影隨可用區域更新。觸控目標至少 44px，數字用 tabular-nums。

## 8. 單元測試（vitest）
- time 標籤；區間加總與淨值；OD 篩選排序與同值時依索引；模式→preset/drill key 對照；往返弧線分居弦兩側、t=0/1 落在端點；色階的中點、正負方向與上限截斷；搜尋時台／臺通用、排序與 12 筆上限；17 條捷運線名全部對到顏色；loader 拒收錯誤版本與列數不符。
- 契約測試讀真實 public/data：flows／drill 的索引都在範圍內，drill 鍵皆合法。
- 完成條件：`npm run typecheck`、`npm test`、`npm run build`（含 check-dist）全數通過。
