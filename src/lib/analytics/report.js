import { readFile } from 'node:fs/promises'
import { computeStats, formatDurationDays } from './stats.js'
import {
  buildCharts,
  buildCsv,
  escapeHtml,
  fmtCount,
  fmtPct,
  renderKpis,
  renderOutcomeTable
} from './dashboard-view.js'

const BROWSER_MODULES = ['stats.js', 'charts.js', 'dashboard-view.js', 'browser-app.js']

function stripModuleSyntax(source) {
  return source
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?[ \t]*$/gm, '')
    .replace(/^export\s+/gm, '')
    .trim()
}

async function loadInlineModules() {
  const chunks = []
  for (const file of BROWSER_MODULES) {
    const source = await readFile(new URL(`./${file}`, import.meta.url), 'utf8')
    chunks.push(stripModuleSyntax(source))
  }
  return chunks.join('\n\n')
}

export function normalizeReport(report) {
  const a = report.attributes ?? {}
  const r = report.relationships ?? {}
  const severity = r.severity?.data?.attributes
  const weakness = r.weakness?.data?.attributes
  const scope = r.structured_scope?.data?.attributes
  const reporter = r.reporter?.data?.attributes
  const program = r.program?.data

  return {
    id: report.id,
    title: a.title ?? null,
    state: a.state,
    main_state: a.main_state ?? null,
    created_at: a.created_at,
    submitted_at: a.submitted_at ?? a.created_at,
    triaged_at: a.triaged_at ?? null,
    closed_at: a.closed_at ?? null,
    disclosed_at: a.disclosed_at ?? null,
    bounty_awarded_at: a.bounty_awarded_at ?? null,
    swag_awarded_at: a.swag_awarded_at ?? null,
    first_program_activity_at: a.first_program_activity_at ?? null,
    last_program_activity_at: a.last_program_activity_at ?? null,
    last_reporter_activity_at: a.last_reporter_activity_at ?? null,
    last_activity_at: a.last_activity_at ?? null,
    last_public_activity_at: a.last_public_activity_at ?? null,
    reporter_agreed_on_going_public_at: a.reporter_agreed_on_going_public_at ?? null,
    cve_ids: a.cve_ids ?? [],
    source: a.source ?? null,
    severity: severity
      ? {
          rating: severity.rating ?? 'none',
          max_severity: severity.max_severity ?? null,
          calculation_method: severity.calculation_method ?? null,
          created_at: severity.created_at ?? null
        }
      : null,
    weakness: weakness
      ? { name: weakness.name ?? null, external_id: weakness.external_id ?? null }
      : null,
    scope: scope
      ? {
          asset_identifier: scope.asset_identifier ?? null,
          asset_type: scope.asset_type ?? null,
          eligible_for_bounty: scope.eligible_for_bounty ?? false,
          max_severity: scope.max_severity ?? null
        }
      : null,
    program: program
      ? { id: program.id, handle: program.attributes?.handle ?? null }
      : null,
    reporter: reporter
      ? { username: reporter.username ?? null, reputation: reporter.reputation ?? null }
      : null,
    bounties: (r.bounties?.data ?? []).map((bounty) => ({
      id: bounty.id,
      amount: Number(bounty.attributes?.amount ?? 0),
      bonus_amount: Number(bounty.attributes?.bonus_amount ?? 0),
      awarded_amount: Number(bounty.attributes?.awarded_amount ?? 0),
      awarded_bonus_amount: Number(bounty.attributes?.awarded_bonus_amount ?? 0),
      awarded_currency: bounty.attributes?.awarded_currency ?? null,
      created_at: bounty.attributes?.created_at ?? null
    })),
    inboxes: (r.inboxes?.data ?? [])
      .map((inbox) => inbox.attributes?.name)
      .filter(Boolean)
  }
}

export function buildReportData({ program, since, until, pages, reports, fetchedAt }) {
  return {
    meta: {
      program,
      programId: reports.find((r) => r.program?.id)?.program?.id ?? null,
      fetchedAt: fetchedAt ?? new Date().toISOString(),
      since: since.toISOString(),
      until: until.toISOString(),
      pages,
      count: reports.length
    },
    reports
  }
}

