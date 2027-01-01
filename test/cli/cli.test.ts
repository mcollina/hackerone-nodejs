import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert';
import {
  createServer,
  type Server,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import type { AddressInfo } from 'node:net';

const execFileAsync = promisify(execFile);
const cliPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../src/cli/index.ts'
);

const analyticsReports = [
  {
    id: '101',
    type: 'report',
    attributes: {
      title: 'Resolved report',
      state: 'resolved',
      created_at: '2024-01-10T00:00:00.000Z',
      submitted_at: '2024-01-10T00:00:00.000Z',
      vulnerability_information: 'Resolved finding',
      triaged_at: '2024-01-11T00:00:00.000Z',
      closed_at: '2024-01-15T00:00:00.000Z',
      disclosed_at: '2024-02-01T00:00:00.000Z',
      last_activity_at: '2024-01-15T00:00:00.000Z',
      first_program_activity_at: '2024-01-10T00:15:00.000Z',
      severity_rating: 'high',
    },
    relationships: {
      program: {
        data: {
          id: 'p1',
          type: 'program',
          attributes: { handle: 'myprogram' },
        },
      },
      severity: { data: { id: 's1', type: 'severity', attributes: { rating: 'high' } } },
    },
  },
  {
    id: '102',
    type: 'report',
    attributes: {
      title: 'Duplicate report',
      state: 'duplicate',
      created_at: '2024-01-20T00:00:00.000Z',
      submitted_at: '2024-01-20T00:00:00.000Z',
      vulnerability_information: 'Duplicate finding',
      triaged_at: null,
      closed_at: '2024-01-21T00:00:00.000Z',
      disclosed_at: null,
      last_activity_at: '2024-01-21T00:00:00.000Z',
      first_program_activity_at: null,
      severity_rating: 'medium',
    },
    relationships: {
      program: {
        data: {
          id: 'p1',
          type: 'program',
          attributes: { handle: 'myprogram' },
        },
      },
      severity: { data: { id: 's2', type: 'severity', attributes: { rating: 'medium' } } },
    },
  },
  {
    id: '103',
    type: 'report',
    attributes: {
      title: 'New report',
      state: 'new',
      created_at: '2024-02-05T00:00:00.000Z',
      submitted_at: '2024-02-05T00:00:00.000Z',
      vulnerability_information: 'New finding',
      triaged_at: null,
      closed_at: null,
      disclosed_at: null,
      last_activity_at: '2024-02-05T00:30:00.000Z',
      first_program_activity_at: '2024-02-05T00:30:00.000Z',
      severity_rating: 'low',
    },
    relationships: {
      program: {
        data: {
          id: 'p1',
          type: 'program',
          attributes: { handle: 'myprogram' },
        },
      },
      severity: { data: { id: 's3', type: 'severity', attributes: { rating: 'low' } } },
    },
  },
];

/**
 * CLI harness.
 *
 * Spawns the real CLI as a subprocess against a local HTTP server that mocks
 * the HackerOne API. The `HACKERONE_BASE_URL` env override points the client
 * at the in-process server, so we exercise argv parsing, validation, dispatch
 * and output formatting end-to-end.
 */
