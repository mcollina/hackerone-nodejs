import { formatDurationDays } from './stats.js'

const WIDTH = 920
const HEIGHT = 370

export const PALETTE = [
  '#2563eb',
  '#16a34a',
  '#dc2626',
  '#f59e0b',
  '#7c3aed',
  '#0891b2',
  '#db2777',
  '#65a30d',
  '#ea580c',
  '#475569'
]

export const STATE_COLORS = {
  new: '#93c5fd',
  'pending-program-review': '#818cf8',
  triaged: '#2563eb',
  'needs-more-info': '#f59e0b',
  retesting: '#a855f7',
  resolved: '#16a34a',
  informative: '#0d9488',
  'not-applicable': '#94a3b8',
  duplicate: '#475569',
  spam: '#b91c1c'
}

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

function tooltipAttr(text) {
  return `data-tooltip="${escapeXml(text).replaceAll('\n', '&#10;')}"`
}

function tooltipTitle(text) {
  return `<title>${escapeXml(text)}</title>`
}

function niceScale(maxValue, tickCount = 5) {
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return { max: 1, ticks: [0, 0.2, 0.4, 0.6, 0.8, 1] }
  }
  const raw = maxValue / tickCount
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const normalized = raw / magnitude
  const stepFactor = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  const step = stepFactor * magnitude
  const max = Math.ceil(maxValue / step) * step
  const ticks = []
  for (let v = 0; v <= max + step / 2; v += step) {
    ticks.push(Number(v.toFixed(10)))
  }
  return { max, ticks }
}

function formatNumber(value, max, digits) {
  if (!Number.isFinite(value)) return ''
  if (digits !== undefined) return value.toFixed(digits)
  if (max < 5) return value.toFixed(1).replace(/\.0$/, '')
  return Math.round(value).toString()
}

function legendSvg(series, width) {
  if (!series.length) return { svg: '', height: 0 }
  let x = 20
  let y = 44
  let rows = 1
  const parts = []
  for (let i = 0; i < series.length; i++) {
    const item = series[i]
    const color = item.color ?? PALETTE[i % PALETTE.length]
    const labelWidth = String(item.name).length * 6.6 + 28
    if (x + labelWidth > width - 20 && x > 20) {
      x = 20
      y += 18
      rows++
    }
    parts.push(`<rect x="${x}" y="${y - 9}" width="10" height="10" rx="2" fill="${color}"/>`)
    parts.push(`<text x="${x + 15}" y="${y}">${escapeXml(item.name)}</text>`)
    x += labelWidth
  }
  return { svg: parts.join(''), height: rows * 18 }
}

