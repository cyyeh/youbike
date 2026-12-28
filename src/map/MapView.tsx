import { select } from 'd3-selection'
import { zoom, zoomIdentity, zoomTransform, type D3ZoomEvent, type ZoomBehavior } from 'd3-zoom'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Atlas, DayType, Flow, Selection } from '../data/types'
import type { Point } from '../lib/arcs'
import { dayNames } from '../lib/aggregate'
import { Icon } from '../ui/Icon'
import { hitTest } from './hitTest'
import { drawBasemap } from './layers/basemap'
import { clearCanvas, worldTransform } from './layers/canvas'
import { paintFlows } from './layers/flows'
import { drawMrt } from './layers/mrt'
import { drawNodes } from './layers/nodes'
import { MapLabels } from './MapLabels'
import { mapGeometry, visibleArcs, type MapSize } from './projection'

export type Camera = { center: Point; k: number }
export type MapFrame = {
  day: DayType; label: string; stationNets: number[]; districtNets: number[]
  scale: number; districtScaleFloor: number; flows: Flow[]
}
type MapProps = {
  atlas: Atlas; frame: MapFrame; extent: [Point, Point]; selection: Selection | null
  camera: Camera | null; mrt: boolean; motion: boolean; mobile: boolean
  onCamera: (camera: Camera | null) => void; onSelect: (selection: Selection) => void
}

function useSize(ref: React.RefObject<HTMLDivElement>) {
  const [size, setSize] = useState<MapSize>({ width: 0, height: 0, dpr: 1 })
  useLayoutEffect(() => {
    const node = ref.current
    if (!node) return
    function read() {
      const { width, height } = node!.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      setSize((old) => old.width === width && old.height === height && old.dpr === dpr ? old : { width, height, dpr })
    }
    const observer = new ResizeObserver(read)
    observer.observe(node)
    window.addEventListener('resize', read)
    read()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', read)
    }
  }, [ref])
  return size
}