describe('CLI', () => {
  let server: Server;
  let baseUrl: string;
  let requestBodies: string[] = [];
  let requestUrls: string[] = [];
  let tmp: string;

  before(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        requestBodies.push(body);
        requestUrls.push(req.url ?? '');
        handleRequest(req, res, body);
      });
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve)
    );
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}/v1`;
    tmp = await mkdtemp(join(tmpdir(), 'hackerone-cli-'));
  });

  after(async () => {
    await rm(tmp, { recursive: true, force: true });
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  });

  beforeEach(() => {
    requestBodies = [];
    requestUrls = [];
  });

  function handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
    body: string
  ): void {
    const path = req.url ?? '';

    if (req.method === 'GET' && path.startsWith('/v1/reports')) {
      const url = new URL(path, 'http://localhost');
      const page = Number(url.searchParams.get('page[number]') ?? '1');
      const pageSize = 2;
      const start = (page - 1) * pageSize;
      const data = analyticsReports.slice(start, start + pageSize);
      const links =
        page === 1
          ? { self: path, next: '/v1/reports?page[number]=2' }
          : { self: path };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data, links }));
      return;
    }

    if (
      req.method === 'POST' &&
      /^\/v1\/reports\/[^/]+\/activities$/.test(path)
    ) {
      // Echo the posted data back as the created activity so the CLI output
      // reflects exactly what was sent.
      const parsed = body ? JSON.parse(body) : {};
      const attributes: Record<string, unknown> =
        parsed.data?.attributes ?? {};
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          data: {
            id: 'act-new',
            type: 'activity-comment',
            attributes: {
              ...attributes,
              created_at: '2024-01-18T09:00:00.000Z',
              updated_at: '2024-01-18T09:00:00.000Z',
            },
          },
        })
      );
      return;
    }

    const stateChange = /^\/v1\/reports\/([^/]+)\/state_changes$/.exec(path);
    if (req.method === 'POST' && stateChange) {
      if (stateChange[1] === 'locked') {
        res.writeHead(422, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({ errors: [{ title: 'Invalid state transition' }] })
        );
        return;
      }
      const parsed = body ? JSON.parse(body) : {};
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          id: stateChange[1],
          type: 'report',
          attributes: { state: parsed.data?.attributes?.state },
        })
      );
      return;
    }

    res.writeHead(404, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify({ errors: [{ detail: `Not found: ${req.method} ${path}` }] })
    );
  }

  async function runCli(
    args: string[],
    env: Record<string, string> = {},
    stdin?: string
  ): Promise<{ stdout: string; stderr: string; code: number }> {
    try {
      const pending = execFileAsync('node', [cliPath, ...args], {
        env: {
          ...process.env,
          HACKERONE_API_IDENTIFIER: 'test',
          HACKERONE_API_TOKEN: 'test-token',
          HACKERONE_BASE_URL: baseUrl,
          ...env,
        },
      });
      pending.child.stdin?.end(stdin ?? '');
      const { stdout, stderr } = await pending;
      return { stdout: String(stdout), stderr: String(stderr), code: 0 };
    } catch (err) {
      const e = err as { stdout?: string; stderr?: string; code?: number };
      return {
        stdout: String(e.stdout ?? ''),
        stderr: String(e.stderr ?? ''),
        code: e.code ?? 1,
      };
    }
  }

  describe('reports comment', () => {
    it('posts a public comment', async () => {
      const message = 'A fix has been deployed. Can you retest?';
      const { stdout, stderr, code } = await runCli([
        'reports',
        'comment',
        '12345',
        '--message',
        message,
      ]);

      assert.strictEqual(code, 0, stderr);
      assert.match(stdout, /Comment posted to report 12345:/);
      assert.match(stdout, new RegExp(message.replace(/\./g, '\\.')));

      assert.strictEqual(requestBodies.length, 1);
      const sent = JSON.parse(requestBodies[0]);
      assert.strictEqual(sent.data.type, 'activity-comment');
      assert.strictEqual(sent.data.attributes.message, message);
      assert.strictEqual(sent.data.attributes.internal, false);
      assert.ok(!('attachment_ids' in sent.data.attributes));
    });

    it('posts an internal comment', async () => {
      const { code } = await runCli([
        'reports',
        'comment',
        '12345',
        '--message',
        'Internal note',
        '--internal',
      ]);

      assert.strictEqual(code, 0);
      const sent = JSON.parse(requestBodies[0]);
      assert.strictEqual(sent.data.attributes.internal, true);
    });

    it('includes attachment ids', async () => {
      const { code } = await runCli([
        'reports',
        'comment',
        '12345',
        '--message',
        'POC attached',
        '--attachment-id',
        '42',
        '--attachment-id',
        '43',
      ]);

      assert.strictEqual(code, 0);
      const sent = JSON.parse(requestBodies[0]);
      assert.deepStrictEqual(sent.data.attributes.attachment_ids, [42, 43]);
    });

    it('outputs JSON with --json', async () => {
      const { stdout, code } = await runCli([
        'reports',
        'comment',
        '12345',
        '--message',
        'hello',
        '--json',
      ]);

      assert.strictEqual(code, 0);
      const parsed = JSON.parse(stdout);
      assert.strictEqual(parsed.type, 'activity-comment');
      assert.strictEqual(parsed.attributes.message, 'hello');
    });

    it('errors without --message', async () => {
      const { stderr, code } = await runCli([
        'reports',
        'comment',
        '12345',
      ]);

      assert.strictEqual(code, 1);
      assert.match(
        stderr,
        /--message <text> or --message-file <path> is required to post a comment/
      );
      assert.strictEqual(requestBodies.length, 0);
    });

    it('errors without a report id', async () => {
      const { stderr, code } = await runCli([
        'reports',
        'comment',
        '--message',
        'hello',
      ]);

      assert.strictEqual(code, 1);
      assert.match(stderr, /Report ID required/);
      assert.strictEqual(requestBodies.length, 0);
    });

    it('errors on an invalid attachment id', async () => {
      const { stderr, code } = await runCli([
        'reports',
        'comment',
        '12345',
        '--message',
        'x',
        '--attachment-id',
        'abc',
      ]);

      assert.strictEqual(code, 1);
      assert.match(stderr, /Invalid attachment ID: abc/);
      assert.strictEqual(requestBodies.length, 0);
    });

    it('errors when --attachment-id has no value', async () => {
      const { stderr, code } = await runCli([
        'reports',
        'comment',
        '12345',
        '--message',
        'x',
        '--attachment-id',
      ]);

      assert.strictEqual(code, 1);
      assert.match(stderr, /Missing attachment ID/);
      assert.strictEqual(requestBodies.length, 0);
    });
    it('reads the message from --message-file', async () => {
      const file = join(tmp, 'note.md');
      await writeFile(file, 'Line one\n\nLine two\n');

      const { code, stderr } = await runCli([
        'reports',
        'comment',
        '12345',
        '--internal',
        '--message-file',
        file,
      ]);

      assert.strictEqual(code, 0, stderr);
      const sent = JSON.parse(requestBodies[0]);
      assert.strictEqual(sent.data.attributes.message, 'Line one\n\nLine two');
      assert.strictEqual(sent.data.attributes.internal, true);
    });

    it('reads the message from stdin with --message-file -', async () => {
      const { code, stderr } = await runCli(
        ['reports', 'comment', '12345', '--message-file', '-'],
        {},
        'From stdin\n'
      );

      assert.strictEqual(code, 0, stderr);
      const sent = JSON.parse(requestBodies[0]);
      assert.strictEqual(sent.data.attributes.message, 'From stdin');
    });

    it('errors when both --message and --message-file are given', async () => {
      const { stderr, code } = await runCli([
        'reports',
        'comment',
        '12345',
        '--message',
        'a',
        '--message-file',
        join(tmp, 'unused.md'),
      ]);

      assert.strictEqual(code, 1);
      assert.match(stderr, /either --message or --message-file/);
      assert.strictEqual(requestBodies.length, 0);
    });
  });

  describe('reports state', () => {
    it('changes the state with a message', async () => {
      const { stdout, stderr, code } = await runCli([
        'reports',
        'state',
        '12345',
        'triaged',
        '--message',
        'Thanks, we reproduced it.',
      ]);

      assert.strictEqual(code, 0, stderr);
      assert.match(stdout, /Report 12345 is now triaged/);
      assert.strictEqual(requestBodies.length, 1);
      assert.deepStrictEqual(JSON.parse(requestBodies[0]), {
        data: {
          type: 'state-change',
          attributes: { state: 'triaged', message: 'Thanks, we reproduced it.' },
        },
      });
    });

    it('reads the message from --message-file', async () => {
      const file = join(tmp, 'reply.md');
      await writeFile(file, 'Closing as informative.\n');

      const { code, stderr } = await runCli([
        'reports',
        'state',
        '12345',
        'informative',
        '--message-file',
        file,
      ]);

      assert.strictEqual(code, 0, stderr);
      const sent = JSON.parse(requestBodies[0]);
      assert.strictEqual(sent.data.attributes.state, 'informative');
      assert.strictEqual(sent.data.attributes.message, 'Closing as informative.');
    });

    it('omits the message when none is given', async () => {
      const { code, stderr } = await runCli([
        'reports',
        'state',
        '12345',
        'resolved',
      ]);

      assert.strictEqual(code, 0, stderr);
      assert.deepStrictEqual(JSON.parse(requestBodies[0]), {
        data: { type: 'state-change', attributes: { state: 'resolved' } },
      });
    });

    it('outputs JSON with --json', async () => {
      const { stdout, code } = await runCli([
        'reports',
        'state',
        '12345',
        'triaged',
        '--json',
      ]);

      assert.strictEqual(code, 0);
      const report = JSON.parse(stdout);
      assert.strictEqual(report.id, '12345');
      assert.strictEqual(report.attributes.state, 'triaged');
    });

    it('errors on an invalid state', async () => {
      const { stderr, code } = await runCli([
        'reports',
        'state',
        '12345',
        'bogus',
      ]);

      assert.strictEqual(code, 1);
      assert.match(stderr, /Invalid state: bogus/);
      assert.strictEqual(requestBodies.length, 0);
    });

    it('errors without a state', async () => {
      const { stderr, code } = await runCli(['reports', 'state', '12345']);

      assert.strictEqual(code, 1);
      assert.match(stderr, /Report ID and state required/);
      assert.strictEqual(requestBodies.length, 0);
    });

    it('shows the API error body when the change is rejected', async () => {
      const { stderr, code } = await runCli([
        'reports',
        'state',
        'locked',
        'spam',
      ]);

      assert.strictEqual(code, 1);
      assert.match(stderr, /422/);
      assert.match(stderr, /Invalid state transition/);
    });

    it('marks a duplicate with the original report and attachments', async () => {
      const { stdout, stderr, code } = await runCli([
        'reports',
        'state',
        '12345',
        'duplicate',
        '--message',
        'Already reported',
        '--original-report-id',
        '11111',
        '--attachment-id',
        '7',
        '--attachment-id',
        '8',
      ]);

      assert.strictEqual(code, 0, stderr);
      assert.match(stdout, /Report 12345 is now duplicate/);
      assert.deepStrictEqual(JSON.parse(requestBodies[0]), {
        data: {
          type: 'state-change',
          attributes: {
            state: 'duplicate',
            message: 'Already reported',
            original_report_id: 11111,
            attachment_ids: [7, 8],
          },
        },
      });
    });

    it('errors when a required message is missing', async () => {
      const { stderr, code } = await runCli([
        'reports',
        'state',
        '12345',
        'informative',
      ]);

      assert.strictEqual(code, 1);
      assert.match(stderr, /message is required to move a report to informative/);
      assert.strictEqual(requestBodies.length, 0);
    });

    it('errors on retesting, which a state change cannot set', async () => {
      const { stderr, code } = await runCli([
        'reports',
        'state',
        '12345',
        'retesting',
      ]);

      assert.strictEqual(code, 1);
      assert.match(stderr, /Invalid state: retesting/);
      assert.doesNotMatch(stderr, /Valid states:.*retesting/);
      assert.strictEqual(requestBodies.length, 0);
    });

    it('errors on --original-report-id for a non-duplicate state', async () => {
      const { stderr, code } = await runCli([
        'reports',
        'state',
        '12345',
        'triaged',
        '--original-report-id',
        '11111',
      ]);

      assert.strictEqual(code, 1);
      assert.match(stderr, /only be set when moving a report to duplicate/);
      assert.strictEqual(requestBodies.length, 0);
    });

    it('errors on an invalid original report id', async () => {
      const { stderr, code } = await runCli([
        'reports',
        'state',
        '12345',
        'duplicate',
        '--message',
        'Dupe',
        '--original-report-id',
        'abc',
      ]);

      assert.strictEqual(code, 1);
      assert.match(stderr, /Invalid original report ID: abc/);
      assert.strictEqual(requestBodies.length, 0);
    });

    it('errors when --original-report-id has no value', async () => {
      const { stderr, code } = await runCli([
        'reports',
        'state',
        '12345',
        'duplicate',
        '--message',
        'Dupe',
        '--original-report-id',
      ]);

      assert.strictEqual(code, 1);
      assert.match(stderr, /Missing original report ID/);
      assert.strictEqual(requestBodies.length, 0);
    });
  });

  describe('reports analytics', () => {
    it('fetches paginated reports and writes dashboard, SVG charts, and CSV', async () => {
      const outDir = join(tmp, 'analytics');
      const { stdout, stderr, code } = await runCli([
        'reports',
        'analytics',
        '--program',
        'myprogram',
        '--since',
        '2024-01-01T00:00:00Z',
        '--until',
        '2024-03-01T00:00:00Z',
        '--output-dir',
        outDir,
        '--json',
      ]);

      assert.strictEqual(code, 0, stderr);
      const parsed = JSON.parse(stdout);
      assert.strictEqual(parsed.program, 'myprogram');
      assert.strictEqual(parsed.summary.reports, 3);
      assert.strictEqual(parsed.summary.published, 1);
      assert.strictEqual(parsed.summary.duplicates, 1);
      assert.strictEqual(parsed.summary.months, 2);
      assert.deepStrictEqual(parsed.summary.range, {
        since: '2024-01',
        until: '2024-02',
      });
      assert.strictEqual(parsed.charts.length, 6);

      const files = await readdir(outDir);
      assert.ok(files.includes('myprogram-dashboard.html'));
      assert.ok(files.includes('myprogram-monthly-stats.csv'));
      assert.ok(files.includes('reports-received-by-month.svg'));
      assert.ok(files.includes('outcomes-by-created-month.svg'));
      assert.ok(files.includes('published-by-disclosure-month.svg'));
      assert.ok(files.includes('published-rate-by-created-month.svg'));
      assert.ok(files.includes('duplicate-rate-by-created-month.svg'));
      assert.ok(files.includes('latency-and-received-reports.svg'));

      const html = await readFile(
        join(outDir, 'myprogram-dashboard.html'),
        'utf8'
      );
      assert.match(html, /HackerOne myprogram program — HackerOne analytics/);
      assert.match(html, /id="h1-dataset"/);
      assert.match(html, /initDashboard\(\)/);
      assert.ok(html.includes('"program":"myprogram"'));

      const csv = await readFile(
        join(outDir, 'myprogram-monthly-stats.csv'),
        'utf8'
      );
      assert.match(csv, /2024-01/);
      assert.match(csv, /2024-02/);

      const svg = await readFile(
        join(outDir, 'reports-received-by-month.svg'),
        'utf8'
      );
      assert.match(svg, /<title>/);

      assert.strictEqual(requestUrls.length, 2);
      const first = new URL(requestUrls[0], 'http://localhost');
      assert.strictEqual(first.searchParams.get('filter[program][]'), 'myprogram');
      assert.strictEqual(
        first.searchParams.get('filter[created_at__gt]'),
        '2024-01-01T00:00:00.000Z'
      );
      assert.strictEqual(
        first.searchParams.get('filter[created_at__lt]'),
        '2024-03-01T00:00:00.000Z'
      );
      assert.strictEqual(first.searchParams.get('page[number]'), '1');
      const second = new URL(requestUrls[1], 'http://localhost');
      assert.strictEqual(second.searchParams.get('page[number]'), '2');
    });

    it('supports a custom title and prints a text summary', async () => {
      const outDir = join(tmp, 'analytics-text');
      const { stdout, stderr, code } = await runCli([
        'reports',
        'analytics',
        '--program',
        'myprogram',
        '--since',
        '2024-01-01T00:00:00Z',
        '--until',
        '2024-03-01T00:00:00Z',
        '--output-dir',
        outDir,
        '--title',
        'My custom dashboard',
      ]);

      assert.strictEqual(code, 0, stderr);
      assert.match(stdout, /Wrote 6 SVG charts, CSV, and dashboard/);
      assert.match(stdout, /Reports: 3 \(open 1, closed 2\)/);
      const html = await readFile(
        join(outDir, 'myprogram-dashboard.html'),
        'utf8'
      );
      assert.match(html, /My custom dashboard — HackerOne analytics/);
    });

    it('requires --program', async () => {
      const { stderr, code } = await runCli(['reports', 'analytics']);
      assert.strictEqual(code, 1);
      assert.match(stderr, /--program <handle> is required/);
      assert.strictEqual(requestUrls.length, 0);
    });

    it('rejects an invalid --years value', async () => {
      const { stderr, code } = await runCli([
        'reports',
        'analytics',
        '--program',
        'myprogram',
        '--years',
        '0',
      ]);
      assert.strictEqual(code, 1);
      assert.match(stderr, /--years must be a positive number/);
      assert.strictEqual(requestUrls.length, 0);
    });

    it('rejects an invalid date or reversed range', async () => {
      const invalid = await runCli([
        'reports',
        'analytics',
        '--program',
        'myprogram',
        '--since',
        'not-a-date',
      ]);
      assert.strictEqual(invalid.code, 1);
      assert.match(invalid.stderr, /Invalid --since date/);

      const reversed = await runCli([
        'reports',
        'analytics',
        '--program',
        'myprogram',
        '--since',
        '2024-03-01',
        '--until',
        '2024-01-01',
      ]);
      assert.strictEqual(reversed.code, 1);
      assert.match(reversed.stderr, /--since must be before --until/);
      assert.strictEqual(requestUrls.length, 0);
    });
  });

  describe('entry point', () => {
    it('starts with a node shebang so the installed bin is executable', async () => {
      const source = await readFile(cliPath, 'utf8');

      assert.strictEqual(source.split('\n')[0], '#!/usr/bin/env node');
    });
  });

  describe('help', () => {
    it('lists every report state with its definition', async () => {
      const { stdout, code } = await runCli(['--help']);

      assert.strictEqual(code, 0);
      for (const state of [
        'new',
        'pending-program-review',
        'triaged',
        'needs-more-info',
        'retesting',
        'resolved',
        'informative',
        'duplicate',
        'not-applicable',
        'spam',
      ]) {
        assert.match(stdout, new RegExp(`^  ${state} +(Open|Closed)[,.] `, 'm'), state);
      }
      assert.match(stdout, /^  informative +Closed, message required\. /m);
    });
  });
});
