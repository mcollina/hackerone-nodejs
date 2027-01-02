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
import customFieldsFixture from '../fixtures/custom-fields.json' with { type: 'json' };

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
  let requestAuth: Array<string | undefined> = [];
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
        requestAuth.push(req.headers.authorization);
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
    requestAuth = [];
  });

  function handleRequest(
    req: IncomingMessage,
    res: ServerResponse,
    body: string
  ): void {
    const path = req.url ?? '';

    if (req.method === 'POST' && path === '/v1/hackers/reports') {
      const parsed = body ? JSON.parse(body) : {};
      const attributes: Record<string, unknown> =
        parsed.data?.attributes ?? {};
      if (attributes.team_handle === 'closedprogram') {
        res.writeHead(422, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            errors: [{ status: 422, detail: 'Team does not accept reports' }],
          })
        );
        return;
      }
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          data: {
            id: '1337',
            type: 'report',
            attributes: {
              title: attributes.title,
              state: 'new',
              created_at: '2024-01-18T09:00:00.000Z',
              vulnerability_information: attributes.vulnerability_information,
            },
          },
        })
      );
      return;
    }

    if (
      req.method === 'GET' &&
      path.startsWith('/v1/hackers/programs/myprogram/weaknesses')
    ) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [
            {
              id: '60',
              type: 'weakness',
              attributes: {
                name: 'Cross-site Scripting (XSS) - Generic',
                description: 'XSS',
                external_id: 'cwe-79',
                created_at: '2016-02-02T04:05:06.000Z',
              },
            },
          ],
          links: {},
        })
      );
      return;
    }

    if (
      req.method === 'GET' &&
      path.startsWith('/v1/hackers/programs/myprogram/structured_scopes')
    ) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [
            {
              id: '1234',
              type: 'structured-scope',
              attributes: {
                asset_type: 'URL',
                asset_identifier: 'https://example.com',
                eligible_for_bounty: true,
                eligible_for_submission: true,
                instruction: null,
                max_severity: 'critical',
                created_at: '2016-02-02T04:05:06.000Z',
                updated_at: '2016-02-02T04:05:06.000Z',
              },
            },
          ],
          links: {},
        })
      );
      return;
    }

    if (req.method === 'GET' && path === '/v1/reports/101') {
      const [report] = analyticsReports;
      const data = {
        ...report,
        relationships: {
          ...report.relationships,
          custom_field_values: {
            data: [
              {
                id: '1337',
                type: 'custom-field-value',
                attributes: { value: 'Frontend' },
                relationships: {
                  custom_field_attribute: { data: customFieldsFixture.data[0] },
                },
              },
            ],
          },
        },
      };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data }));
      return;
    }

    if (req.method === 'GET' && path === '/v1/programs/p1') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          data: {
            id: 'p1',
            type: 'program',
            attributes: { handle: 'myprogram' },
            relationships: { custom_field_attributes: customFieldsFixture },
          },
        })
      );
      return;
    }

    if (req.method === 'POST' && path.endsWith('/custom_field_values')) {
      const { custom_field_attribute_id: id, value } =
        JSON.parse(body).data.attributes;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          data: [
            {
              id: '1337',
              type: 'custom-field-value',
              attributes: { value },
              relationships: {
                custom_field_attribute: {
                  data: customFieldsFixture.data.find((f) => f.id === String(id)),
                },
              },
            },
          ],
        })
      );
      return;
    }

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
          data: {
            id: stateChange[1],
            type: 'report',
            attributes: { state: parsed.data?.attributes?.state },
          },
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

  describe('custom fields', () => {
    it('lists the custom fields of a program', async () => {
      const { stdout, stderr, code } = await runCli(['programs', 'custom-fields', 'p1']);

      assert.strictEqual(code, 0, stderr);
      assert.match(stdout, /^287 +Product Squad +List +No +No +No +Infrastructure, Frontend, Backend/m);
      assert.match(stdout, /^200 +Ticket +Text +No +Yes +Yes/m);
    });

    it('sets a field by ID without looking it up', async () => {
      const { stdout, stderr, code } = await runCli([
        'reports', 'custom-field', '101', '287', 'Backend',
      ]);

      assert.strictEqual(code, 0, stderr);
      assert.match(stdout, /Custom fields updated on report 101:\n {2}- Product Squad: Backend/);
      assert.deepStrictEqual(requestUrls, ['/v1/reports/101/custom_field_values']);
      assert.deepStrictEqual(JSON.parse(requestBodies[0]), {
        data: { attributes: { custom_field_attribute_id: 287, value: 'Backend' } },
      });
    });

    it('sets a field by label', async () => {
      const { stdout, stderr, code } = await runCli([
        'reports', 'custom-field', '101', 'product squad', 'Backend', '--json',
      ]);

      assert.strictEqual(code, 0, stderr);
      assert.strictEqual(JSON.parse(stdout)[0].attributes.value, 'Backend');
      assert.deepStrictEqual(requestUrls, [
        '/v1/reports/101',
        '/v1/programs/p1',
        '/v1/reports/101/custom_field_values',
      ]);
      const sent = JSON.parse(requestBodies[2]);
      assert.strictEqual(sent.data.attributes.custom_field_attribute_id, 287);
    });

    it('rejects an unknown label without changing the report', async () => {
      const { stderr, code } = await runCli([
        'reports', 'custom-field', '101', 'Missing', 'Backend',
      ]);

      assert.notStrictEqual(code, 0);
      assert.match(stderr, /Unknown custom field: Missing\. Available: Product Squad \(287\)/);
      assert.ok(!requestUrls.some((url) => url.endsWith('/custom_field_values')));
    });

    it('requires a value and rejects unquoted ones', async () => {
      const missing = await runCli(['reports', 'custom-field', '101', '287']);
      assert.notStrictEqual(missing.code, 0);
      assert.match(missing.stderr, /value required/);

      const unquoted = await runCli([
        'reports', 'custom-field', '101', 'Product', 'Squad', 'Backend',
      ]);
      assert.notStrictEqual(unquoted.code, 0);
      assert.match(unquoted.stderr, /Too many arguments/);
      assert.strictEqual(requestUrls.length, 0);
    });

    it('prints custom fields with reports show', async () => {
      const { stdout, stderr, code } = await runCli(['reports', 'show', '101']);

      assert.strictEqual(code, 0, stderr);
      assert.match(stdout, /--- Custom Fields ---\n {2}- Product Squad: Frontend/);
    });
  });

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

  describe('reports create', () => {
    const basic = (user: string) =>
      'Basic ' + Buffer.from(`${user}:test-token`).toString('base64');

    async function bodyFile(content = '## Summary\n\nSteps to reproduce.\n') {
      const file = join(tmp, 'report.md');
      await writeFile(file, content);
      return file;
    }

    it('submits a report and prints its id and URL', async () => {
      const { stdout, stderr, code } = await runCli(
        [
          'reports',
          'create',
          '--program',
          'myprogram',
          '--title',
          'XSS in search',
          '--body-file',
          await bodyFile(),
          '--impact',
          'Session theft',
          '--severity',
          'medium',
          '--weakness-id',
          '60',
          '--scope-id',
          '1234',
          '--custom-field',
          '7=a=b',
        ],
        { HACKERONE_USERNAME: 'reporter' }
      );

      assert.strictEqual(code, 0, stderr);
      assert.match(stdout, /Report 1337 created: https:\/\/hackerone\.com\/reports\/1337/);
      assert.deepStrictEqual(requestUrls, ['/v1/hackers/reports']);
      assert.deepStrictEqual(requestAuth, [basic('reporter')]);
      assert.deepStrictEqual(JSON.parse(requestBodies[0]), {
        data: {
          type: 'report',
          attributes: {
            team_handle: 'myprogram',
            title: 'XSS in search',
            vulnerability_information: '## Summary\n\nSteps to reproduce.',
            impact: 'Session theft',
            severity_rating: 'medium',
            weakness_id: 60,
            structured_scope_id: 1234,
            custom_field_values: [
              { custom_field_attribute_id: 7, value: 'a=b' },
            ],
          },
        },
      });
    });

    it('reads the body from stdin and the impact from a file, with --json', async () => {
      const impactFile = join(tmp, 'impact.md');
      await writeFile(impactFile, 'Impact from a file\n');

      const { stdout, stderr, code } = await runCli(
        [
          'reports',
          'create',
          '--program',
          'myprogram',
          '--title',
          'XSS in search',
          '--body-file',
          '-',
          '--impact-file',
          impactFile,
          '--json',
        ],
        {},
        'Body from stdin\n'
      );

      assert.strictEqual(code, 0, stderr);
      const parsed = JSON.parse(stdout);
      assert.strictEqual(parsed.id, '1337');
      assert.strictEqual(parsed.url, 'https://hackerone.com/reports/1337');
      assert.strictEqual(parsed.report.attributes.state, 'new');
      const sent = JSON.parse(requestBodies[0]);
      assert.strictEqual(
        sent.data.attributes.vulnerability_information,
        'Body from stdin'
      );
      assert.strictEqual(sent.data.attributes.impact, 'Impact from a file');
    });

    it('resolves the username from the documented variables in order', async () => {
      const args = [
        'reports',
        'create',
        '--program',
        'myprogram',
        '--title',
        'T',
        '--body-file',
        await bodyFile(),
        '--impact',
        'I',
      ];

      // The harness always sets HACKERONE_API_IDENTIFIER=test. Blank the
      // others in case the developer's shell defines them.
      const none = {
        HACKERONE_USERNAME: '',
        HACKERONE_USER: '',
        HACKERONE_user: '',
      };
      await runCli(args, none);
      await runCli(args, { ...none, HACKERONE_user: 'lower' });
      await runCli(args, {
        ...none,
        HACKERONE_user: 'lower',
        HACKERONE_USER: 'upper',
      });
      await runCli(args, {
        HACKERONE_user: 'lower',
        HACKERONE_USER: 'upper',
        HACKERONE_USERNAME: 'name',
      });

      assert.deepStrictEqual(requestAuth, [
        basic('test'),
        basic('lower'),
        basic('upper'),
        basic('name'),
      ]);
    });

    it('prints the request body and sends nothing with --dry-run', async () => {
      const { stdout, stderr, code } = await runCli(
        [
          'reports',
          'create',
          '--program',
          'myprogram',
          '--title',
          'XSS in search',
          '--body-file',
          await bodyFile(),
          '--impact',
          'Session theft',
          '--severity',
          'high',
          '--dry-run',
        ],
        // A dry run needs no credentials.
        { HACKERONE_API_IDENTIFIER: '', HACKERONE_API_TOKEN: '' }
      );

      assert.strictEqual(code, 0, stderr);
      assert.match(stderr, /Dry run: nothing was sent/);
      assert.deepStrictEqual(JSON.parse(stdout), {
        data: {
          type: 'report',
          attributes: {
            team_handle: 'myprogram',
            title: 'XSS in search',
            vulnerability_information: '## Summary\n\nSteps to reproduce.',
            impact: 'Session theft',
            severity_rating: 'high',
          },
        },
      });
      assert.strictEqual(requestBodies.length, 0);
    });

    it('errors on missing or invalid input without sending anything', async () => {
      const file = await bodyFile();
      const empty = join(tmp, 'empty.md');
      await writeFile(empty, '  \n');
      const full = [
        '--program',
        'myprogram',
        '--title',
        'T',
        '--body-file',
        file,
        '--impact',
        'I',
      ];
      const without = (flag: string) => {
        const i = full.indexOf(flag);
        return [...full.slice(0, i), ...full.slice(i + 2)];
      };

      const cases: Array<[string[], RegExp]> = [
        [without('--program'), /--program <handle> is required/],
        [without('--title'), /--title <text> is required/],
        [without('--body-file'), /--body-file <path> is required/],
        [without('--impact'), /--impact <text> or --impact-file <path> is required/],
        [[...full, '--impact-file', file], /either --impact or --impact-file/],
        [[...without('--body-file'), '--body-file', empty], /is empty/],
        [
          [...without('--body-file'), '--body-file', join(tmp, 'missing.md')],
          /Cannot read/,
        ],
        [[...full, '--severity', 'severe'], /Invalid severity: severe/],
        [[...full, '--weakness-id', 'abc'], /Invalid weakness ID: abc/],
        [[...full, '--scope-id', '0'], /Invalid scope ID: 0/],
        [[...full, '--custom-field', 'nope'], /Invalid --custom-field: nope/],
      ];

      for (const [args, message] of cases) {
        const { stderr, code } = await runCli(['reports', 'create', ...args]);
        assert.strictEqual(code, 1, args.join(' '));
        assert.match(stderr, message);
      }
      assert.strictEqual(requestBodies.length, 0);
    });

    it('errors without credentials', async () => {
      const { stderr, code } = await runCli(
        [
          'reports',
          'create',
          '--program',
          'myprogram',
          '--title',
          'T',
          '--body-file',
          await bodyFile(),
          '--impact',
          'I',
        ],
        {
          HACKERONE_API_IDENTIFIER: '',
          HACKERONE_USERNAME: '',
          HACKERONE_USER: '',
          HACKERONE_user: '',
        }
      );

      assert.strictEqual(code, 1);
      assert.match(stderr, /HACKERONE_USERNAME/);
      assert.strictEqual(requestBodies.length, 0);
    });

    it('shows the API error body when the report is rejected', async () => {
      const { stdout, stderr, code } = await runCli([
        'reports',
        'create',
        '--program',
        'closedprogram',
        '--title',
        'T',
        '--body-file',
        await bodyFile(),
        '--impact',
        'I',
      ]);

      assert.strictEqual(code, 1);
      assert.strictEqual(stdout, '');
      assert.match(stderr, /422/);
      assert.match(stderr, /Team does not accept reports/);
    });
  });

  describe('programs weaknesses and scopes', () => {
    it('lists weakness ids', async () => {
      const { stdout, stderr, code } = await runCli(
        ['programs', 'weaknesses', 'myprogram'],
        { HACKERONE_USERNAME: 'reporter' }
      );

      assert.strictEqual(code, 0, stderr);
      assert.match(stdout, /60\s+cwe-79\s+Cross-site Scripting/);
      assert.deepStrictEqual(requestUrls, [
        '/v1/hackers/programs/myprogram/weaknesses',
      ]);
    });

    it('lists structured scope ids', async () => {
      const { stdout, stderr, code } = await runCli([
        'programs',
        'scopes',
        'myprogram',
        '--limit',
        '100',
      ]);

      assert.strictEqual(code, 0, stderr);
      assert.match(stdout, /1234\s+https:\/\/example\.com\s+URL/);
      assert.match(requestUrls[0], /structured_scopes\?page(%5B|\[)size(%5D|\])=100$/);
    });

    it('requires a program handle', async () => {
      const { stderr, code } = await runCli(['programs', 'weaknesses']);

      assert.strictEqual(code, 1);
      assert.match(stderr, /Program handle required/);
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
