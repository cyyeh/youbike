import { geoCentroid } from 'd3-geo'
import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import { dataLoader } from './data/load'
import type { Atlas, DayType, DrillFile, Mode, OdExample, Selection } from './data/types'
import { connectedFlows, dailyScale, dailySummary, dayNames, districtConnections, netValues, period, periodScale } from './lib/aggregate'
import { buildSearch } from './lib/search'
import { AM, PM, moveSlot, rangeLabel } from './lib/time'
import { MapView, type Camera, type MapFrame } from './map/MapView'
import { fitPoints, sphericalGeometry } from './map/projection'
import { DaySwitch, LayerToggles, Legend, ModeSwitch, Timeline } from './ui/Controls'
import { Dialog } from './ui/Dialog'
import { DrillPanel, SheetHeader, type DrillState } from './ui/DrillPanel'
import { Icon } from './ui/Icon'
import { ComparePanel, DataInfo, ReversalOverview } from './ui/Insights'
import { SearchBox } from './ui/SearchBox'

type State = {
  mode: Mode; day: DayType; slot: number; useSlot: boolean; playing: boolean; speed: number
  mrt: boolean; motion: boolean; selection: Selection | null; camera: Camera | null
}

type Action =
  | { type: 'mode'; mode: Mode }
  | { type: 'play' }
  | { type: 'slot'; slot: number }
  | { type: 'step'; direction: number }
  | { type: 'day'; day: DayType }
  | { type: 'speed'; speed: number }
  | { type: 'mrt' | 'motion'; value: boolean }
  | { type: 'camera'; camera: Camera | null }
  | { type: 'selection'; selection: Selection | null; camera?: Camera; day?: DayType }
  | { type: 'example'; selection: Selection; camera: Camera }

const initial: State = {
  mode: 'am', day: 'weekday', slot: AM[0], useSlot: false, playing: false, speed: 1,
  mrt: true, motion: true, selection: null, camera: null,
}

function setSlot(state: State, slot: number): State {
  return { ...state, mode: state.mode === 'compare' ? 'compare' : 'free', useSlot: true, slot }
}

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'mode': {
      const peak = action.mode === 'am' || action.mode === 'pm'
      const slot = action.mode === 'am' ? AM[0] : action.mode === 'pm' ? PM[0] : 0
      return { ...state, mode: action.mode, day: peak ? 'weekday' : state.day, slot, useSlot: false, playing: false }
    }
    case 'play': return state.playing ? { ...state, playing: false } : { ...setSlot(state, state.slot), playing: true }
    case 'slot': return setSlot(state, action.slot)
    case 'step': return setSlot(state, moveSlot(state.slot, action.direction))
    case 'day': return { ...state, day: action.day }
    case 'speed': return { ...state, speed: action.speed }
    case 'mrt':
    case 'motion': return { ...state, [action.type]: action.value }
    case 'camera': return { ...state, camera: action.camera }
    case 'selection': return { ...state, selection: action.selection, camera: action.camera ?? state.camera, day: action.day ?? state.day }
    case 'example': return { ...state, mode: 'am', day: 'weekday', slot: AM[0], useSlot: false, playing: false,
      selection: action.selection, camera: action.camera }
  }
}

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const media = window.matchMedia(query)
    const update = () => setMatches(media.matches)
    media.addEventListener('change', update)
    update()
    return () => media.removeEventListener('change', update)
  }, [query])
  return matches
}

const loader = dataLoader(document.baseURI)

export function App() {
  const [result, setResult] = useState<Atlas | Error | null>(null)
  const [attempt, retry] = useReducer((count: number) => count + 1, 0)
  useEffect(() => {
    let current = true
    loader.atlas().then((atlas) => { if (current) setResult(atlas) })
      .catch((error: unknown) => { if (current) setResult(error instanceof Error ? error : new Error('讀取失敗。')) })
    return () => { current = false }
  }, [attempt])

  if (!result || result instanceof Error) {
    return <main className="loading-page">
      <div className="brand-icon"><Icon name="mark" /></div>
      <h1>YouBike 2.0 潮汐地圖</h1>
      {result instanceof Error ? <>
        <p role="alert">無法開啟離線地圖。{result.message}</p>
        <button type="button" className="text-button" onClick={() => { setResult(null); retry() }}>重新載入</button>
      </> : <p role="status">載入地圖與潮汐資料…</p>}
    </main>
  }
  return <AtlasApp atlas={result} />
}

