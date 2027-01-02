// Report states as const object (not enum)
// See https://docs.hackerone.com/en/articles/8475030-report-states
export const ReportState = {
  New: 'new',
  PendingProgramReview: 'pending-program-review',
  Triaged: 'triaged',
  NeedsMoreInfo: 'needs-more-info',
  Retesting: 'retesting',
  Resolved: 'resolved',
  NotApplicable: 'not-applicable',
  Informative: 'informative',
  Duplicate: 'duplicate',
  Spam: 'spam',
} as const;

export type ReportStateValue = (typeof ReportState)[keyof typeof ReportState];

/**
 * States a report can be moved to with changeReportState(). HackerOne sets
 * `retesting` through its retest flow, so a state change cannot target it.
 */
export type ChangeableReportState = Exclude<
  ReportStateValue,
  typeof ReportState.Retesting
>;

/** What a report state means and how it can be used. */
export interface ReportStateInfo {
  /** The state value used by the API. */
  state: ReportStateValue;
  /** Open reports still need action; closed reports are finished. */
  status: 'open' | 'closed';
  /** What the state means, including its effect on the reporter's reputation. */
  definition: string;
  /** Whether changeReportState() can move a report to this state. */
  changeable: boolean;
  /** Whether HackerOne requires a message to move a report to this state. */
  requiresMessage: boolean;
}

// Configuration
export interface HackerOneConfig {
  apiIdentifier: string;
  apiToken: string;
  baseUrl?: string;
}

// Pagination
export interface PaginationOptions {
  page?: number;
  pageSize?: number;
}

export interface ReportFilterOptions extends PaginationOptions {
  state?: ReportStateValue | ReportStateValue[];
  program?: string | string[];
  severity?: string[];
  /** Only include reports created after this ISO-8601 timestamp. */
  createdAfter?: string;
  /** Only include reports created before this ISO-8601 timestamp. */
  createdBefore?: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  links: {
    self: string;
    next?: string;
    prev?: string;
    last?: string;
  };
}

// Program
export interface Program {
  id: string;
  type: 'program';
  attributes: {
    handle: string;
    policy?: string;
    created_at: string;
    updated_at: string;
  };
  relationships?: {
    /** Only returned by getProgram(). */
    custom_field_attributes?: { data: CustomFieldAttribute[] };
  };
}

// Custom fields
/** A custom field that a program defines for its reports. */
export interface CustomFieldAttribute {
  id: string;
  type: 'custom-field-attribute';
  attributes: {
    field_type: string; // 'Text', 'List', etc.
    label: string;
    /** Whether the field is internal to the program's team. */
    internal: boolean;
    required: boolean;
    /** For a List field, its comma-separated options. */
    configuration: string | null;
    helper_text: string | null;
    error_message: string | null;
    checkbox_text: string | null;
    regex: string | null;
    created_at: string;
    updated_at: string;
    archived_at: string | null;
  };
}

/** The value of a custom field on a report. */
export interface ReportCustomField {
  id: string;
  type: 'custom-field-value';
  attributes: {
    value: string;
    created_at: string;
    updated_at: string;
  };
  relationships?: {
    custom_field_attribute?: { data: CustomFieldAttribute };
  };
}

// Attachment
export interface Attachment {
  id: string;
  type: 'attachment';
  attributes: {
    file_name: string;
    content_type: string;
    file_size: number;
    expiring_url: string;
    created_at: string;
  };
}

interface RelationshipResource {
  id: string;
  type: string;
  attributes?: {
    handle?: string;
    username?: string;
    reputation?: number | null;
    name?: string | null;
    external_id?: string | null;
    asset_identifier?: string | null;
    asset_type?: string | null;
    eligible_for_bounty?: boolean;
    max_severity?: string | null;
    rating?: string | null;
    calculation_method?: string | null;
    created_at?: string | null;
  };
}

// Comment creation
// See https://api.hackerone.com/customer-resources/#reports-create-comment
export interface CreateCommentOptions {
  /** The message to post. */
  message: string;
  /** Whether the comment should be internal (team-only) or public. Defaults to false. */
  internal?: boolean;
  /** Optional attachment IDs to include with the comment. */
  attachmentIds?: number[];
}

// State change
// See https://api.hackerone.com/customer-resources/#reports-change-state
export interface ChangeStateOptions {
  /**
   * Message posted with the state change. It is visible to the reporter.
   * Required for needs-more-info, informative, and duplicate.
   */
  message?: string;
  /** Only for duplicate: the ID of the original report this one duplicates. */
  originalReportId?: number;
  /** Optional attachment IDs to include with the message. */
  attachmentIds?: number[];
}

// Activity
export interface Activity {
  id: string;
  type: string; // 'activity-comment', 'activity-state-change', etc.
  attributes: {
    message: string | null;
    created_at: string;
    updated_at: string;
    internal: boolean;
  };
  relationships?: {
    actor?: { data: RelationshipResource };
    attachments?: { data: Attachment[] };
  };
}

