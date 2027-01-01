import { describe, it } from 'node:test';
import assert from 'node:assert';
import { createServer, type Server } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import vm from 'node:vm';
import type { AddressInfo } from 'node:net';

const execFileAsync = promisify(execFile);
const cliPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../src/cli/index.ts'
);

const CHART_FILES = [
  'reports-received-by-month.svg',
  'outcomes-by-created-month.svg',
  'published-by-disclosure-month.svg',
  'published-rate-by-created-month.svg',
  'duplicate-rate-by-created-month.svg',
  'latency-and-received-reports.svg',
];

function fixtureReports() {
  return Array.from({ length: 14 }, (_, index) => {
    const created = new Date(Date.UTC(2024, index, 10, 12, 0, 0));
    const closed = new Date(created.getTime() + 3 * 86_400_000);
    const state = index % 3 === 0 ? 'resolved' : index % 3 === 1 ? 'duplicate' : 'new';
    const triagedAt =
      state === 'resolved'
        ? new Date(created.getTime() + 86_400_000).toISOString()
        : null;
    const closedAt =
      state === 'resolved' || state === 'duplicate' ? closed.toISOString() : null;
    const disclosedAt =
      state === 'resolved' && index % 2 === 0
        ? new Date(created.getTime() + 10 * 86_400_000).toISOString()
        : null;
    const firstProgramActivity = new Date(
      created.getTime() + (state === 'new' ? 45 * 60_000 : 20 * 60_000)
    ).toISOString();

    return {
      id: String(1000 + index),
      type: 'report',
      attributes: {
        title: `Report ${index + 1}`,
        state,
        created_at: created.toISOString(),
        submitted_at: created.toISOString(),
        vulnerability_information: 'Fixture report',
        triaged_at: triagedAt,
        closed_at: closedAt,
        disclosed_at: disclosedAt,
        last_activity_at: firstProgramActivity,
        first_program_activity_at: firstProgramActivity,
        severity_rating: index % 2 === 0 ? 'high' : 'medium',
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
          data: {
            id: `s${index}`,
            type: 'severity',
            attributes: { rating: index % 2 === 0 ? 'high' : 'medium' },
          },
        },
      },
    };
  });
}

type Listener = (event: Record<string, unknown>) => void;

class FakeElement {
  value = '';
  innerHTML = '';
  textContent = '';
  hidden = false;
  href = '';
  download = '';
  style: Record<string, string> = {};
  titleRemovals = 0;
  readonly attrs: Record<string, string>;
  readonly listeners = new Map<string, Listener[]>();

  constructor(attrs: Record<string, string> = {}) {
    this.attrs = attrs;
  }

  addEventListener(type: string, listener: Listener): void {
    const bucket = this.listeners.get(type) ?? [];
    bucket.push(listener);
    this.listeners.set(type, bucket);
  }

  dispatch(type: string, event: Record<string, unknown>): void {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }

  getBoundingClientRect(): { width: number; height: number } {
    return { width: 200, height: 40 };
  }

  querySelectorAll(selector: string): Array<{ remove(): void }> {
    if (selector !== 'title') return [];
    const count = (this.innerHTML.match(/<title>/g) ?? []).length;
    return Array.from({ length: count }, () => ({
      remove: () => {
        this.titleRemovals++;
      },
    }));
  }

  closest(selector: string): FakeElement | null {
    if (selector === '[data-tooltip]' && this.attrs['data-tooltip'] !== undefined) {
      return this;
    }
    return null;
  }
}

async function closeServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

