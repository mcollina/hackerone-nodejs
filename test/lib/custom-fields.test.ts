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
  findCustomFieldAttribute,
  listCustomFieldAttributes,
  setReportCustomField,
} from '../../src/lib/custom-fields.ts';
import { isAppError } from '../../src/lib/errors.ts';
import type { CustomFieldAttribute } from '../../src/lib/types.ts';
import programFixture from '../fixtures/program.json' with { type: 'json' };
import customFieldsFixture from '../fixtures/custom-fields.json' with { type: 'json' };

const fields = customFieldsFixture.data as CustomFieldAttribute[];
const isValidationError = (pattern: RegExp) => (err: unknown) =>
  isAppError(err) && err.code === 'VALIDATION_ERROR' && pattern.test(err.message);

describe('Custom fields API', () => {
  let mockAgent: MockAgent;
  let originalDispatcher: Dispatcher;
  let client: HackerOneClient;

  beforeEach(() => {
    originalDispatcher = getGlobalDispatcher();
    mockAgent = new MockAgent();
    setGlobalDispatcher(mockAgent);
    mockAgent.disableNetConnect();
    client = new HackerOneClient({
      apiIdentifier: 'test',
      apiToken: 'token',
    });
  });

  afterEach(async () => {
    setGlobalDispatcher(originalDispatcher);
    await mockAgent.close();
  });

  describe('listCustomFieldAttributes', () => {
    it('should list the custom fields of a program', async () => {
      mockAgent
        .get('https://api.hackerone.com')
        .intercept({ path: '/v1/programs/1', method: 'GET' })
        .reply(200, {
          data: {
            ...programFixture.data,
            relationships: { custom_field_attributes: customFieldsFixture },
          },
        });

      const result = await listCustomFieldAttributes(client, '1');

      assert.deepStrictEqual(
        result.map((field) => field.attributes.label),
        ['Product Squad', 'Ticket', 'Ticket']
      );
    });

    it('should return an empty list for a program without custom fields', async () => {
      mockAgent
        .get('https://api.hackerone.com')
        .intercept({ path: '/v1/programs/1', method: 'GET' })
        .reply(200, programFixture);

      assert.deepStrictEqual(await listCustomFieldAttributes(client, '1'), []);
    });
  });

  describe('findCustomFieldAttribute', () => {
    it('should find a field by ID', () => {
      assert.strictEqual(findCustomFieldAttribute(fields, '287').id, '287');
    });

    it('should find a field by label, ignoring case and archived fields', () => {
      assert.strictEqual(findCustomFieldAttribute(fields, 'product squad').id, '287');
      assert.strictEqual(findCustomFieldAttribute(fields, 'Ticket').id, '288');
    });

    it('should list the available fields when none matches', () => {
      assert.throws(
        () => findCustomFieldAttribute(fields, 'Missing'),
        isValidationError(/Missing.*Product Squad \(287\), Ticket \(288\)$/)
      );
      assert.throws(
        () => findCustomFieldAttribute(fields, '200'),
        isValidationError(/Unknown custom field: 200/)
      );
    });

    it('should reject a label shared by several fields', () => {
      const shared = [fields[1], { ...fields[1], id: '289' }];
      assert.throws(
        () => findCustomFieldAttribute(shared, 'Ticket'),
        isValidationError(/288, 289$/)
      );
    });
  });

  describe('setReportCustomField', () => {
    it('should send the field ID and value', async () => {
      let sent: unknown;
      mockAgent
        .get('https://api.hackerone.com')
        .intercept({
          path: '/v1/reports/12345/custom_field_values',
          method: 'POST',
          body: (body) => {
            sent = JSON.parse(body);
            return true;
          },
        })
        .reply(200, {
          data: [
            {
              id: '1337',
              type: 'custom-field-value',
              attributes: { value: 'Backend' },
              relationships: { custom_field_attribute: { data: fields[0] } },
            },
          ],
        });

      const result = await setReportCustomField(client, 12345, '287', 'Backend');

      assert.deepStrictEqual(sent, {
        data: { attributes: { custom_field_attribute_id: 287, value: 'Backend' } },
      });
      assert.deepStrictEqual(
        result.map((field) => field.attributes.value),
        ['Backend']
      );
    });

    it('should reject an invalid ID or an empty value without a request', async () => {
      for (const id of ['Ticket', '', 0, -1, 1.5]) {
        await assert.rejects(
          setReportCustomField(client, 12345, id, 'Backend'),
          isValidationError(/Invalid custom field ID/)
        );
      }
      await assert.rejects(
        setReportCustomField(client, 12345, 287, ''),
        isValidationError(/value is required/)
      );
    });
  });
});