function AtlasApp({ atlas }: { atlas: Atlas }) {
  const [state, dispatch] = useReducer(reducer, initial)
  const [overlay, setOverlay] = useState<'search' | 'layers' | 'info' | null>(null)
  const [showSummary, setShowSummary] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [drillResponse, setDrillResponse] = useState<{ id: string; value: DrillFile | Error } | null>(null)
  const [attempt, retryDrill] = useReducer((count: number) => count + 1, 0)
  const wide = useMedia('(min-width: 1280px)')
  const splitCompare = useMedia('(min-width: 1024px)')
  const mobile = useMedia('(max-width: 767px)')
  const reduced = useMedia('(prefers-reduced-motion: reduce)')
  const compare = state.mode === 'compare'
  const { selection, slot, mode, playing, speed, useSlot, day } = state
  const selectedStation = selection?.kind === 'station' ? atlas.stations[selection.index] : null
  const drillId = selectedStation?.districtId

  useEffect(() => {
    if (!drillId) return
    let current = true
    loader.drill(drillId).then((value) => { if (current) setDrillResponse({ id: drillId, value }) })
      .catch((error: unknown) => {
        if (current) setDrillResponse({ id: drillId, value: error instanceof Error ? error : new Error('讀取失敗。') })
      })
    return () => { current = false }
  }, [attempt, drillId])

  useEffect(() => {
    if (!playing) return
    const timer = window.setInterval(() => dispatch({ type: 'step', direction: 1 }), 800 / speed)
    return () => window.clearInterval(timer)
  }, [playing, speed])

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || overlay) return
      const target = event.target instanceof Element ? event.target : null
      if (event.key === 'Escape' && (selection || showSummary)) {
        if (showSummary) setShowSummary(false)
        else dispatch({ type: 'selection', selection: null })
        return
      }
      if (target?.closest('button, input, select, textarea, a, summary, [contenteditable], [role="combobox"]')) return
      if (event.code === 'Space' && !event.repeat) {
        event.preventDefault()
        dispatch({ type: 'play' })
      }
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault()
        dispatch({ type: 'step', direction: event.key === 'ArrowRight' ? 1 : -1 })
      }
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [overlay, selection, showSummary])

  const extent = useMemo(() => fitPoints(atlas.stations), [atlas.stations])
  const search = useMemo(() => buildSearch(atlas), [atlas])
  const scales = useMemo(() => ({
    weekday: dailyScale(atlas.tide.weekday), holiday: dailyScale(atlas.tide.holiday),
  }), [atlas.tide])
  const summaries = useMemo(() => ({
    weekday: dailySummary(atlas.tide.weekday.rent), holiday: dailySummary(atlas.tide.holiday.rent),
  }), [atlas.tide])

  const [weekday, holiday] = useMemo(() => (['weekday', 'holiday'] as const).map((mapDay) => {
    const time = period(mode, mapDay, useSlot, slot)
    const stationNets = netValues(atlas.tide[mapDay], time.range)
    return {
      day: mapDay, time, label: rangeLabel(time.range), stationNets,
      scale: useSlot ? scales[mapDay] : periodScale(stationNets),
      districtScaleFloor: scales[mapDay],
      districtNets: netValues(atlas.districts.tide[mapDay], time.range),
    }
  }), [atlas.districts.tide, atlas.tide, mode, scales, slot, useSlot])

  const drill = useMemo(() => {
    const ready = drillResponse?.id === drillId ? drillResponse?.value : undefined
    const details = {} as Record<DayType, DrillState>
    for (const frame of [weekday, holiday]) {
      if (!selection) details[frame.day] = { status: 'ready', links: { out: [], in: [] } }
      else if (selection.kind === 'district') {
        const links = districtConnections(atlas.districts.od[frame.time.preset], selection.index)
        details[frame.day] = { status: 'ready', links, internal: links.internal }
      } else if (ready instanceof Error) details[frame.day] = { status: 'error' }
      else if (!ready) details[frame.day] = { status: 'loading' }
      else {
        const links = ready.stations[selection.index]?.[frame.time.preset]
        details[frame.day] = links ? { status: 'ready', links } : { status: 'error' }
      }
    }
    return details
  }, [atlas.districts.od, drillId, drillResponse, holiday, selection, weekday])

  function renderFrame(frame: typeof weekday): MapFrame {
    const { links } = drill[frame.day]
    const flows = selection
      ? links ? connectedFlows(links, selection.index, 5) : []
      : useSlot ? atlas.flows.by_slot[frame.day][slot] : atlas.flows.presets[frame.time.preset]
    return { ...frame, flows }
  }

  const current = day === 'weekday' ? weekday : holiday
  const split = compare && splitCompare
  const frames = split ? [weekday, holiday] : [current]
  const onCamera = useCallback((camera: Camera | null) => dispatch({ type: 'camera', camera }), [])
  const selectDay = (next: DayType) => dispatch({ type: 'day', day: next })
  function changeMode(next: Mode) {
    if (next !== 'compare') setShowSummary(false)
    dispatch({ type: 'mode', mode: next })
  }

  function targetCamera(target: Selection, zoom?: number): Camera | undefined {
    if (target.kind === 'station') return { center: atlas.stations[target.index].coordinates, k: zoom ?? 4 }
    const id = atlas.districts.ids[target.index]
    const feature = atlas.basemap.districts.features.find(({ properties }) => properties.district_id === id)
    return feature ? { center: geoCentroid(sphericalGeometry(feature.geometry)), k: zoom ?? 2.5 } : undefined
  }

  function choose(target: Selection, mapDay?: DayType) {
    setOverlay(null)
    setShowSummary(false)
    setExpanded(false)
    const camera = mapDay === undefined ? targetCamera(target)
      : wide ? undefined : targetCamera(target, state.camera?.k ?? 1)
    dispatch({ type: 'selection', selection: target, camera, day: mapDay })
  }
  function chooseExample(example: OdExample) {
    const target: Selection = { kind: 'station', index: example.am_origin_si }
    const camera = targetCamera(target)
    if (!camera) return
    setOverlay(null)
    setShowSummary(false)
    setExpanded(false)
    dispatch({ type: 'example', selection: target, camera })
  }
  function closeDetail() {
    setExpanded(false)
    if (showSummary) setShowSummary(false)
    else dispatch({ type: 'selection', selection: null })
  }
  const layers = <LayerToggles mrt={state.mrt} motion={state.motion} reduced={reduced}
    onMrt={(value) => dispatch({ type: 'mrt', value })} onMotion={(value) => dispatch({ type: 'motion', value })} />
  const legend = <Legend mrt={state.mrt} compareDay={compare ? day : undefined} scale={current.scale} useSlot={useSlot} />
  const summary = compare
    ? <ComparePanel summaries={summaries} days={atlas.metadata.days} slot={slot} />
    : <ReversalOverview atlas={atlas} onExample={chooseExample} />
  const odPeriod = current.time.preset === 'am_peak' ? '平日早尖峰 07:00–09:00'
    : current.time.preset === 'pm_peak' ? '平日晚尖峰 17:30–19:30' : `${dayNames[day]}全天`
  const detailPane = (selection || showSummary || wide) && <aside className={`detail-pane${expanded ? ' detail-pane--full' : ''}`}
    aria-label={selection && !showSummary ? '鑽取面板' : '觀察摘要'}>
    {selection && !showSummary
      ? <DrillPanel key={`${selection.kind}-${selection.index}`} atlas={atlas} selection={selection} day={day}
          slot={slot} range={current.time.range} odPeriod={odPeriod} detail={drill[day]} expanded={expanded}
          onToggle={setExpanded} onClose={closeDetail} onSelect={choose}
          onRetry={() => { setDrillResponse(null); retryDrill() }} />
      : <>
          {(!wide || selection) && <SheetHeader title="觀察摘要" expanded={expanded} onToggle={setExpanded} onClose={closeDetail} />}
          {summary}
        </>}
  </aside>

  return <div className="app">
    <header className="app-header">
      <div className="brand"><div className="brand-icon"><Icon name="mark" /></div>
        <div><h1><span>YouBike 2.0 </span>潮汐地圖</h1><p>大臺北自行車租借流向</p></div>
      </div>
      <div className="header-actions">
        <div className="dataset"><i />{atlas.metadata.month}<span>資料月份</span></div>
        <button className="icon-button compact-action" type="button" aria-label="搜尋站點或行政區" onClick={() => setOverlay('search')}><Icon name="search" /></button>
        <button className="icon-button compact-action" type="button" aria-label="圖層與圖例" onClick={() => setOverlay('layers')}><Icon name="layers" /></button>
        <button className="info-button" type="button" aria-label="資料說明" onClick={() => setOverlay('info')}><Icon name="info" /><span>資料說明</span></button>
      </div>
    </header>
    <div className="dashboard">
      <aside className="sidebar" aria-label="地圖控制">
        <section className="view-options"><h2>觀察模式</h2><ModeSwitch mode={mode} onMode={changeMode} /></section>
        <SearchBox items={search} onSelect={choose} />
        {layers}
        {legend}
        <p className="sidebar-note"><Icon name="pin" />點選站點或行政區，查看借還與主要起訖。</p>
      </aside>
      <main className="map-column">
        <div className="compact-mode"><ModeSwitch mode={mode} onMode={changeMode} /></div>
        {(compare || mode === 'free') && <div className="map-switches">
          <DaySwitch day={day} onDay={selectDay} label={compare ? '主要地圖與鑽取日別' : '地圖日別'} />
          {compare && <button type="button" className="text-button summary-trigger"
            onClick={() => { setShowSummary(true); setExpanded(false) }}><Icon name="chart" />對照數據</button>}
        </div>}
        <div className="map-viewport">
          <div className="map-area">
            <div className={`map-grid${split ? ' map-grid--compare' : ''}`}>
              {frames.map((frame) => <MapView key={split ? frame.day : 'main'} atlas={atlas} frame={renderFrame(frame)}
                extent={extent} selection={selection} camera={state.camera} mrt={state.mrt} mobile={mobile}
                motion={state.motion && !reduced} onCamera={onCamera} onSelect={(target) => choose(target, frame.day)} />)}
            </div>
            <div className="map-attribution"><span>大臺北</span> · YouBike 2.0</div>
            <div className="map-shortcuts">
              {!wide && !compare && <button type="button" className="icon-button" aria-label="早晚反轉與推薦觀察"
                onClick={() => { setShowSummary(true); setExpanded(false) }}><Icon name="chart" /></button>}
              {!wide && <button type="button" className="icon-button" aria-label="開啟圖例" onClick={() => setOverlay('layers')}><Icon name="layers" /></button>}
            </div>
          </div>
          {!wide && detailPane}
        </div>
      </main>
      <Timeline slot={slot} range={current.time.range} playing={playing} speed={speed}
        estimated={atlas.metadata.time_resolution_minutes === 60} onSlot={(value) => dispatch({ type: 'slot', slot: value })}
        onPlay={() => dispatch({ type: 'play' })} onSpeed={(value) => dispatch({ type: 'speed', speed: value })} />
      {wide && detailPane}
    </div>
    {overlay === 'search' && <Dialog title="搜尋" variant="search" onClose={() => setOverlay(null)}>
      <SearchBox items={search} onSelect={choose} autoFocus />
    </Dialog>}
    {overlay === 'layers' && <Dialog title="圖層與圖例" variant="controls" onClose={() => setOverlay(null)}>
      <div className="dialog-controls">{layers}{legend}</div>
    </Dialog>}
    {overlay === 'info' && <Dialog title="資料說明" onClose={() => setOverlay(null)}>
      <DataInfo metadata={atlas.metadata} onExample={chooseExample} />
    </Dialog>}
  </div>
}