export function describeSummary(stats) {
  return {
    reports: stats.totals.totalReports,
    open: stats.totals.openReports,
    closed: stats.totals.closedReports,
    published: stats.totals.published,
    duplicates: stats.totals.duplicates,
    duplicateRate: stats.totals.duplicateRate,
    months: stats.months.length,
    range: {
      since: stats.months[0],
      until: stats.months.at(-1)
    },
    triage: {
      median: formatDurationDays(stats.totals.triage.median),
      p90: formatDurationDays(stats.totals.triage.p90)
    },
    firstResponse: {
      median: formatDurationDays(stats.totals.firstResponse.median),
      p90: formatDurationDays(stats.totals.firstResponse.p90)
    },
    remediation: {
      median: formatDurationDays(stats.totals.remediation.median),
      p90: formatDurationDays(stats.totals.remediation.p90)
    }
  }
}

export async function buildReport(data, options = {}) {
  const program = data.meta?.program ?? 'hackerone'
  const safeProgram = String(program).replace(/[^a-zA-Z0-9._-]+/g, '-')
  const title = options.title ?? `HackerOne ${program} program`

  const stats = computeStats(data)
  const charts = buildCharts(stats, { includeStandalone: true })
  const csv = buildCsv(stats)

  const fetchedAt = stats.meta.fetchedAt
    ? new Date(stats.meta.fetchedAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
    : 'unknown'
  const range = `${stats.meta.since?.slice(0, 10) ?? stats.months[0]} → ${stats.meta.until?.slice(0, 10) ?? stats.months.at(-1)}`

  const sections = charts
    .map(
      (chart) => `<section class="card">
        <h2>${escapeHtml(chart.title)}</h2>
        <p class="desc">${escapeHtml(chart.description)}</p>
        <div class="chart" data-chart="${escapeHtml(chart.file)}">${chart.embeddedSvg}</div>
      </section>`
    )
    .join('\n')

  const datasetJson = JSON.stringify(data).replaceAll('<', '\\u003c')
  const inlineModules = await loadInlineModules()
  const inlineScript = `(() => {\n${inlineModules}\n\ninitDashboard()\n})()`.replace(
    /<\/script/gi,
    '<\\/script'
  )

  const dashboardFile = `${safeProgram}-dashboard.html`
  const csvFile = `${safeProgram}-monthly-stats.csv`

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)} — HackerOne analytics</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 32px 20px 64px; background: #f1f5f9; color: #0f172a;
    font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif; line-height: 1.45; }
  main { max-width: 1040px; margin: 0 auto; }
  header { margin-bottom: 24px; }
  h1 { margin: 0 0 6px; font-size: 28px; }
  .meta { color: #64748b; font-size: 13px; }
  .toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-top: 12px; }
  .toolbar label { display: flex; align-items: center; gap: 8px; background: #fff; border: 1px solid #e2e8f0;
    border-radius: 8px; padding: 6px 10px; font-size: 13px; color: #334155; box-shadow: 0 1px 2px rgba(15,23,42,.04); }
  .toolbar select { font: inherit; font-size: 13px; border: 1px solid #cbd5e1; border-radius: 6px; padding: 4px 8px;
    background: #fff; color: #0f172a; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin: 20px 0 24px; }
  .kpi { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px 16px; box-shadow: 0 1px 2px rgba(15,23,42,.04); }
  .kpi-label { font-size: 12px; color: #64748b; text-transform: uppercase; letter-spacing: .04em; }
  .kpi-value { font-size: 26px; font-weight: 650; margin-top: 4px; }
  .kpi-sub { font-size: 12px; color: #64748b; margin-top: 2px; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 18px 20px; margin: 16px 0;
    box-shadow: 0 1px 3px rgba(15,23,42,.05); }
  .card h2 { margin: 0 0 4px; font-size: 18px; }
  .desc { margin: 0 0 10px; color: #64748b; font-size: 13px; }
  .chart svg { max-width: 100%; }
  .stats-table { width: 100%; border-collapse: collapse; font-size: 13px; }
  .stats-table th, .stats-table td { padding: 7px 8px; border-bottom: 1px solid #eef2f7; text-align: left; }
  .stats-table th { color: #475569; font-weight: 600; }
  .stats-table .num { text-align: right; font-variant-numeric: tabular-nums; }
  .bar-cell { width: 40%; }
  .table-bar { background: #f1f5f9; border-radius: 4px; height: 8px; overflow: hidden; }
  .table-bar span { display: block; height: 100%; border-radius: 4px; }
  .swatch { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 7px; vertical-align: -1px; }
  .notes { font-size: 13px; color: #475569; }
  .notes li { margin: 4px 0; }
  a { color: #2563eb; }
  .chart-tooltip {
    position: fixed; z-index: 1000; pointer-events: none;
    background: rgba(15, 23, 42, .95); color: #fff; font-size: 12px; line-height: 1.45;
    padding: 8px 10px; border-radius: 8px; box-shadow: 0 6px 20px rgba(15, 23, 42, .25);
    white-space: pre-line; max-width: 320px;
  }
  .chart-tooltip[hidden] { display: none; }
</style>
</head>
<body>
<main>
  <header>
    <h1>${escapeHtml(title)} — HackerOne analytics</h1>
    <div class="meta" id="dataset-meta">Created reports ${escapeHtml(range)} · ${fmtCount(stats.totals.totalReports)} reports · data fetched ${escapeHtml(fetchedAt)}</div>
    <div class="toolbar">
      <label for="time-window">Time window
        <select id="time-window" aria-label="Time window"><option value="all">All</option></select>
      </label>
    </div>
  </header>

  <div class="kpis" id="kpis">
    ${renderKpis(stats)}
  </div>

  <section class="card">
    <h2 id="outcomes-heading">Outcomes by state (${escapeHtml(range)})</h2>
    <p class="desc" id="outcomes-desc">Current state of all ${fmtCount(stats.totals.totalReports)} reports in the selected window.</p>
    <div id="outcomes-table">${renderOutcomeTable(stats.totals.totalReports, stats.totals)}</div>
  </section>

  ${sections}

  <section class="card">
    <h2>Methodology</h2>
    <ul class="notes">
      <li><strong>Complete months</strong>: partial calendar months at the start or end of the dataset (including the current month) are excluded from all stats and charts.</li>
      <li><strong>Reports received</strong> uses <code>created_at</code>; cohorts are grouped by the month a report was created.</li>
      <li><strong>Outcomes by state</strong> reflects the current API <code>state</code> of each report in its creation-month cohort (the snapshot at fetch time), restricted to the selected time window.</li>
      <li><strong>Published</strong> means <code>disclosed_at</code> is set. It is independent of the report state.</li>
      <li><strong>Duplicate rate</strong> is reports with state <code>duplicate</code> divided by reports received in the same creation month; the dashed line uses closed reports as the denominator.</li>
      <li><strong>Triage latency</strong> is <code>triaged_at − submitted_at</code>, grouped by the month the report was triaged.</li>
      <li><strong>First response latency</strong> is <code>first_program_activity_at − submitted_at</code>, grouped by the month of first program activity.</li>
      <li><strong>Remediation latency</strong> is <code>closed_at − triaged_at</code> for reports in state <code>resolved</code>, grouped by the month the report was closed.</li>
      <li>Latency lines connect across months with no qualifying reports (markers appear only for months with data; hover shows <code>—</code> for missing values).</li>
      <li>The combined latency chart plots median and p90 triage, first-response, and remediation latency on the left axis (days) and received reports on the right axis.</li>
      <li>Latency tooltips format durations adaptively (seconds/minutes/hours/days), so short first-response times are shown accurately instead of rounding to 0 days.</li>
      <li>p90 is the 90th percentile; percentiles use linear interpolation between sorted samples.</li>
      <li>Use the <strong>Time window</strong> selector to filter by report creation date; the dashboard recomputes all statistics and redraws every chart in the browser from the embedded dataset.</li>
      <li>Monthly values for the selected window are available in <a id="csv-link" href="${escapeHtml(csvFile)}">${escapeHtml(csvFile)}</a>; individual full-range charts are saved as SVG files next to this page.</li>
    </ul>
  </section>
</main>
<div id="chart-tooltip" class="chart-tooltip" role="tooltip" hidden></div>
<script type="application/json" id="h1-dataset">${datasetJson}</script>
<script>${inlineScript}</script>
</body>
</html>
`

  return {
    stats,
    charts,
    csv,
    html,
    dashboardFile,
    csvFile,
    title,
    summary: describeSummary(stats),
    fmtPct: fmtPct(stats.totals.duplicateRate)
  }
}