function chartShell({ title, series, width = WIDTH, height = HEIGHT, yLabel, yMax, yTicks, tickDigits, rightAxis = null, plot, description }) {
  const legend = legendSvg(series, width)
  const titleHeight = title ? 34 : 12
  const top = titleHeight + legend.height + (legend.height ? 6 : 8)
  const left = 62
  const right = rightAxis ? 64 : 24
  const bottom = height - 52
  const plotWidth = width - left - right
  const plotHeight = bottom - top

  const css = `
    svg { font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
    .title { font-size: 16px; font-weight: 600; fill: #0f172a; }
    .subtitle { font-size: 11px; fill: #64748b; }
    text { font-size: 11px; fill: #334155; }
    .axis-line { stroke: #cbd5e1; stroke-width: 1; }
    .grid { stroke: #e2e8f0; stroke-width: 1; }
    .tick { font-size: 10px; fill: #64748b; }
    .y-label { font-size: 11px; fill: #475569; }
    .bar { transition: opacity .15s ease; }
    .bar:hover { opacity: .75; }
    .line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
    .dot:hover { r: 5; }
    .hover-band { fill: transparent; pointer-events: all; }
    .hover-band:hover { fill: rgba(37, 99, 235, 0.07); }
    .empty { font-size: 13px; fill: #64748b; }
  `

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title || description || 'chart')}" style="width:100%;height:auto;display:block;background:#fff">`,
    `<style>${css}</style>`,
    `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`
  ]

  if (title) {
    parts.push(`<text x="16" y="24" class="title">${escapeXml(title)}</text>`)
  }
  if (legend.svg) parts.push(legend.svg)

  const yTicksSafe = yTicks ?? [0, 0.25, 0.5, 0.75, 1]
  for (const value of yTicksSafe) {
    const y = bottom - (value / yMax) * plotHeight
    parts.push(`<line class="grid" x1="${left}" y1="${y}" x2="${left + plotWidth}" y2="${y}"/>`)
    const label = formatNumber(value, yMax, tickDigits)
    parts.push(`<text class="tick" x="${left - 8}" y="${y + 4}" text-anchor="end">${escapeXml(label)}</text>`)
  }

  parts.push(`<line class="axis-line" x1="${left}" y1="${bottom}" x2="${left + plotWidth}" y2="${bottom}"/>`)

  if (yLabel) {
    const cy = top + plotHeight / 2
    parts.push(
      `<text class="y-label" x="14" y="${cy}" text-anchor="middle" transform="rotate(-90 14 ${cy})">${escapeXml(yLabel)}</text>`
    )
  }

  if (rightAxis) {
    const axisX = left + plotWidth
    parts.push(`<line class="axis-line" x1="${axisX}" y1="${top}" x2="${axisX}" y2="${bottom}"/>`)
    for (const value of rightAxis.ticks) {
      const y = bottom - (value / rightAxis.yMax) * plotHeight
      parts.push(`<line class="axis-line" x1="${axisX}" y1="${y}" x2="${axisX + 4}" y2="${y}"/>`)
      const label = formatNumber(value, rightAxis.yMax, rightAxis.tickDigits)
      parts.push(`<text class="tick" x="${axisX + 8}" y="${y + 4}" text-anchor="start">${escapeXml(label)}</text>`)
    }
    if (rightAxis.yLabel) {
      const cy = top + plotHeight / 2
      parts.push(
        `<text class="y-label" x="${width - 12}" y="${cy}" text-anchor="middle" transform="rotate(90 ${width - 12} ${cy})">${escapeXml(rightAxis.yLabel)}</text>`
      )
    }
  }

  const body = plot({ left, bottom, plotWidth, plotHeight, top })
  parts.push(body)
  parts.push('</svg>')
  return parts.join('\n')
}

function xLabelPositions(labels, left, bottom, plotWidth, mode) {
  const n = labels.length
  if (n === 0) return { positions: [], step: 1 }
  const band = plotWidth / n
  const maxLabels = 12
  const step = Math.max(1, Math.ceil(n / maxLabels))
  const positions = []
  for (let i = 0; i < n; i += step) {
    const x = mode === 'bar' ? left + i * band + band / 2 : n === 1 ? left + plotWidth / 2 : left + (i / (n - 1)) * plotWidth
    positions.push({ index: i, x, label: labels[i] })
  }
  if (n > 1 && positions[positions.length - 1].index !== n - 1) {
    const i = n - 1
    const x = mode === 'bar' ? left + i * band + band / 2 : left + plotWidth
    positions.push({ index: i, x, label: labels[i] })
  }
  return { positions, step }
}

export function renderBarChart({ title = '', labels, values, color = PALETTE[0], yLabel = '', valueSuffix = '', tooltipPrefix = '' }) {
  const maxValue = Math.max(0, ...values.filter(Number.isFinite))
  const { max: yMax, ticks } = niceScale(maxValue)
  const tickDigits = yMax < 5 ? 1 : 0

  return chartShell({
    title,
    series: [],
    yLabel,
    yMax,
    yTicks: ticks,
    tickDigits,
    plot: ({ left, bottom, plotWidth, plotHeight, top }) => {
      const n = labels.length
      const band = plotWidth / Math.max(1, n)
      const barWidth = Math.max(2, Math.min(30, band * 0.72))
      const { positions } = xLabelPositions(labels, left, bottom, plotWidth, 'bar')
      const out = []
      const tips = []

      for (let i = 0; i < n; i++) {
        const value = values[i]
        if (!Number.isFinite(value)) continue
        const h = (value / yMax) * plotHeight
        const x = left + i * band + (band - barWidth) / 2
        const y = bottom - h
        const shown = formatNumber(value, yMax, Number.isInteger(value) ? 0 : 1)
        const tip = `${labels[i]} · ${tooltipPrefix || 'Count'}: ${shown}${valueSuffix ? ' ' + valueSuffix : ''}`
        tips[i] = tip
        out.push(
          `<rect class="bar" x="${x.toFixed(2)}" y="${y.toFixed(2)}" width="${barWidth.toFixed(2)}" height="${Math.max(0, h).toFixed(2)}" rx="2" fill="${color}" ${tooltipAttr(tip)}>${tooltipTitle(tip)}</rect>`
        )
      }

      // Full-height hover bands make every month easy to hover, even when
      // the bar is only a few pixels tall.
      for (let i = 0; i < n; i++) {
        const tip = tips[i] ?? `${labels[i]} · ${tooltipPrefix || 'Count'}: 0${valueSuffix ? ' ' + valueSuffix : ''}`
        out.push(
          `<rect class="hover-band" x="${(left + i * band).toFixed(2)}" y="${top}" width="${band.toFixed(2)}" height="${plotHeight}" ${tooltipAttr(tip)}>${tooltipTitle(tip)}</rect>`
        )
      }

      for (const p of positions) {
        out.push(`<text class="tick" x="${p.x.toFixed(2)}" y="${bottom + 18}" text-anchor="middle">${escapeXml(p.label)}</text>`)
      }
      return out.join('\n')
    }
  })
}

