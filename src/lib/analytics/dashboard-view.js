import { formatDurationDays, STATE_ORDER } from './stats.js'
import {
  renderBarChart,
  renderLineChart,
  renderStackedBarChart,
  STATE_COLORS
} from './charts.js'

export function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function fmtDays(value) {
  return formatDurationDays(value)
}

export function fmtPct(value) {
  if (value == null || !Number.isFinite(value)) return '—'
  return `${value.toFixed(1)}%`
}

export function fmtCount(value) {
  return new Intl.NumberFormat('en-US').format(value)
}

function round(value, digits = 2) {
  if (value == null || !Number.isFinite(value)) return ''
  return Number(value.toFixed(digits))
}

function csvCell(value) {
  const text = value == null ? '' : String(value)
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`
  return text
}

export function buildCsv(stats) {
  const headers = [
    'month',
    'received',
    ...STATE_ORDER.map((state) => `outcome_${state.replace(/[^a-z0-9]+/gi, '_')}`),
    'closed',
    'published_disclosed_in_month',
    'published_in_created_cohort',
    'published_rate_pct',
    'duplicates',
    'duplicate_rate_pct',
    'duplicate_share_of_closed_pct',
    'triage_count',
    'triage_median_days',
    'triage_p90_days',
    'first_response_count',
    'first_response_median_days',
    'first_response_p90_days',
    'remediation_count',
    'remediation_median_days',
    'remediation_p90_days',
    'resolution_count',
    'resolution_median_days',
    'resolution_p90_days',
    'bounty_awarded_usd'
  ]

  const rows = stats.monthly.map((m) => [
    m.month,
    m.received,
    ...STATE_ORDER.map((state) => m.outcomes[state] ?? 0),
    m.closed,
    m.published,
    m.disclosedInCohort,
    round(m.publishedRate),
    m.duplicates,
    round(m.duplicateRate),
    round(m.duplicateShareOfClosed),
    m.triageCount,
    round(m.triageMedian),
    round(m.triageP90),
    m.firstResponseCount,
    round(m.firstResponseMedian),
    round(m.firstResponseP90),
    m.remediationCount,
    round(m.remediationMedian),
    round(m.remediationP90),
    m.resolutionCount,
    round(m.resolutionMedian),
    round(m.resolutionP90),
    round(m.bounty)
  ])

  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\n') + '\n'
}

export function renderOutcomeTable(total, totals) {
  const rows = STATE_ORDER.map((state) => {
    const count = totals.stateTotals[state] ?? 0
    const pct = total ? (count / total) * 100 : 0
    const color = STATE_COLORS[state] ?? '#64748b'
    return `<tr>
      <td><span class="swatch" style="background:${color}"></span>${escapeHtml(state)}</td>
      <td class="num">${fmtCount(count)}</td>
      <td class="num">${pct.toFixed(1)}%</td>
      <td class="bar-cell"><div class="table-bar"><span style="width:${pct.toFixed(1)}%;background:${color}"></span></div></td>
    </tr>`
  }).join('\n')
  return `<table class="stats-table">
    <thead><tr><th>State</th><th class="num">Reports</th><th class="num">Share</th><th>Distribution</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`
}

export function renderKpis(stats) {
  const t = stats.totals
  const cards = [
    ['Reports received', fmtCount(t.totalReports)],
    ['Open', fmtCount(t.openReports)],
    ['Closed', fmtCount(t.closedReports)],
    ['Resolved', fmtCount(t.resolved)],
    ['Published (disclosed)', fmtCount(t.published), fmtPct(t.publishedRate) + ' of reports'],
    ['Duplicate rate', fmtPct(t.duplicateRate), `${fmtCount(t.duplicates)} duplicates`],
    ['Median triage latency', fmtDays(t.triage.median), `p90 ${fmtDays(t.triage.p90)}`],
    ['Median remediation latency', fmtDays(t.remediation.median), `p90 ${fmtDays(t.remediation.p90)}`]
  ]
  return cards
    .map(
      ([label, value, sub]) => `<div class="kpi">
        <div class="kpi-label">${escapeHtml(label)}</div>
        <div class="kpi-value">${escapeHtml(value)}</div>
        ${sub ? `<div class="kpi-sub">${escapeHtml(sub)}</div>` : ''}
      </div>`
    )
    .join('\n')
}

const CHART_TITLES = {
  'reports-received-by-month.svg': 'Reports received per month',
  'outcomes-by-created-month.svg': 'Outcomes by report creation month',
  'published-by-disclosure-month.svg': 'Published reports per month',
  'published-rate-by-created-month.svg': 'Published rate by creation month',
  'duplicate-rate-by-created-month.svg': 'Duplicate rate by creation month',
  'latency-and-received-reports.svg': 'Latency and received reports over time'
}

export function chartTitleForFile(fileName) {
  return CHART_TITLES[fileName] ?? fileName
}

export function buildCharts(stats, { includeStandalone = true } = {}) {
  const labels = stats.months
  const monthly = stats.monthly
  const seriesForState = STATE_ORDER.map((state) => ({
    name: state,
    color: STATE_COLORS[state],
    values: monthly.map((m) => m.outcomes[state] ?? 0)
  }))

  const charts = [
    {
      file: 'reports-received-by-month.svg',
      description: 'Number of reports submitted to the program each month (by created_at).',
      render: (chartTitle) =>
        renderBarChart({
          title: chartTitle,
          labels,
          values: monthly.map((m) => m.received),
          color: '#2563eb',
          yLabel: 'Reports',
          tooltipPrefix: 'Reports received'
        })
    },
    {
      file: 'outcomes-by-created-month.svg',
      description:
        'Current state of reports grouped by the month they were received. Stacked bars show how each cohort ended up (or where it still is).',
      render: (chartTitle) =>
        renderStackedBarChart({
          title: chartTitle,
          labels,
          series: seriesForState,
          yLabel: 'Reports'
        })
    },
    {
      file: 'published-by-disclosure-month.svg',
      description: 'Reports that became public (disclosed_at) each month.',
      render: (chartTitle) =>
        renderBarChart({
          title: chartTitle,
          labels,
          values: monthly.map((m) => m.published),
          color: '#0d9488',
          yLabel: 'Reports',
          tooltipPrefix: 'Published'
        })
    },
    {
      file: 'published-rate-by-created-month.svg',
      description:
        'Share of each monthly submission cohort that has been publicly disclosed (published).',
      render: (chartTitle) =>
        renderLineChart({
          title: chartTitle,
          labels,
          series: [
            {
              name: 'Published (cohort %)',
              color: '#0d9488',
              values: monthly.map((m) => m.publishedRate)
            }
          ],
          yLabel: 'Percent',
          valueSuffix: '%',
          digits: 1
        })
    },
    {
      file: 'duplicate-rate-by-created-month.svg',
      description:
        'Duplicate rate per monthly submission cohort: duplicates as a share of reports received (solid) and as a share of closed reports in that cohort (dashed).',
      render: (chartTitle) =>
        renderLineChart({
          title: chartTitle,
          labels,
          series: [
            {
              name: 'Duplicate / received (%)',
              color: '#475569',
              values: monthly.map((m) => m.duplicateRate)
            },
            {
              name: 'Duplicate / closed (%)',
              color: '#94a3b8',
              dashed: true,
              values: monthly.map((m) => m.duplicateShareOfClosed)
            }
          ],
          yLabel: 'Percent',
          valueSuffix: '%',
          digits: 1
        })
    },
    {
      file: 'latency-and-received-reports.svg',
      description:
        'Median and p90 triage, first-response, and remediation latency (left axis, days) plotted against the number of reports received each month (right axis). Triage latency is submitted → triaged; first response is submitted → first program activity; remediation is triaged → closed as resolved.',
      render: (chartTitle) =>
        renderLineChart({
          title: chartTitle,
          labels,
          height: 430,
          series: [
            {
              name: 'Received reports',
              axis: 'right',
              color: '#0f172a',
              values: monthly.map((m) => m.received),
              integerY: true,
              valueSuffix: 'reports'
            },
            {
              name: 'Median triage',
              color: '#2563eb',
              values: monthly.map((m) => m.triageMedian),
              duration: true
            },
            {
              name: 'p90 triage',
              color: '#93c5fd',
              dashed: true,
              values: monthly.map((m) => m.triageP90),
              duration: true
            },
            {
              name: 'Median first response',
              color: '#7c3aed',
              values: monthly.map((m) => m.firstResponseMedian),
              duration: true
            },
            {
              name: 'p90 first response',
              color: '#c4b5fd',
              dashed: true,
              values: monthly.map((m) => m.firstResponseP90),
              duration: true
            },
            {
              name: 'Median remediation',
              color: '#16a34a',
              values: monthly.map((m) => m.remediationMedian),
              duration: true
            },
            {
              name: 'p90 remediation',
              color: '#86efac',
              dashed: true,
              values: monthly.map((m) => m.remediationP90),
              duration: true
            }
          ],
          yLabel: 'Latency (days)',
          yLabelRight: 'Received reports',
          digits: 1,
          connectNulls: true
        })
    }
  ]

  return charts.map((chart) => {
    const chartTitle = chartTitleForFile(chart.file)
    return {
      file: chart.file,
      title: chartTitle,
      description: chart.description,
      standaloneSvg: includeStandalone ? chart.render(chartTitle) : null,
      embeddedSvg: chart.render('')
    }
  })
}
