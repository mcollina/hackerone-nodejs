import type { HackerOneClient } from './client.ts';
import { validationError } from './errors.ts';
import { getProgram } from './programs.ts';
import type { CustomFieldAttribute, ReportCustomField } from './types.ts';

/** List the custom fields a program defines for its reports. */
export async function listCustomFieldAttributes(
  client: HackerOneClient,
  programId: string
): Promise<CustomFieldAttribute[]> {
  const program = await getProgram(client, programId);
  return program.relationships?.custom_field_attributes?.data ?? [];
}

/**
 * Find a custom field by ID or by label. Labels are compared without regard to
 * case, and archived fields are skipped. Throws a VALIDATION_ERROR when no
 * field matches, or when several fields share the label.
 */
export function findCustomFieldAttribute(
  fields: CustomFieldAttribute[],
  idOrLabel: string
): CustomFieldAttribute {
  const active = fields.filter((field) => !field.attributes.archived_at);
  const byId = active.find((field) => field.id === idOrLabel);
  if (byId) return byId;

  const label = idOrLabel.toLowerCase();
  const matches = active.filter(
    (field) => field.attributes.label.toLowerCase() === label
  );
  if (matches.length === 1) return matches[0];

  if (matches.length > 1) {
    const ids = matches.map((field) => field.id).join(', ');
    throw validationError(
      `Several custom fields are labeled "${idOrLabel}"; use an ID instead: ${ids}`
    );
  }
  const available = active
    .map((field) => `${field.attributes.label} (${field.id})`)
    .join(', ');
  throw validationError(
    `Unknown custom field: ${idOrLabel}. Available: ${available || 'none'}`
  );
}

/**
 * Set the value of a custom field on a report, replacing any existing value.
 *
 * Returns the custom field values that HackerOne sends back for the report.
 * Requires the Report Management permission. An invalid ID or an empty value
 * throws a VALIDATION_ERROR before any request is sent.
 * See https://api.hackerone.com/customer-resources/#reports-manage-custom-field-values
 */
export async function setReportCustomField(
  client: HackerOneClient,
  reportId: number | string,
  customFieldAttributeId: number | string,
  value: string
): Promise<ReportCustomField[]> {
  const id = Number(customFieldAttributeId);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw validationError(`Invalid custom field ID: ${customFieldAttributeId}`);
  }
  // HackerOne removes the field from the report when the value is empty.
  if (!value) {
    throw validationError('A custom field value is required');
  }

  // The API returns a list, unlike the single value its documentation shows.
  const response = await client.request<{ data: ReportCustomField[] }>(
    'POST',
    `/reports/${reportId}/custom_field_values`,
    undefined,
    { data: { attributes: { custom_field_attribute_id: id, value } } }
  );
  return response.data;
}
