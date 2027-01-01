import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  completeMonthBounds,
  computeStats,
  formatDurationDays,
  percentile,
} from '../../src/lib/analytics/stats.js';
import { renderLineChart } from '../../src/lib/analytics/charts.js';
import { buildCharts } from '../../src/lib/analytics/dashboard-view.js';
import {
  buildReport,
  normalizeReport,
} from '../../src/lib/analytics/report.js';

const rawReport = (
  id: string,
  attributes: Record<string, unknown>,
  severity = 'medium'
) => ({
  id,
  type: 'report',
  attributes: {
    title: `Report ${id}`,
    state: 'new',
    created_at: '2024-01-01T00:00:00.000Z',
    submitted_at: '2024-01-01T00:00:00.000Z',
    vulnerability_information: '',
    triaged_at: null,
    closed_at: null,
    last_activity_at: null,
    first_program_activity_at: null,
    severity_rating: severity,
    ...attributes,
  },
  relationships: {
    program: {
      data: {
        id: 'p1',
        type: 'program',
        attributes: { handle: 'acme' },
      },
    },
    severity: {
      data: { id: 's1', type: 'severity', attributes: { rating: severity } },
    },
  },
});

describe('Analytics stats', () => {
  it('rounds dataset bounds to complete calendar months', () => {
    assert.deepStrictEqual(
      completeMonthBounds(
        '2024-01-01T00:00:00.000Z',
        '2024-03-01T00:00:00.000Z'
      ).months,
      ['2024-01', '2024-02']
    );
    assert.deepStrictEqual(
      completeMonthBounds(
        '2024-01-15T00:00:00.000Z',
        '2024-03-15T00:00:00.000Z'
      ).months,
      ['2024-02']
    );
    assert.deepStrictEqual(
      completeMonthBounds(
        '2024-01-01T00:00:00.000Z',
        '2024-01-15T00:00:00.000Z'
      ).months,
      []
    );
  });

  it('formats durations adaptively', () => {
    assert.strictEqual(formatDurationDays(30 / 86400), '30 sec');
    assert.strictEqual(formatDurationDays(60 / 86400), '1 min');
    assert.strictEqual(formatDurationDays(3600 / 86400), '1 h');
    assert.strictEqual(formatDurationDays(1), '1 d');
    assert.strictEqual(formatDurationDays(10), '10 d');
    assert.strictEqual(formatDurationDays(null), '—');
  });

  it('computes percentiles with linear interpolation', () => {
    assert.strictEqual(percentile([], 50), null);
    assert.strictEqual(percentile([5], 90), 5);
    assert.strictEqual(percentile([1, 2, 3, 4], 50), 2.5);
    assert.strictEqual(percentile([1, 2, 3, 4], 90), 3.7);
  });

  it('computes totals, outcomes, and latencies by complete month', () => {
    const rawReports = [
      rawReport('1', {
        state: 'resolved',
        created_at: '2024-01-10T00:00:00.000Z',
        submitted_at: '2024-01-10T00:00:00.000Z',
        triaged_at: '2024-01-11T00:00:00.000Z',
        closed_at: '2024-01-15T00:00:00.000Z',
        disclosed_at: '2024-02-01T00:00:00.000Z',
        first_program_activity_at: '2024-01-10T01:00:00.000Z',
      }, 'high'),
      rawReport('2', {
        state: 'duplicate',
        created_at: '2024-01-20T00:00:00.000Z',
        submitted_at: '2024-01-20T00:00:00.000Z',
        closed_at: '2024-01-21T00:00:00.000Z',
      }, 'medium'),
      rawReport('3', {
        state: 'new',
        created_at: '2024-02-05T00:00:00.000Z',
        submitted_at: '2024-02-05T00:00:00.000Z',
        first_program_activity_at: '2024-02-05T00:30:00.000Z',
      }, 'low'),
      rawReport('4', {
        state: 'resolved',
        created_at: '2024-02-06T00:00:00.000Z',
        submitted_at: '2024-02-06T00:00:00.000Z',
        triaged_at: '2024-02-07T00:00:00.000Z',
        closed_at: '2024-02-11T00:00:00.000Z',
        disclosed_at: '2024-02-20T00:00:00.000Z',
        first_program_activity_at: '2024-02-06T00:00:00.000Z',
      }, 'high'),
    ];
    // Created in a partial month (March) and therefore excluded.
    rawReports.push(
      rawReport('5', {
        state: 'resolved',
        created_at: '2024-03-01T00:00:00.000Z',
        submitted_at: '2024-03-01T00:00:00.000Z',
      })
    );

    const data = {
      meta: {
        program: 'acme',
        since: '2024-01-01T00:00:00.000Z',
        until: '2024-03-01T00:00:00.000Z',
        fetchedAt: '2024-03-02T00:00:00.000Z',
      },
      reports: rawReports.map((report) => normalizeReport(report)),
    };
    const stats = computeStats(data);

    assert.deepStrictEqual(stats.months, ['2024-01', '2024-02']);
    assert.strictEqual(stats.totals.totalReports, 4);
    assert.strictEqual(stats.totals.openReports, 1);
    assert.strictEqual(stats.totals.closedReports, 3);
    assert.strictEqual(stats.totals.published, 2);
    assert.strictEqual(stats.totals.duplicates, 1);
    assert.strictEqual(stats.totals.duplicateRate, 25);
    assert.strictEqual(stats.totals.triage.count, 2);
    assert.strictEqual(stats.totals.triage.median, 1);
    assert.strictEqual(stats.totals.remediation.count, 2);
    assert.strictEqual(stats.totals.remediation.median, 4);
    assert.strictEqual(stats.totals.firstResponse.count, 3);
  });
});

