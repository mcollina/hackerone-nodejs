import { completeMonthBounds, computeStats, monthKey, shiftMonth } from './stats.js'
import {
  buildCharts,
  buildCsv,
  escapeHtml,
  fmtCount,
  renderKpis,
  renderOutcomeTable
} from './dashboard-view.js'

export function initDashboard() {
  const datasetElement = document.getElementById('h1-dataset')
  if (!datasetElement) return
  const data = JSON.parse(datasetElement.textContent)
  const meta = data.meta ?? {}
  const select = document.getElementById('time-window')
  const kpis = document.getElementById('kpis')
  const outcomesHeading = document.getElementById('outcomes-heading')
  const outcomesDesc = document.getElementById('outcomes-desc')
  const outcomesTable = document.getElementById('outcomes-table')
  const metaEl = document.getElementById('dataset-meta')
  const csvLink = document.getElementById('csv-link')
  const tooltip = document.getElementById('chart-tooltip')
  const chartContainers = Array.from(document.querySelectorAll('[data-chart]'))
  if (!select || !kpis || !outcomesDesc || !outcomesTable || !metaEl) return

  const effectiveUntil = meta.until ?? new Date().toISOString()
  const effectiveSince = meta.since ?? effectiveUntil
  const completeBounds = completeMonthBounds(effectiveSince, effectiveUntil)
  const monthCount = completeBounds.months.length
  const candidateMonths = [3, 6, 12, 24, 36, 60, 120]
  const options = candidateMonths.filter((months) => months < monthCount)
  if (monthCount > 0) options.push('all')

  function optionLabel(value) {
    if (value === 'all') return `All (${monthCount} complete months)`
    const months = Number(value)
    const names = { 3: 'Last 3 months', 6: 'Last 6 months', 12: 'Last 12 months (1 year)', 24: 'Last 24 months (2 years)', 36: 'Last 36 months (3 years)', 60: 'Last 60 months (5 years)' }
    return names[months] ?? `Last ${months} months`
  }

  select.innerHTML = options
    .map((value) => `<option value="${value}">${escapeHtml(optionLabel(value))}</option>`)
    .join('')
  select.value = options.includes('all') ? 'all' : String(options[options.length - 1] ?? 'all')

  const fetchedAt = meta.fetchedAt
    ? new Date(meta.fetchedAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
    : 'unknown'
  let csvBlobUrl = null

  function statsForSelection(value) {
    if (value === 'all' || !value) return computeStats(data)
    const lastCompleteMonth = monthKey(new Date(completeBounds.endExclusiveTime - 1))
    const startKey = shiftMonth(lastCompleteMonth, -(Number(value) - 1))
    const startIso = `${startKey}-01T00:00:00.000Z`
    const endIso = new Date(completeBounds.endExclusiveTime).toISOString()
    const reports = (data.reports ?? []).filter((report) => {
      if (!report.created_at) return false
      return report.created_at >= startIso && report.created_at < endIso
    })
    return computeStats({
      meta: { ...meta, since: startIso },
      reports
    })
  }

  function updateView(value) {
    const stats = statsForSelection(value)
    kpis.innerHTML = renderKpis(stats)
    outcomesDesc.textContent = `Current state of all ${fmtCount(stats.totals.totalReports)} reports in the selected window.`
    outcomesTable.innerHTML = renderOutcomeTable(stats.totals.totalReports, stats.totals)

    const sinceLabel = stats.meta.since
      ? stats.meta.since.slice(0, 10)
      : stats.months[0] ?? ''
    const untilLabel = stats.meta.until
      ? stats.meta.until.slice(0, 10)
      : stats.months[stats.months.length - 1] ?? ''
    metaEl.textContent = `Created reports ${sinceLabel} → ${untilLabel} · ${fmtCount(stats.totals.totalReports)} reports · data fetched ${fetchedAt}`
    if (outcomesHeading) {
      outcomesHeading.textContent = `Outcomes by state (${sinceLabel} → ${untilLabel})`
    }

    const charts = buildCharts(stats, { includeStandalone: false })
    for (const chart of charts) {
      const container = chartContainers.find(
        (element) => element.getAttribute('data-chart') === chart.file
      )
      if (!container) continue
      container.innerHTML = chart.embeddedSvg
      // The dashboard uses its own immediate tooltip; drop the native SVG
      // <title> elements so the browser does not show a second delayed one.
      container.querySelectorAll('title').forEach((node) => node.remove())
    }

    const csv = buildCsv(stats)
    if (csvBlobUrl) URL.revokeObjectURL(csvBlobUrl)
    csvBlobUrl = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    if (csvLink) {
      csvLink.href = csvBlobUrl
      const program = String(meta.program ?? 'hackerone').replace(/[^a-zA-Z0-9._-]+/g, '-')
      csvLink.download = `${program}-monthly-stats-${value}.csv`
    }
  }

  if (tooltip) {
    let active = null
    const hideTooltip = () => {
      active = null
      tooltip.hidden = true
    }
    const placeTooltip = (event) => {
      const pad = 14
      const rect = tooltip.getBoundingClientRect()
      let x = event.clientX + pad
      let y = event.clientY + pad
      if (x + rect.width > window.innerWidth - 8) x = event.clientX - rect.width - pad
      if (y + rect.height > window.innerHeight - 8) y = event.clientY - rect.height - pad
      tooltip.style.left = Math.max(8, x) + 'px'
      tooltip.style.top = Math.max(8, y) + 'px'
    }
    document.addEventListener('pointermove', (event) => {
      const target = event.target instanceof Element ? event.target.closest('[data-tooltip]') : null
      if (!target) {
        if (active) hideTooltip()
        return
      }
      const text = target.getAttribute('data-tooltip')
      if (!text) {
        if (active) hideTooltip()
        return
      }
      if (active !== target) {
        active = target
        tooltip.textContent = text
        tooltip.hidden = false
      }
      placeTooltip(event)
    })
    document.addEventListener('pointerleave', hideTooltip)
    document.documentElement.addEventListener('pointerleave', hideTooltip)
    window.addEventListener('blur', hideTooltip)
    window.addEventListener('scroll', hideTooltip, true)
  }

  select.addEventListener('change', () => updateView(select.value))
  updateView(select.value)
}
