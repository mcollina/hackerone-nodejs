import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { HackerOneClient } from '../../lib/client.ts';
import { listReports } from '../../lib/reports.ts';
import {
  buildReport,
  buildReportData,
  normalizeReport,
} from '../../lib/analytics/report.js';
import { printJson } from '../output.ts';

export interface AnalyticsOptions {
  program: string;
  years?: number;
  since?: string;
  until?: string;
  outputDir?: string;
  title?: string;
  json?: boolean;
}

function dateFromYears(years: number): Date {
  const d = new Date();
  d.setUTCFullYear(d.getUTCFullYear() - years);
  return d;
}

export async function runReportsAnalytics(
  client: HackerOneClient,
  options: AnalyticsOptions
): Promise<void> {
  const program = options.program;
  const outputDir = resolve(options.outputDir ?? `./${program}-analytics`);

  const until = options.until ? new Date(options.until) : new Date();
  if (Number.isNaN(until.getTime())) {
    throw new Error(`Invalid --until date: ${options.until}`);
  }

  const since = options.since
    ? new Date(options.since)
    : dateFromYears(options.years ?? 3);
  if (Number.isNaN(since.getTime())) {
    throw new Error(`Invalid --since date: ${options.since}`);
  }

  if (since >= until) {
    throw new Error('--since must be before --until');
  }

  const sinceIso = since.toISOString();
  const untilIso = until.toISOString();
  const fetchedAt = new Date().toISOString();

  if (!options.json) {
    console.log(
      `Fetching reports from ${program} created ${sinceIso} .. ${untilIso}...`
    );
  }

  const reports: ReturnType<typeof normalizeReport>[] = [];
  let pages = 0;
  let page = 1;
  while (true) {
    const response = await listReports(client, {
      program,
      createdAfter: sinceIso,
      createdBefore: untilIso,
      page,
      pageSize: 100,
    });
    pages++;
    for (const report of response.data) {
      reports.push(normalizeReport(report));
    }
    if (!options.json) {
      console.log(
        `  page ${pages}: ${response.data.length} reports (total ${reports.length})`
      );
    }
    if (!response.links.next) break;
    page++;
  }

  const data = buildReportData({
    program,
    since,
    until,
    pages,
    reports,
    fetchedAt,
  });
  const report = await buildReport(data, { title: options.title });

  await mkdir(outputDir, { recursive: true });
  for (const chart of report.charts) {
    await writeFile(join(outputDir, chart.file), chart.standaloneSvg + '\n');
  }
  await writeFile(join(outputDir, report.csvFile), report.csv);
  await writeFile(join(outputDir, report.dashboardFile), report.html);

  const dashboardPath = join(outputDir, report.dashboardFile);

  if (options.json) {
    printJson({
      program,
      outputDir,
      dashboard: dashboardPath,
      csv: join(outputDir, report.csvFile),
      charts: report.charts.map((chart: { file: string }) =>
        join(outputDir, chart.file)
      ),
      summary: report.summary,
    });
    return;
  }

  console.log(
    `Wrote ${report.charts.length} SVG charts, CSV, and dashboard to ${outputDir}`
  );
  console.log(`Dashboard: ${dashboardPath}`);
  console.log(
    `Reports: ${report.summary.reports} (open ${report.summary.open}, closed ${report.summary.closed}), ` +
      `published ${report.summary.published}, duplicates ${report.summary.duplicates} (${report.summary.duplicateRate.toFixed(1)}%)`
  );
  console.log(
    `Median triage: ${report.summary.triage.median} (p90 ${report.summary.triage.p90}); ` +
      `median remediation: ${report.summary.remediation.median} (p90 ${report.summary.remediation.p90})`
  );
}