describe('Analytics charts and report', () => {
  it('connects latency lines across missing months when connectNulls is enabled', () => {
    const options = {
      labels: ['2024-01', '2024-02', '2024-03'],
      series: [
        {
          name: 'Triage median',
          values: [2, null, 4],
          duration: true,
          color: '#2563eb',
        },
      ],
    };
    const connected = renderLineChart({ ...options, connectNulls: true });
    const broken = renderLineChart({ ...options, connectNulls: false });

    const connectedPath = connected.match(/<path class="line" d="([^"]+)"/)?.[1] ?? '';
    const brokenPath = broken.match(/<path class="line" d="([^"]+)"/)?.[1] ?? '';
    assert.strictEqual((connectedPath.match(/M/g) ?? []).length, 1);
    assert.strictEqual((connectedPath.match(/L/g) ?? []).length, 1);
    assert.strictEqual((brokenPath.match(/M/g) ?? []).length, 2);
    assert.strictEqual((connected.match(/class="hover-band"/g) ?? []).length, 3);
    assert.match(connected, /Triage median: —/);
  });

  it('builds all report charts, CSV, and a runnable inline dashboard script', async () => {
    const rawReports = [
      rawReport('1', {
        state: 'resolved',
        created_at: '2024-01-10T00:00:00.000Z',
        submitted_at: '2024-01-10T00:00:00.000Z',
        triaged_at: '2024-01-11T00:00:00.000Z',
        closed_at: '2024-01-15T00:00:00.000Z',
        disclosed_at: '2024-02-01T00:00:00.000Z',
        first_program_activity_at: '2024-01-10T00:15:00.000Z',
      }, 'high'),
      rawReport('2', {
        state: 'new',
        created_at: '2024-02-05T00:00:00.000Z',
        submitted_at: '2024-02-05T00:00:00.000Z',
        first_program_activity_at: '2024-02-05T00:30:00.000Z',
      }, 'low'),
    ];
    const reports = rawReports.map((report) => normalizeReport(report));
    const data = {
      meta: {
        program: 'acme',
        since: '2024-01-01T00:00:00.000Z',
        until: '2024-03-01T00:00:00.000Z',
        fetchedAt: '2024-03-02T00:00:00.000Z',
        pages: 1,
        count: reports.length,
      },
      reports,
    };

    const stats = computeStats(data);
    assert.strictEqual(buildCharts(stats).length, 6);

    const report = await buildReport(data);
    assert.strictEqual(report.dashboardFile, 'acme-dashboard.html');
    assert.strictEqual(report.csvFile, 'acme-monthly-stats.csv');
    assert.strictEqual(report.charts.length, 6);
    assert.strictEqual(report.summary.reports, 2);
    assert.match(report.html, /HackerOne acme program — HackerOne analytics/);
    assert.match(report.html, /id="h1-dataset"/);
    assert.ok(report.html.includes('"program":"acme"'));
    assert.match(report.csv, /^month,/);

    const script = report.html.match(/<script>([\s\S]*?)<\/script>\s*<\/body>/)?.[1];
    assert.ok(script);
    assert.doesNotMatch(script, /^\s*(?:import|export)\s/m);
    assert.doesNotThrow(() => new Function(script));
    assert.match(script, /initDashboard\(\)/);

    const custom = await buildReport(data, { title: 'Acme security' });
    assert.match(custom.html, /Acme security — HackerOne analytics/);
  });
});