export function renderStackedBarChart({ title = '', labels, series, yLabel = '', valueSuffix = '' }) {
  const totals = labels.map((_, i) => series.reduce((sum, s) => sum + (Number.isFinite(s.values[i]) ? s.values[i] : 0), 0))
  const maxValue = Math.max(0, ...totals)
  const { max: yMax, ticks } = niceScale(maxValue)
  const tickDigits = yMax < 5 ? 1 : 0

  return chartShell({
    title,
    series,
    yLabel,
    yMax,
    yTicks: ticks,
    tickDigits,
    plot: ({ left, bottom, plotWidth, plotHeight, top }) => {
      const n = labels.length
      const band = plotWidth / Math.max(1, n)
      const barWidth = Math.max(2, Math.min(34, band * 0.76))
      const { positions } = xLabelPositions(labels, left, bottom, plotWidth, 'bar')
      const out = []

      for (let i = 0; i < n; i++) {
        let cursor = bottom
        const x = left + i * band + (band - barWidth) / 2
        const breakdown = []
        for (let sIndex = 0; sIndex < series.length; sIndex++) {
          const s = series[sIndex]
          const value = Number.isFinite(s.values[i]) ? s.values[i] : 0
          if (value <= 0) continue
          const h = (value / yMax) * plotHeight
          cursor -= h
          const color = s.color ?? PALETTE[sIndex % PALETTE.length]
          const shown = formatNumber(value, yMax, Number.isInteger(value) ? 0 : 1)
          const tip = `${labels[i]} · ${s.name}: ${shown}${valueSuffix ? ' ' + valueSuffix : ''}`
          breakdown.push(`${s.name}: ${shown}${valueSuffix ? ' ' + valueSuffix : ''}`)
          out.push(
            `<rect class="bar" x="${x.toFixed(2)}" y="${cursor.toFixed(2)}" width="${barWidth.toFixed(2)}" height="${Math.max(0, h).toFixed(2)}" fill="${color}" ${tooltipAttr(tip)}>${tooltipTitle(tip)}</rect>`
          )
        }

        const totalShown = formatNumber(totals[i], yMax, Number.isInteger(totals[i]) ? 0 : 1)
        const monthTip = breakdown.length
          ? `${labels[i]} · total: ${totalShown}${valueSuffix ? ' ' + valueSuffix : ''}\n${breakdown.join('\n')}`
          : `${labels[i]} · total: 0${valueSuffix ? ' ' + valueSuffix : ''}`
        out.push(
          `<rect class="hover-band" x="${(left + i * band).toFixed(2)}" y="${top}" width="${band.toFixed(2)}" height="${plotHeight}" ${tooltipAttr(monthTip)}>${tooltipTitle(monthTip)}</rect>`
        )
      }

      for (const p of positions) {
        out.push(`<text class="tick" x="${p.x.toFixed(2)}" y="${bottom + 18}" text-anchor="middle">${escapeXml(p.label)}</text>`)
      }
      return out.join('\n')
    }
  })
}