export function MapView({ atlas, frame, extent, selection, camera, mrt, motion, mobile, onCamera, onSelect }: MapProps) {
  const surface = useRef<HTMLDivElement>(null)
  const zoomTools = useRef<HTMLDivElement>(null)
  const baseCanvas = useRef<HTMLCanvasElement>(null)
  const mrtCanvas = useRef<HTMLCanvasElement>(null)
  const flowCanvas = useRef<HTMLCanvasElement>(null)
  const nodeCanvas = useRef<HTMLCanvasElement>(null)
  const buffer = useRef<HTMLCanvasElement | null>(null)
  const behavior = useRef<ZoomBehavior<HTMLDivElement, unknown> | null>(null)
  const tap = useRef<{ id: number; point: Point; moved: boolean } | null>(null)
  const [transform, setTransform] = useState(zoomIdentity)
  const size = useSize(surface)
  const toolsSize = useSize(zoomTools)
  const { width, height, dpr } = size
  const geometry = useMemo(() => width && height ? mapGeometry(atlas, [width, height], extent) : null,
    [atlas, extent, width, height])
  const selectedDistrict = selection?.kind === 'district' ? atlas.districts.ids[selection.index] : null
  const arcs = useMemo(() => geometry ? visibleArcs(frame.flows.slice(0, mobile ? 100 : 200), geometry, selection) : [],
    [frame.flows, geometry, mobile, selection])
  const emphasis = useMemo(() => {
    if (!selection) return null
    if (selection.kind === 'district') {
      return new Set(atlas.stations.flatMap((station, index) => station.districtId === selectedDistrict ? [index] : []))
    }
    return new Set([selection.index, ...frame.flows.flatMap(([from, to]) => [from, to])])
  }, [atlas.stations, frame.flows, selectedDistrict, selection])

  useLayoutEffect(() => {
    if (!geometry || !surface.current) return
    const element = select<HTMLDivElement, unknown>(surface.current)
    const [[minX, minY], [maxX, maxY]] = geometry.bounds
    const controller = zoom<HTMLDivElement, unknown>()
      .extent([[0, 0], [width, height]])
      .scaleExtent([1, 16])
      .translateExtent([[minX - width / 2, minY - height / 2], [maxX + width / 2, maxY + height / 2]])
      .clickDistance(5)
      .duration(0)
      .on('zoom', (event: D3ZoomEvent<HTMLDivElement, unknown>) => {
        setTransform(event.transform)
        const center = geometry.projection.invert?.(event.transform.invert([width / 2, height / 2]))
        if (event.sourceEvent && center) onCamera({ center, k: event.transform.k })
      })
    behavior.current = controller
    element.call(controller)
    return () => { element.on('.zoom', null) }
  }, [geometry, height, onCamera, width])

  useLayoutEffect(() => {
    if (!geometry || !surface.current || !behavior.current) return
    const element = select<HTMLDivElement, unknown>(surface.current)
    const point = camera && geometry.projection(camera.center)
    const next = camera && point
      ? zoomIdentity.translate(width / 2 - point[0] * camera.k, height / 2 - point[1] * camera.k).scale(camera.k)
      : zoomIdentity
    const current = zoomTransform(surface.current)
    if (current.k !== next.k || Math.abs(current.x - next.x) > .001 || Math.abs(current.y - next.y) > .001) {
      element.call(behavior.current.transform, next)
    }
  }, [camera, geometry, height, width])

  useLayoutEffect(() => {
    const context = baseCanvas.current?.getContext('2d')
    if (!context || !geometry) return
    clearCanvas(context)
    worldTransform(context, size, transform)
    drawBasemap(context, geometry, frame.districtNets, frame.districtScaleFloor, selection, transform.k)
  }, [frame.districtNets, frame.districtScaleFloor, geometry, selection, size, transform])

  useLayoutEffect(() => {
    const context = mrtCanvas.current?.getContext('2d')
    if (!context || !geometry) return
    clearCanvas(context)
    if (mrt) {
      worldTransform(context, size, transform)
      drawMrt(context, geometry, transform.k)
    }
  }, [geometry, mrt, size, transform])

  useLayoutEffect(() => {
    const context = nodeCanvas.current?.getContext('2d')
    if (!context || !geometry) return
    clearCanvas(context)
    worldTransform(context, size, transform)
    drawNodes(context, geometry.stations, frame.stationNets, frame.scale, size, transform, emphasis)
  }, [emphasis, frame.scale, frame.stationNets, geometry, size, transform])

  useLayoutEffect(() => {
    const context = flowCanvas.current?.getContext('2d')
    if (!context) return
    buffer.current ??= document.createElement('canvas')
    return paintFlows(context, arcs, size, transform, !motion, Boolean(selection), buffer.current)
  }, [arcs, motion, selection, size, transform])

  function changeZoom(amount: number) {
    if (!geometry || !surface.current || !behavior.current) return
    const element = select<HTMLDivElement, unknown>(surface.current)
    element.call(behavior.current.scaleBy, amount)
    const next = zoomTransform(surface.current)
    const center = geometry.projection.invert?.(next.invert([width / 2, height / 2]))
    if (center) onCamera({ center, k: next.k })
  }

  const canvasSize = { width: Math.round(width * dpr), height: Math.round(height * dpr), 'aria-hidden': true } as const
  return <section className="map-card" aria-label={`${dayNames[frame.day]}地圖`}>
    <div ref={surface} className="map-surface" data-map
      onPointerDown={(event) => {
        if (event.isPrimary) tap.current = { id: event.pointerId, point: [event.clientX, event.clientY], moved: false }
        else if (tap.current) tap.current.moved = true
      }}
      onPointerMove={(event) => {
        const press = tap.current
        if (press?.id === event.pointerId && Math.hypot(event.clientX - press.point[0], event.clientY - press.point[1]) >= 5) {
          press.moved = true
        }
      }}
      onPointerCancel={() => { if (tap.current) tap.current.moved = true }}
      onClick={(event) => {
        if (!geometry || event.defaultPrevented || tap.current?.moved) return
        const { left, top } = event.currentTarget.getBoundingClientRect()
        const hit = hitTest(geometry, transform.invert([event.clientX - left, event.clientY - top]), transform.k)
        if (hit) onSelect(hit)
      }}>
      <canvas className="map-canvas" ref={baseCanvas} {...canvasSize} />
      <canvas className="map-canvas" ref={mrtCanvas} {...canvasSize} />
      <canvas className="map-canvas" ref={nodeCanvas} {...canvasSize} />
      <canvas className="map-canvas" ref={flowCanvas} {...canvasSize} />
      {geometry && <MapLabels atlas={atlas} geometry={geometry} size={size} transform={transform}
        nets={frame.stationNets} selection={selection} mrt={mrt} toolsSize={toolsSize} />}
    </div>
    <div className="map-caption"><span className="map-caption-dot" />{dayNames[frame.day]} <span>{frame.label}</span></div>
    <div ref={zoomTools} className="map-tools" role="group" aria-label={`${dayNames[frame.day]}地圖縮放`}>
      <button type="button" aria-label="放大地圖" onClick={() => changeZoom(1.6)}><Icon name="plus" /></button>
      <button type="button" aria-label="縮小地圖" onClick={() => changeZoom(1 / 1.6)}><Icon name="minus" /></button>
      <button type="button" aria-label="重設地圖" onClick={() => onCamera(null)}><Icon name="reset" /></button>
    </div>
  </section>
}
