import type { HackerOneClient } from '../../lib/client.ts';
import { listReports, getReport, changeReportState } from '../../lib/reports.ts';
import { listActivities, filterComments, createComment } from '../../lib/activities.ts';
import {
  findCustomFieldAttribute,
  listCustomFieldAttributes,
  setReportCustomField,
} from '../../lib/custom-fields.ts';
import { validationError } from '../../lib/errors.ts';
import {
  buildCreateReportRequest,
  createReport,
  reportUrl,
} from '../../lib/hacker.ts';
import type {
  ChangeableReportState,
  CreateReportOptions,
  ReportStateValue,
} from '../../lib/types.ts';
import {
  formatReport,
  formatReportDetailed,
  formatActivity,
  formatCustomField,
  formatTable,
  printJson,
  printError,
} from '../output.ts';

export interface ReportsListOptions {
  program?: string | string[];
  state?: ReportStateValue | ReportStateValue[];
  severity?: string[];
  page?: number;
  limit?: number;
  json?: boolean;
}

export async function runReportsList(
  client: HackerOneClient,
  options: ReportsListOptions
): Promise<void> {
  if (!options.program) {
    printError('--program <handle> is required to list reports');
    process.exit(1);
  }

  try {
    const response = await listReports(client, {
      program: options.program,
      state: options.state,
      severity: options.severity,
      page: options.page,
      pageSize: options.limit,
    });

    if (options.json) {
      printJson(response);
      return;
    }

    if (response.data.length === 0) {
      console.log('No reports found.');
      return;
    }

    const headers = ['ID', 'State', 'Severity', 'Date', 'Title'];
    const rows = response.data.map((r) => [
      r.id,
      r.attributes.state,
      r.attributes.severity_rating ?? 'none',
      new Date(r.attributes.created_at).toLocaleDateString(),
      r.attributes.title.length > 60
        ? r.attributes.title.slice(0, 57) + '...'
        : r.attributes.title,
    ]);

    console.log(formatTable(headers, rows));

    if (response.links.next) {
      console.log(`\nPage ${options.page ?? 1} - more results available`);
    }
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

export interface ReportsShowOptions {
  withComments?: boolean;
  program?: string;
  json?: boolean;
}

export async function runReportsShow(
  client: HackerOneClient,
  reportId: string,
  options: ReportsShowOptions
): Promise<void> {
  try {
    const report = await getReport(client, reportId);

    let comments: ReturnType<typeof filterComments> = [];

    if (options.withComments && options.program) {
      const activitiesResponse = await listActivities(client, options.program, {
        reportId,
      });
      comments = filterComments(activitiesResponse.data);
    }

    if (options.json) {
      const data: { report: typeof report; comments?: typeof comments } = {
        report,
      };
      if (options.withComments) {
        data.comments = comments;
      }
      printJson(data);
      return;
    }

    console.log(formatReportDetailed(report));

    if (options.withComments) {
      if (!options.program) {
        console.log(
          '\nNote: --program required to fetch comments. Use --program <handle>'
        );
      } else if (comments.length > 0) {
        console.log('\n--- Comments ---');
        for (const comment of comments) {
          console.log(formatActivity(comment));
          console.log('');
        }
      } else {
        console.log('\nNo comments found.');
      }
    }
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

export interface ReportsCommentOptions {
  message: string;
  internal?: boolean;
  attachmentIds?: number[];
  json?: boolean;
}

export async function runReportsComment(
  client: HackerOneClient,
  reportId: string,
  options: ReportsCommentOptions
): Promise<void> {
  try {
    const comment = await createComment(client, reportId, {
      message: options.message,
      internal: options.internal ?? false,
      attachmentIds: options.attachmentIds,
    });

    if (options.json) {
      printJson(comment);
      return;
    }

    console.log(`Comment posted to report ${reportId}:`);
    console.log(formatActivity(comment));
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

export interface ReportsStateOptions {
  message?: string;
  originalReportId?: number;
  attachmentIds?: number[];
  json?: boolean;
}

export async function runReportsState(
  client: HackerOneClient,
  reportId: string,
  state: ChangeableReportState,
  options: ReportsStateOptions
): Promise<void> {
  try {
    const report = await changeReportState(client, reportId, state, {
      message: options.message,
      originalReportId: options.originalReportId,
      attachmentIds: options.attachmentIds,
    });

    if (options.json) {
      printJson(report);
      return;
    }

    console.log(`Report ${reportId} is now ${report.attributes.state}`);
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

export interface ReportsCreateOptions extends CreateReportOptions {
  /** Print the request body and send nothing. */
  dryRun?: boolean;
  json?: boolean;
}

/**
 * Submit a report through the Hacker API. `getClient` is only called when the
 * report is actually sent, so a dry run needs no credentials.
 */
export async function runReportsCreate(
  getClient: () => HackerOneClient,
  options: ReportsCreateOptions
): Promise<void> {
  const { dryRun, json, ...input } = options;

  try {
    if (dryRun) {
      printJson(buildCreateReportRequest(input));
      console.error('Dry run: nothing was sent to HackerOne.');
      return;
    }

    // Validate before resolving credentials so input errors come first.
    buildCreateReportRequest(input);
    const report = await createReport(getClient(), input);
    const url = reportUrl(report.id);

    if (json) {
      printJson({ id: report.id, url, report });
      return;
    }

    console.log(`Report ${report.id} created: ${url}`);
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

export async function runReportsCustomField(
  client: HackerOneClient,
  reportId: string,
  field: string,
  value: string,
  options: { json?: boolean }
): Promise<void> {
  try {
    let fieldId = field;
    // A label is looked up in the fields of the program that owns the report.
    if (!/^\d+$/.test(field)) {
      const report = await getReport(client, reportId);
      const programId = report.relationships?.program?.data?.id;
      if (!programId) {
        throw validationError(
          `Cannot look up "${field}": report ${reportId} has no program. Use the custom field ID instead`
        );
      }
      const fields = await listCustomFieldAttributes(client, programId);
      fieldId = findCustomFieldAttribute(fields, field).id;
    }

    const values = await setReportCustomField(client, reportId, fieldId, value);

    if (options.json) {
      printJson(values);
      return;
    }

    console.log(`Custom fields updated on report ${reportId}:`);
    for (const item of values) {
      console.log(`  - ${formatCustomField(item)}`);
    }
  } catch (err) {
    printError(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