describe('Dashboard E2E', () => {
  it('generates a dashboard and updates charts, KPIs, CSV, and tooltip in the browser runtime', async () => {
    const reports = fixtureReports();
    const server = createServer((req, res) => {
      const path = req.url ?? '';
      if (req.method === 'GET' && path.startsWith('/v1/reports')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            data: reports,
            links: { self: path },
          })
        );
        return;
      }
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ errors: [{ detail: `Not found: ${req.method} ${path}` }] }));
    });

    const tmp = await mkdtemp(join(tmpdir(), 'hackerone-dashboard-e2e-'));
    try {
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${address.port}/v1`;
      const outDir = join(tmp, 'analytics');

      const { stdout, stderr } = await execFileAsync(
        'node',
        [
          cliPath,
          'reports',
          'analytics',
          '--program',
          'acme',
          '--since',
          '2024-01-01T00:00:00Z',
          '--until',
          '2025-03-01T00:00:00Z',
          '--output-dir',
          outDir,
          '--json',
        ],
        {
          env: {
            ...process.env,
            HACKERONE_API_IDENTIFIER: 'test',
            HACKERONE_API_TOKEN: 'test-token',
            HACKERONE_BASE_URL: baseUrl,
          },
        }
      );
      assert.strictEqual(String(stderr), '');
      const summary = JSON.parse(String(stdout));
      assert.strictEqual(summary.summary.reports, 14);
      assert.strictEqual(summary.summary.months, 14);
      assert.strictEqual(summary.charts.length, 6);

      const files = await readdir(outDir);
      for (const file of CHART_FILES) {
        assert.ok(files.includes(file), `missing ${file}`);
      }

      const html = await readFile(join(outDir, 'acme-dashboard.html'), 'utf8');
      const datasetJson = html.match(
        /<script type="application\/json" id="h1-dataset">([\s\S]*?)<\/script>/
      )?.[1];
      const clientScript = html.match(
        /<script>([\s\S]*?)<\/script>\s*<\/body>/
      )?.[1];
      assert.ok(datasetJson, 'dataset script missing');
      assert.ok(clientScript, 'dashboard runtime script missing');
      assert.match(html, /<title>HackerOne acme program — HackerOne analytics<\/title>/);

      const elements: Record<string, FakeElement> = {
        'h1-dataset': new FakeElement(),
        'time-window': new FakeElement(),
        kpis: new FakeElement(),
        'outcomes-heading': new FakeElement(),
        'outcomes-desc': new FakeElement(),
        'outcomes-table': new FakeElement(),
        'dataset-meta': new FakeElement(),
        'csv-link': new FakeElement(),
        'chart-tooltip': new FakeElement(),
      };
      elements['h1-dataset'].textContent = datasetJson;
      const containers = CHART_FILES.map(
        (file) => new FakeElement({ 'data-chart': file })
      );

      const documentListeners = new Map<string, Listener[]>();
      const documentStub = {
        getElementById: (id: string) => elements[id] ?? null,
        querySelectorAll: (selector: string) =>
          selector === '[data-chart]' ? containers : [],
        addEventListener: (type: string, listener: Listener) => {
          const bucket = documentListeners.get(type) ?? [];
          bucket.push(listener);
          documentListeners.set(type, bucket);
        },
        documentElement: new FakeElement(),
      };
      const windowStub = {
        innerWidth: 1200,
        innerHeight: 800,
        addEventListener: () => {},
      };

      let csvText = '';
      const createdUrls: string[] = [];
      const revokedUrls: string[] = [];
      class FakeBlob {
        readonly parts: string[];
        constructor(parts: string[]) {
          this.parts = parts;
        }
      }
      const urlStub = {
        createObjectURL: (blob: FakeBlob) => {
          csvText = blob.parts.join('');
          const url = `blob:dashboard-${createdUrls.length + 1}`;
          createdUrls.push(url);
          return url;
        },
        revokeObjectURL: (url: string) => {
          revokedUrls.push(url);
        },
      };

      const sandbox = {
        document: documentStub,
        window: windowStub,
        Element: FakeElement,
        URL: urlStub,
        Blob: FakeBlob,
      };
      vm.createContext(sandbox);
      vm.runInContext(clientScript, sandbox);

      const countHoverBands = (html: string) =>
        (html.match(/class="hover-band"/g) ?? []).length;
      const receivedChart = containers.find(
        (container) =>
          container.getAttribute('data-chart') === 'reports-received-by-month.svg'
      );
      assert.ok(receivedChart);

      const optionMatches = Array.from(
        elements['time-window'].innerHTML.matchAll(
          /<option value="([^"]+)">([^<]+)<\/option>/g
        ),
        (match) => ({ value: match[1], label: match[2] })
      );
      assert.deepStrictEqual(optionMatches, [
        { value: '3', label: 'Last 3 months' },
        { value: '6', label: 'Last 6 months' },
        { value: '12', label: 'Last 12 months (1 year)' },
        { value: 'all', label: 'All (14 complete months)' },
      ]);
      assert.strictEqual(elements['time-window'].value, 'all');
      assert.match(
        elements['dataset-meta'].textContent,
        /Created reports 2024-01-01 → 2025-02-28 · 14 reports/
      );
      assert.strictEqual(
        elements['outcomes-heading'].textContent,
        'Outcomes by state (2024-01-01 → 2025-02-28)'
      );
      assert.match(elements['outcomes-desc'].textContent, /14 reports/);
      assert.strictEqual(countHoverBands(receivedChart.innerHTML), 14);
      assert.match(receivedChart.innerHTML, /data-tooltip="[^"]+"/);
      for (const container of containers) {
        assert.ok(container.titleRemovals > 0, 'native SVG titles should be removed');
      }
      assert.strictEqual(elements['csv-link'].download, 'acme-monthly-stats-all.csv');
      assert.strictEqual(csvText.trim().split('\n').length, 15);
      assert.strictEqual(createdUrls.length, 1);

      elements['time-window'].value = '12';
      elements['time-window'].dispatch('change', {});

      assert.match(
        elements['dataset-meta'].textContent,
        /Created reports 2024-03-01 → 2025-02-28 · 12 reports/
      );
      assert.strictEqual(
        elements['outcomes-heading'].textContent,
        'Outcomes by state (2024-03-01 → 2025-02-28)'
      );
      assert.match(elements['outcomes-desc'].textContent, /12 reports/);
      assert.strictEqual(countHoverBands(receivedChart.innerHTML), 12);
      assert.strictEqual(
        elements['csv-link'].download,
        'acme-monthly-stats-12.csv'
      );
      assert.strictEqual(csvText.trim().split('\n').length, 13);
      assert.strictEqual(elements['csv-link'].href, 'blob:dashboard-2');
      assert.deepStrictEqual(revokedUrls, ['blob:dashboard-1']);

      const tooltipTarget = new FakeElement({
        'data-tooltip': '2024-03\nReports received: 1',
      });
      for (const listener of documentListeners.get('pointermove') ?? []) {
        listener({ target: tooltipTarget, clientX: 100, clientY: 100 });
      }
      assert.strictEqual(elements['chart-tooltip'].hidden, false);
      assert.match(elements['chart-tooltip'].textContent, /2024-03/);
      for (const listener of documentListeners.get('pointerleave') ?? []) {
        listener({});
      }
      assert.strictEqual(elements['chart-tooltip'].hidden, true);
    } finally {
      await closeServer(server).catch(() => {});
      await rm(tmp, { recursive: true, force: true });
    }
  });
});