// Report
export interface Report {
  id: string;
  type: 'report';
  attributes: {
    title: string;
    state: ReportStateValue;
    main_state?: ReportStateValue | null;
    created_at: string;
    submitted_at: string;
    vulnerability_information: string;
    triaged_at: string | null;
    closed_at: string | null;
    disclosed_at?: string | null;
    bounty_awarded_at?: string | null;
    swag_awarded_at?: string | null;
    last_activity_at: string | null;
    first_program_activity_at: string | null;
    last_program_activity_at?: string | null;
    last_reporter_activity_at?: string | null;
    last_public_activity_at?: string | null;
    reporter_agreed_on_going_public_at?: string | null;
    cve_ids?: string[];
    source?: string | null;
    severity_rating: string | null;
  };
  relationships: {
    program: { data: RelationshipResource };
    reporter?: { data: RelationshipResource };
    activities?: { data: Activity[] };
    attachments?: { data: Attachment[] };
    severity?: { data?: RelationshipResource };
    weakness?: { data?: RelationshipResource };
    structured_scope?: { data?: RelationshipResource };
    custom_field_values?: { data?: ReportCustomField[] };
    bounties?: {
      data?: Array<{
        id: string;
        type: string;
        attributes?: {
          amount?: string;
          bonus_amount?: string;
          awarded_amount?: string;
          awarded_bonus_amount?: string;
          awarded_currency?: string | null;
          created_at?: string | null;
        };
      }>;
    };
    inboxes?: {
      data?: Array<{
        id: string;
        type: string;
        attributes?: { name?: string | null };
      }>;
    };
  };
}

// Structured Scope
export interface StructuredScope {
  id: string;
  type: 'structured-scope';
  attributes: {
    asset_identifier: string;
    asset_type: string;
    eligible_for_bounty: boolean;
    eligible_for_submission: boolean;
    instruction: string | null;
    max_severity: string;
    created_at: string;
    updated_at: string;
  };
}

// Hacker API: the reporter-side API under /hackers.
// See https://api.hackerone.com/hacker-resources/

/** Severity ratings accepted when submitting a report. */
export const severityRatings = [
  'none',
  'low',
  'medium',
  'high',
  'critical',
] as const;

export type SeverityRating = (typeof severityRatings)[number];

/** An answer to one of a program's custom report fields. */
export interface CustomFieldValue {
  /** The ID of the custom field. */
  customFieldAttributeId: number;
  /** The answer; "true" or "false" for a checkbox. */
  value?: string;
}

// Report submission
// See https://api.hackerone.com/hacker-resources/#reports-create-report
export interface CreateReportOptions {
  /** Handle of the program (team) that receives the report. */
  program: string;
  /** Report title. */
  title: string;
  /** Details, steps to reproduce, and references. Markdown. */
  vulnerabilityInformation: string;
  /** The security impact an attacker could achieve. Markdown. */
  impact: string;
  severityRating?: SeverityRating;
  /** A weakness ID from listHackerWeaknesses(). */
  weaknessId?: number;
  /** A structured scope ID from listHackerStructuredScopes(). */
  structuredScopeId?: number;
  /** Required when the program has required custom fields. */
  customFieldValues?: CustomFieldValue[];
}

/** The request body createReport() sends to POST /hackers/reports. */
export interface CreateReportRequest {
  data: {
    type: 'report';
    attributes: {
      team_handle: string;
      title: string;
      vulnerability_information: string;
      impact: string;
      severity_rating?: SeverityRating;
      weakness_id?: number;
      structured_scope_id?: number;
      custom_field_values?: Array<{
        custom_field_attribute_id: number;
        value?: string;
      }>;
    };
  };
}

/** A report as the Hacker API returns it to its reporter. */
export interface HackerReport {
  id: string;
  type: 'report';
  attributes: {
    title: string;
    state: ReportStateValue;
    created_at: string;
    vulnerability_information: string;
    triaged_at?: string | null;
    closed_at?: string | null;
    disclosed_at?: string | null;
    bounty_awarded_at?: string | null;
    swag_awarded_at?: string | null;
    last_activity_at?: string | null;
    first_program_activity_at?: string | null;
    last_program_activity_at?: string | null;
    last_reporter_activity_at?: string | null;
    last_public_activity_at?: string | null;
    reporter_agreed_on_going_public_at?: string | null;
    cve_ids?: string[];
    original_report_id?: number | string | null;
    subscribed?: boolean;
    self_closed?: boolean;
    comments_closed?: boolean;
    permissions?: Record<string, boolean>;
  };
  relationships?: {
    program?: { data: RelationshipResource };
    reporter?: { data: RelationshipResource };
    severity?: { data?: RelationshipResource };
    weakness?: { data?: RelationshipResource };
    structured_scope?: { data?: RelationshipResource };
    attachments?: { data: Attachment[] };
    activities?: { data: Activity[] };
  };
}

// Weakness
export interface Weakness {
  id: string;
  type: 'weakness';
  attributes: {
    name: string;
    description: string | null;
    external_id: string | null;
    created_at: string;
  };
}
