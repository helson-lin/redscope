import type { TrendPoint } from '@/lib/xhs-import'

export type ChartFrame = { width: number; height: number; left: number; right: number; top: number; bottom: number }

export type ChartCoordinate = { x: number; y: number }

export function niceMaximum(value: number) {
  if (value <= 0) return 1
  const magnitude = 10 ** Math.floor(Math.log10(value))
  const normalized = value / magnitude
  const rounded = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 4 ? 4 : normalized <= 6 ? 6 : normalized <= 8 ? 8 : 10
  return rounded * magnitude
}

export function xForIndex(frame: ChartFrame, index: number, count: number) {
  const plotWidth = frame.width - frame.left - frame.right
  return count <= 1 ? frame.left + plotWidth / 2 : frame.left + (index / (count - 1)) * plotWidth
}

export function yForValue(frame: ChartFrame, value: number, maximum: number) {
  const plotHeight = frame.height - frame.top - frame.bottom
  return frame.top + plotHeight - (value / maximum) * plotHeight
}

export function chartCoordinates(frame: ChartFrame, points: TrendPoint[], maximum: number): ChartCoordinate[] {
  return points.map((point, index) => ({ x: xForIndex(frame, index, points.length), y: yForValue(frame, point.value, maximum) }))
}

// 单调三次曲线的近似：控制点纵坐标夹在相邻两点之间，曲线不会冲出数据本身的高低
export function buildSmoothPath(coordinates: ChartCoordinate[]) {
  if (!coordinates.length) return ''
  if (coordinates.length === 1) return `M ${coordinates[0].x} ${coordinates[0].y}`

  const clamp = (value: number, start: number, end: number) => Math.min(Math.max(value, Math.min(start, end)), Math.max(start, end))
  let path = `M ${coordinates[0].x.toFixed(2)} ${coordinates[0].y.toFixed(2)}`
  for (let index = 0; index < coordinates.length - 1; index += 1) {
    const before = coordinates[index - 1] ?? coordinates[index]
    const current = coordinates[index]
    const next = coordinates[index + 1]
    const after = coordinates[index + 2] ?? next
    const control1X = current.x + (next.x - before.x) / 6
    const control1Y = clamp(current.y + (next.y - before.y) / 6, current.y, next.y)
    const control2X = next.x - (after.x - current.x) / 6
    const control2Y = clamp(next.y - (after.y - current.y) / 6, current.y, next.y)
    path += ` C ${control1X.toFixed(2)} ${control1Y.toFixed(2)}, ${control2X.toFixed(2)} ${control2Y.toFixed(2)}, ${next.x.toFixed(2)} ${next.y.toFixed(2)}`
  }
  return path
}

export function buildAreaPath(coordinates: ChartCoordinate[], baselineY: number) {
  if (coordinates.length < 2) return ''
  const first = coordinates[0]
  const last = coordinates[coordinates.length - 1]
  return `${buildSmoothPath(coordinates)} L ${last.x.toFixed(2)} ${baselineY} L ${first.x.toFixed(2)} ${baselineY} Z`
}

export function buildDateTicks(points: TrendPoint[], count = 5) {
  if (points.length <= count) return points.map((point, index) => ({ ...point, index }))
  const indexes = new Set(Array.from({ length: count }, (_, index) => Math.round(index * (points.length - 1) / (count - 1))))
  return [...indexes].map((index) => ({ ...points[index], index }))
}