export function renderLineChart({
  title = '',
  labels,
  series,
  yLabel = '',
  yLabelRight = '',
  valueSuffix = '',
  integerY = false,
  digits = undefined,
  connectNulls = false,
  height = HEIGHT
}) {
  const leftSeries = series.filter((s) => (s.axis ?? 'left') !== 'right')
  const rightSeries = series.filter((s) => s.axis === 'right')
  const leftValues = leftSeries.flatMap((s) => s.values).filter(Number.isFinite)
  const rightValues = rightSeries.flatMap((s) => s.values).filter(Number.isFinite)
  const { max: yMax, ticks } = niceScale(leftValues.length ? Math.max(0, ...leftValues) : 0)
  const tickDigits = digits !== undefined ? digits : yMax < 5 ? 1 : 0
  const rightScale = rightSeries.length
    ? niceScale(rightValues.length ? Math.max(0, ...rightValues) : 0)
    : null
  const rightAxis = rightScale
    ? {
        yMax: rightScale.max,
        ticks: rightScale.ticks,
        tickDigits: rightScale.max < 5 ? 1 : 0,
        yLabel: yLabelRight
      }
    : null
  const hasData = leftValues.length > 0 || rightValues.length > 0

  return chartShell({
    title,
    series,
    height,
    yLabel,
    yMax,
    yTicks: ticks,
    tickDigits,
    rightAxis,
    plot: ({ left, bottom, plotWidth, plotHeight, top }) => {
      const n = labels.length
      const out = []
      const xAt = (i) => (n <= 1 ? left + plotWidth / 2 : left + (i / (n - 1)) * plotWidth)
      const maxFor = (s) => ((s.axis ?? 'left') === 'right' ? rightScale.max : yMax)
      const yAt = (v, s) => bottom - (v / maxFor(s)) * plotHeight

      function seriesShown(s, value) {
        if (!Number.isFinite(value)) return '—'
        if (s.duration) return formatDurationDays(value)
        const sInteger = s.integerY ?? integerY
        const sDigits = s.digits ?? digits
        return sInteger
          ? Math.round(value).toString()
          : formatNumber(value, maxFor(s), sDigits ?? 1)
      }

      function seriesSuffix(s) {
        if (s.duration) return ''
        const suffix = s.valueSuffix ?? valueSuffix
        return suffix ? ' ' + suffix : ''
      }

      if (!hasData) {
        out.push(
          `<text class="empty" x="${left + plotWidth / 2}" y="${bottom - plotHeight / 2}" text-anchor="middle">No data for this period</text>`
        )
      }

      series.forEach((s, seriesIndex) => {
        const color = s.color ?? PALETTE[seriesIndex % PALETTE.length]
        const dash = s.dashed ? ' stroke-dasharray="5 4"' : ''
        const lineOpacity = s.dashed ? ' stroke-opacity="0.85"' : ''
        let path = ''
        let open = false
        const dots = []
        for (let i = 0; i < n; i++) {
          const value = s.values[i]
          if (!Number.isFinite(value)) {
            if (!connectNulls) open = false
            continue
          }
          const x = xAt(i)
          const y = yAt(value, s)
          if (!open) {
            path += `M${x.toFixed(2)},${y.toFixed(2)}`
            open = true
          } else {
            path += `L${x.toFixed(2)},${y.toFixed(2)}`
          }
          const tip = `${labels[i]} · ${s.name}: ${seriesShown(s, value)}${seriesSuffix(s)}`
          dots.push(
            `<circle class="dot" cx="${x.toFixed(2)}" cy="${y.toFixed(2)}" r="3" fill="${color}" ${tooltipAttr(tip)}>${tooltipTitle(tip)}</circle>`
          )
        }
        if (path) {
          out.push(`<path class="line" d="${path}" stroke="${color}"${dash}${lineOpacity}/>`)
        }
        out.push(...dots)
      })

      // One hover band per month: hovering anywhere in the chart shows that
      // month's value for every series.
      for (let i = 0; i < n; i++) {
        const xLeft = i === 0 ? left : (xAt(i - 1) + xAt(i)) / 2
        const xRight = i === n - 1 ? left + plotWidth : (xAt(i) + xAt(i + 1)) / 2
        const lines = series.map((s) => {
          const value = s.values[i]
          if (!Number.isFinite(value)) return `${s.name}: —`
          return `${s.name}: ${seriesShown(s, value)}${seriesSuffix(s)}`
        })
        const tip = `${labels[i]}\n${lines.join('\n')}`
        out.push(
          `<rect class="hover-band" x="${xLeft.toFixed(2)}" y="${top}" width="${(xRight - xLeft).toFixed(2)}" height="${plotHeight}" ${tooltipAttr(tip)}>${tooltipTitle(tip)}</rect>`
        )
      }

      const { positions } = xLabelPositions(labels, left, bottom, plotWidth, 'line')
      for (const p of positions) {
        out.push(`<text class="tick" x="${p.x.toFixed(2)}" y="${bottom + 18}" text-anchor="middle">${escapeXml(p.label)}</text>`)
      }
      return out.join('\n')
    }
  })
}
