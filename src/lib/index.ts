// Client
export { HackerOneClient } from './client.ts';

// Types
export type {
  HackerOneConfig,
  PaginationOptions,
  ReportFilterOptions,
  PaginatedResponse,
  Program,
  Report,
  Activity,
  Attachment,
  StructuredScope,
  ReportStateValue,
  ChangeableReportState,
  ReportStateInfo,
  CreateCommentOptions,
  ChangeStateOptions,
  CustomFieldAttribute,
  ReportCustomField,
  SeverityRating,
  CustomFieldValue,
  CreateReportOptions,
  CreateReportRequest,
  HackerReport,
  Weakness,
} from './types.ts';

export { ReportState, severityRatings } from './types.ts';

// Report states
export {
  reportStates,
  changeableReportStates,
  getReportStateInfo,
  isChangeableReportState,
  validateStateChange,
} from './states.ts';

// Errors
export {
  authenticationError,
  notFoundError,
  rateLimitError,
  apiError,
  validationError,
  attachmentTooLargeError,
  isAppError,
  type AppError,
} from './errors.ts';

// Programs API
export { listPrograms, getProgram, listStructuredScopes } from './programs.ts';

// Reports API
export {
  listReports,
  getReport,
  listAllReports,
  changeReportState,
} from './reports.ts';

// Hacker API (reporter side)
export {
  createReport,
  buildCreateReportRequest,
  reportUrl,
  listHackerWeaknesses,
  listHackerStructuredScopes,
} from './hacker.ts';

// Custom fields
export {
  listCustomFieldAttributes,
  findCustomFieldAttribute,
  setReportCustomField,
} from './custom-fields.ts';

// Activities API
export {
  listActivities,
  filterComments,
  listAllActivities,
  createComment,
  type ActivityFilterOptions,
} from './activities.ts';

// Attachments
export {
  attachmentFileName,
  downloadAttachment,
  downloadAttachments,
  downloadReportWithAttachments,
  collectAllAttachments,
  listReportAttachments,
  type DownloadOptions,
  type DownloadedAttachment,
  type ListReportAttachmentsOptions,
} from './attachments.ts';
