// The Hacker API: the reporter-side API under /hackers. It authenticates with
// a reporter's API username and token, not a program's API identifier.
// See https://api.hackerone.com/hacker-resources/
import type { HackerOneClient } from './client.ts';
import { validationError } from './errors.ts';
import {
  severityRatings,
  type CreateReportOptions,
  type CreateReportRequest,
  type HackerReport,
  type PaginatedResponse,
  type PaginationOptions,
  type StructuredScope,
  type Weakness,
} from './types.ts';

function requireText(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw validationError(`${name} is required to create a report`);
  }
  return value;
}

function requireId(value: unknown, name: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw validationError(`${name} must be a positive integer`);
  }
  return value;
}

/**
 * Validate report submission input and build the request body that
 * createReport() sends. Throws a VALIDATION_ERROR on invalid input. Use it to
 * preview a submission without sending it.
 */
export function buildCreateReportRequest(
  options: CreateReportOptions
): CreateReportRequest {
  const attributes: CreateReportRequest['data']['attributes'] = {
    team_handle: requireText(options?.program, 'program').trim(),
    title: requireText(options.title, 'title').trim(),
    vulnerability_information: requireText(
      options.vulnerabilityInformation,
      'vulnerabilityInformation'
    ),
    impact: requireText(options.impact, 'impact'),
  };

  if (options.severityRating !== undefined) {
    if (!severityRatings.includes(options.severityRating)) {
      throw validationError(
        `Invalid severity rating: ${options.severityRating}. Valid ratings: ${severityRatings.join(', ')}`
      );
    }
    attributes.severity_rating = options.severityRating;
  }
  if (options.weaknessId !== undefined) {
    attributes.weakness_id = requireId(options.weaknessId, 'weaknessId');
  }
  if (options.structuredScopeId !== undefined) {
    attributes.structured_scope_id = requireId(
      options.structuredScopeId,
      'structuredScopeId'
    );
  }
  if (options.customFieldValues?.length) {
    attributes.custom_field_values = options.customFieldValues.map((field) => ({
      custom_field_attribute_id: requireId(
        field.customFieldAttributeId,
        'customFieldAttributeId'
      ),
      ...(field.value !== undefined ? { value: field.value } : {}),
    }));
  }

  return { data: { type: 'report', attributes } };
}

/**
 * Submit a new report to a program as a reporter.
 *
 * The client must be created with the reporter's API username as
 * `apiIdentifier`. Invalid input throws a VALIDATION_ERROR before any request
 * is sent; see buildCreateReportRequest().
 * See https://api.hackerone.com/hacker-resources/#reports-create-report
 */
export async function createReport(
  client: HackerOneClient,
  options: CreateReportOptions
): Promise<HackerReport> {
  const body = buildCreateReportRequest(options);
  const response = await client.request<
    { data: HackerReport } | HackerReport
  >('POST', '/hackers/reports', undefined, body);
  return 'data' in response ? response.data : response;
}

/** The hackerone.com page of a report. */
export function reportUrl(id: number | string): string {
  return `https://hackerone.com/reports/${id}`;
}

function pageParams(options?: PaginationOptions): Record<string, string> {
  const params: Record<string, string> = {};
  if (options?.page) params['page[number]'] = String(options.page);
  if (options?.pageSize) params['page[size]'] = String(options.pageSize);
  return params;
}

/**
 * List the weaknesses a program accepts, as a reporter. Their IDs are the
 * `weaknessId` of createReport().
 * See https://api.hackerone.com/hacker-resources/#programs-get-weaknesses
 */
export async function listHackerWeaknesses(
  client: HackerOneClient,
  handle: string,
  options?: PaginationOptions
): Promise<PaginatedResponse<Weakness>> {
  return client.request<PaginatedResponse<Weakness>>(
    'GET',
    `/hackers/programs/${encodeURIComponent(handle)}/weaknesses`,
    pageParams(options)
  );
}

/**
 * List a program's structured scopes, as a reporter. Their IDs are the
 * `structuredScopeId` of createReport().
 * See https://api.hackerone.com/hacker-resources/#programs-get-structured-scopes
 */
export async function listHackerStructuredScopes(
  client: HackerOneClient,
  handle: string,
  options?: PaginationOptions
): Promise<PaginatedResponse<StructuredScope>> {
  return client.request<PaginatedResponse<StructuredScope>>(
    'GET',
    `/hackers/programs/${encodeURIComponent(handle)}/structured_scopes`,
    pageParams(options)
  );
}
