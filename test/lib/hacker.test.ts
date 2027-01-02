import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import {
  MockAgent,
  setGlobalDispatcher,
  getGlobalDispatcher,
  type Dispatcher,
} from 'undici';
import { HackerOneClient } from '../../src/lib/client.ts';
import {
  buildCreateReportRequest,
  createReport,
  reportUrl,
  listHackerWeaknesses,
  listHackerStructuredScopes,
} from '../../src/lib/hacker.ts';
import type { CreateReportOptions } from '../../src/lib/types.ts';
import { isAppError } from '../../src/lib/errors.ts';
import hackerReportFixture from '../fixtures/hacker-report.json' with { type: 'json' };

const input: CreateReportOptions = {
  program: 'myprogram',
  title: 'XSS in search',
  vulnerabilityInformation: '## Summary\n\nSteps to reproduce.',
  impact: 'Session theft',
};

describe('Hacker API', () => {
  let mockAgent: MockAgent;
  let originalDispatcher: Dispatcher;
  let client: HackerOneClient;

  beforeEach(() => {
    originalDispatcher = getGlobalDispatcher();
    mockAgent = new MockAgent();
    setGlobalDispatcher(mockAgent);
    mockAgent.disableNetConnect();
    client = new HackerOneClient({
      apiIdentifier: 'reporter',
      apiToken: 'token',
    });
  });

  afterEach(async () => {
    setGlobalDispatcher(originalDispatcher);
    await mockAgent.close();
  });

  describe('createReport', () => {
    it('should POST the required attributes and return the report', async () => {
      let sent: unknown;
      let authorization: unknown;
      mockAgent
        .get('https://api.hackerone.com')
        .intercept({ path: '/v1/hackers/reports', method: 'POST' })
        .reply(201, (opts) => {
          sent = JSON.parse(String(opts.body));
          authorization = (opts.headers as Record<string, string>).Authorization;
          return hackerReportFixture;
        });

      const report = await createReport(client, input);

      assert.strictEqual(report.id, '1337');
      assert.strictEqual(report.attributes.state, 'new');
      assert.deepStrictEqual(sent, {
        data: {
          type: 'report',
          attributes: {
            team_handle: 'myprogram',
            title: 'XSS in search',
            vulnerability_information: '## Summary\n\nSteps to reproduce.',
            impact: 'Session theft',
          },
        },
      });
      assert.strictEqual(
        authorization,
        'Basic ' + Buffer.from('reporter:token').toString('base64')
      );
    });

    it('should send the optional attributes', async () => {
      let sent: unknown;
      mockAgent
        .get('https://api.hackerone.com')
        .intercept({ path: '/v1/hackers/reports', method: 'POST' })
        .reply(201, (opts) => {
          sent = JSON.parse(String(opts.body));
          return hackerReportFixture;
        });

      await createReport(client, {
        ...input,
        severityRating: 'medium',
        weaknessId: 60,
        structuredScopeId: 1234,
        customFieldValues: [
          { customFieldAttributeId: 7, value: 'true' },
          { customFieldAttributeId: 8 },
        ],
      });

      assert.deepStrictEqual(sent, {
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
              { custom_field_attribute_id: 7, value: 'true' },
              { custom_field_attribute_id: 8 },
            ],
          },
        },
      });
    });

    it('should reject missing required fields without sending a request', async () => {
      // No interceptor is registered and net connect is disabled, so a
      // request would fail with a different error.
      const cases: Array<[Partial<CreateReportOptions>, RegExp]> = [
        [{ program: '' }, /program is required/],
        [{ title: '  ' }, /title is required/],
        [{ vulnerabilityInformation: '' }, /vulnerabilityInformation is required/],
        [{ impact: undefined }, /impact is required/],
      ];

      for (const [override, message] of cases) {
        await assert.rejects(
          () => createReport(client, { ...input, ...override } as CreateReportOptions),
          (err) => {
            assert.ok(isAppError(err));
            assert.strictEqual(err.code, 'VALIDATION_ERROR');
            assert.match(err.message, message);
            return true;
          }
        );
      }
    });

    it('should reject invalid optional fields', () => {
      assert.throws(
        () =>
          buildCreateReportRequest({
            ...input,
            severityRating: 'severe' as never,
          }),
        /Invalid severity rating: severe/
      );
      assert.throws(
        () => buildCreateReportRequest({ ...input, weaknessId: 0 }),
        /weaknessId must be a positive integer/
      );
      assert.throws(
        () => buildCreateReportRequest({ ...input, structuredScopeId: 1.5 }),
        /structuredScopeId must be a positive integer/
      );
    });

    it('should surface the API error body when HackerOne rejects the report', async () => {
      mockAgent
        .get('https://api.hackerone.com')
        .intercept({ path: '/v1/hackers/reports', method: 'POST' })
        .reply(422, {
          errors: [{ status: 422, detail: 'Team does not accept reports' }],
        });

      await assert.rejects(
        () => createReport(client, input),
        (err) => {
          assert.ok(isAppError(err));
          assert.strictEqual(err.code, 'API_ERROR');
          assert.strictEqual(err.statusCode, 422);
          assert.match(err.message, /Team does not accept reports/);
          return true;
        }
      );
    });

    it('should throw an authentication error on 401', async () => {
      mockAgent
        .get('https://api.hackerone.com')
        .intercept({ path: '/v1/hackers/reports', method: 'POST' })
        .reply(401, {});

      await assert.rejects(
        () => createReport(client, input),
        (err) => {
          assert.ok(isAppError(err));
          assert.strictEqual(err.code, 'AUTHENTICATION_ERROR');
          return true;
        }
      );
    });
  });

  describe('reportUrl', () => {
    it('should build the hackerone.com report URL', () => {
      assert.strictEqual(reportUrl('1337'), 'https://hackerone.com/reports/1337');
    });
  });

  describe('listHackerWeaknesses', () => {
    it('should list the weaknesses of a program', async () => {
      mockAgent
        .get('https://api.hackerone.com')
        .intercept({
          path: '/v1/hackers/programs/myprogram/weaknesses?page%5Bnumber%5D=2&page%5Bsize%5D=50',
          method: 'GET',
        })
        .reply(200, {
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
        });

      const result = await listHackerWeaknesses(client, 'myprogram', {
        page: 2,
        pageSize: 50,
      });

      assert.strictEqual(result.data[0].id, '60');
      assert.strictEqual(result.data[0].attributes.external_id, 'cwe-79');
    });
  });

  describe('listHackerStructuredScopes', () => {
    it('should list the structured scopes of a program', async () => {
      mockAgent
        .get('https://api.hackerone.com')
        .intercept({
          path: '/v1/hackers/programs/myprogram/structured_scopes',
          method: 'GET',
        })
        .reply(200, {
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
        });

      const result = await listHackerStructuredScopes(client, 'myprogram');

      assert.strictEqual(result.data[0].id, '1234');
      assert.strictEqual(
        result.data[0].attributes.asset_identifier,
        'https://example.com'
      );
    });
  });
});
