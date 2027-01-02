#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { HackerOneClient } from '../lib/client.ts';
import {
  ReportState,
  severityRatings,
  type CustomFieldValue,
  type ReportStateValue,
  type SeverityRating,
} from '../lib/types.ts';
import {
  changeableReportStates,
  isChangeableReportState,
  reportStates,
} from '../lib/states.ts';
import {
  runProgramsList,
  runProgramsShow,
  runProgramsCustomFields,
  runProgramsWeaknesses,
  runProgramsScopes,
} from './commands/programs.ts';
import {
  runReportsList,
  runReportsShow,
  runReportsComment,
  runReportsState,
  runReportsCustomField,
  runReportsCreate,
} from './commands/reports.ts';
import { runReportsAnalytics } from './commands/analytics.ts';
import { runDownloadReport, runDownloadBulk } from './commands/download.ts';
import { printError } from './output.ts';

const HELP = `
HackerOne CLI

Usage:
  hackerone <command> [options]

Commands:
  programs list             List your programs
  programs show <id>        Show program details
  programs custom-fields <id>
                            List the custom fields a program defines
  programs weaknesses <handle>
                            List a program's weaknesses (Hacker API)
  programs scopes <handle>  List a program's structured scopes (Hacker API)
  reports list              List reports
  reports show <id>         Show report details
  reports comment <id>      Post a comment on a report
  reports state <id> <state>
                            Change a report's state (message visible to reporter)
  reports custom-field <id> <field> <value>
                            Set a custom field, given by ID or label
  reports create            Submit a new report as a reporter (Hacker API)
  reports analytics         Build an analytics dashboard, SVG charts, and CSV
  download <id>             Download a report with attachments
  download --program <h>    Download all reports from a program

Options:
  --help, -h                Show this help message
  --json                    Output as JSON

Programs Options:
  --page <n>                Page number (default: 1)
  --limit <n>               Results per page (default: 25, max: 100)
  --scopes                  Include structured scopes (with show)

Reports Options:
  --program <handle>        Filter by program handle
  --state <state>           Filter by state (can be repeated)
  --severity <level>        Filter by severity (can be repeated)
  --page <n>                Page number (default: 1)
  --limit <n>               Results per page (default: 25, max: 100)
  --with-comments           Include comments (requires --program)
  --message <text>          Message for reports comment and reports state
  --message-file <path>     Read the message from a file ("-" for stdin)
  --internal                Post an internal (team-only) comment
  --attachment-id <id>      Attach a file to a comment or state change
                            (can be repeated)
  --original-report-id <id> Original report when changing the state to
                            duplicate

Reports Create Options (Hacker API):
  --program <handle>        Program that receives the report (required)
  --title <text>            Report title (required)
  --body-file <path>        Vulnerability information, Markdown (required;
                            "-" for stdin)
  --impact <text>           Security impact (this or --impact-file required)
  --impact-file <path>      Read the impact from a file ("-" for stdin)
  --severity <rating>       none, low, medium, high, or critical
  --weakness-id <id>        Weakness ID; see programs weaknesses
  --scope-id <id>           Structured scope ID; see programs scopes
  --custom-field <id>=<value>
                            Answer a program's custom field (can be repeated)
  --dry-run                 Print the request body and send nothing

Analytics Options:
  --program <handle>        Program handle (required)
  --years <n>               Number of years to fetch (default: 3)
  --since <date>            Start date (ISO-8601); overrides --years
  --until <date>            End date (ISO-8601); default: now
  --output-dir <path>       Output directory (default: ./<program>-analytics)
  --title <text>            Dashboard title (default: HackerOne <program> program)

Download Options:
  --output-dir <path>       Output directory (default: ./reports)
  --program <handle>        Download all reports from program
  --state <state>           Filter by state when bulk downloading

Report states (reports state accepts all except retesting):
${formatReportStates()}
  Closed reports can only move back to new or triaged.

Environment:
  HACKERONE_API_IDENTIFIER  API identifier (required)
  HACKERONE_API_TOKEN       API token (required)
  HACKERONE_USERNAME        Reporter's API username, for Hacker API commands
                            (reports create, programs weaknesses, programs
                            scopes). Falls back to HACKERONE_USER, then
                            HACKERONE_user, then HACKERONE_API_IDENTIFIER.
                            HACKERONE_API_TOKEN is then the reporter's token.

Examples:
  hackerone programs list
  hackerone programs show 12345 --scopes
  hackerone programs custom-fields 12345
  hackerone reports list --program myprogram --state triaged
  hackerone reports list --state new --state triaged
  hackerone reports show 12345 --with-comments --program myprogram
  hackerone reports comment 12345 --message "A fix has been deployed. Can you retest?"
  hackerone reports comment 12345 --message "Internal triage note" --internal
  hackerone reports comment 12345 --message "See attached POC" --attachment-id 42
  hackerone reports comment 12345 --internal --message-file notes.md
  hackerone reports state 12345 triaged --message-file reply.md
  hackerone reports state 12345 informative --message "Accepted risk"
  hackerone reports state 12345 duplicate --message "Already reported" --original-report-id 11111
  hackerone programs weaknesses myprogram
  hackerone programs scopes myprogram
  hackerone reports create --program myprogram --title "XSS in search" --body-file report.md --impact-file impact.md --severity medium --dry-run
  hackerone reports create --program myprogram --title "XSS in search" --body-file report.md --impact "Session theft" --severity medium --weakness-id 60 --scope-id 1234
  hackerone reports custom-field 12345 "Product Squad" Backend
  hackerone reports analytics --program myprogram --years 2 --output-dir ./analytics
  hackerone download 12345 --output-dir ./downloads
  hackerone download --program myprogram --state triaged
`.trim();

function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Lists every state with its definition, aligned with the option columns.
function formatReportStates(): string {
  const column = 28;
  return reportStates
    .map(({ state, status, definition, requiresMessage }) => {
      const label = status === 'open' ? 'Open' : 'Closed';
      const summary = `${label}${requiresMessage ? ', message required' : ''}. ${definition}`;
      const [first, ...rest] = wrap(summary, 80 - column);
      return [
        `  ${state.padEnd(column - 2)}${first}`,
        ...rest.map((line) => `${' '.repeat(column)}${line}`),
      ].join('\n');
    })
    .join('\n');
}

function getClient(): HackerOneClient {
  const apiIdentifier = process.env.HACKERONE_API_IDENTIFIER;
  const apiToken = process.env.HACKERONE_API_TOKEN;

  if (!apiIdentifier || !apiToken) {
    printError(
      'HACKERONE_API_IDENTIFIER and HACKERONE_API_TOKEN environment variables are required'
    );
    process.exit(1);
  }

  return new HackerOneClient({
    apiIdentifier,
    apiToken,
    baseUrl: process.env.HACKERONE_BASE_URL,
  });
}

// Hacker API commands authenticate as a reporter: the API username with the
// reporter's API token.
function getHackerClient(): HackerOneClient {
  const username =
    process.env.HACKERONE_USERNAME ||
    process.env.HACKERONE_USER ||
    process.env.HACKERONE_user ||
    process.env.HACKERONE_API_IDENTIFIER;
  const apiToken = process.env.HACKERONE_API_TOKEN;

  if (!username || !apiToken) {
    printError(
      'HACKERONE_USERNAME (or HACKERONE_API_IDENTIFIER) and HACKERONE_API_TOKEN environment variables are required'
    );
    process.exit(1);
  }

  return new HackerOneClient({
    apiIdentifier: username,
    apiToken,
    baseUrl: process.env.HACKERONE_BASE_URL,
  });
}

function readTextFile(path: string): string {
  try {
    return readFileSync(path === '-' ? 0 : path, 'utf8').trim();
  } catch (err) {
    printError(
      `Cannot read ${path === '-' ? 'stdin' : path}: ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  }
}

function parseCustomFields(values: Array<string | boolean>): CustomFieldValue[] {
  return values.map((value) => {
    const match = typeof value === 'string' ? /^(\d+)=(.*)$/s.exec(value) : null;
    if (!match || Number(match[1]) <= 0) {
      printError(
        `Invalid --custom-field${typeof value === 'string' ? `: ${value}` : ''}. Use <id>=<value>`
      );
      process.exit(1);
    }
    return { customFieldAttributeId: Number(match[1]), value: match[2] };
  });
}

function readMessage(options: ParsedOptions): string | undefined {
  if (options.message !== undefined && options.messageFile !== undefined) {
    printError('Use either --message or --message-file, not both');
    process.exit(1);
  }
  if (options.messageFile !== undefined) {
    const source = options.messageFile === '-' ? 0 : options.messageFile;
    return readFileSync(source, 'utf8').trim();
  }
  return options.message;
}

// With strict: false, parseArgs yields `true` for a string option given
// without a value, so reject anything that is not a string of digits.
function parseIds(values: Array<string | boolean>, label: string): number[] {
  return values.map((value) => {
    if (typeof value !== 'string') {
      printError(`Missing ${label}`);
      process.exit(1);
    }
    const n = /^\d+$/.test(value) ? Number(value) : NaN;
    if (!Number.isSafeInteger(n) || n <= 0) {
      printError(`Invalid ${label}: ${value}`);
      process.exit(1);
    }
    return n;
  });
}

function parseStates(values: string[]): ReportStateValue[] {
  const validStates = Object.values(ReportState);
  const result: ReportStateValue[] = [];

  for (const value of values) {
    if (!validStates.includes(value as ReportStateValue)) {
      printError(`Invalid state: ${value}. Valid states: ${validStates.join(', ')}`);
      process.exit(1);
    }
    result.push(value as ReportStateValue);
  }

  return result;
}

interface ParsedOptions {
  help: boolean;
  json: boolean;
  page: string | undefined;
  limit: string | undefined;
  program: string[];
  state: string[];
  severity: string[];
  scopes: boolean;
  withComments: boolean;
  outputDir: string | undefined;
  message: string | undefined;
  messageFile: string | undefined;
  internal: boolean;
  attachmentIds: Array<string | boolean>;
  originalReportId: string | boolean | undefined;
  years: string | boolean | undefined;
  since: string | boolean | undefined;
  until: string | boolean | undefined;
  title: string | boolean | undefined;
  bodyFile: string | boolean | undefined;
  impact: string | boolean | undefined;
  impactFile: string | boolean | undefined;
  weaknessId: string | boolean | undefined;
  scopeId: string | boolean | undefined;
  customFields: Array<string | boolean>;
  dryRun: boolean;
}

function readOptionalString(
  value: string | boolean | undefined,
  flag: string
): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') {
    printError(`Missing value for ${flag}`);
    process.exit(1);
  }
  return value;
}

function parseOptions(args: string[]): { options: ParsedOptions; positionals: string[] } {
  const { values, positionals } = parseArgs({
    args,
    options: {
      help: { type: 'boolean', short: 'h', default: false },
      json: { type: 'boolean', default: false },
      page: { type: 'string' },
      limit: { type: 'string' },
      program: { type: 'string', multiple: true, default: [] },
      state: { type: 'string', multiple: true, default: [] },
      severity: { type: 'string', multiple: true, default: [] },
      scopes: { type: 'boolean', default: false },
      'with-comments': { type: 'boolean', default: false },
      'output-dir': { type: 'string' },
      message: { type: 'string' },
      'message-file': { type: 'string' },
      internal: { type: 'boolean', default: false },
      'attachment-id': { type: 'string', multiple: true, default: [] },
      'original-report-id': { type: 'string' },
      years: { type: 'string' },
      since: { type: 'string' },
      until: { type: 'string' },
      title: { type: 'string' },
      'body-file': { type: 'string' },
      impact: { type: 'string' },
      'impact-file': { type: 'string' },
      'weakness-id': { type: 'string' },
      'scope-id': { type: 'string' },
      'custom-field': { type: 'string', multiple: true, default: [] },
      'dry-run': { type: 'boolean', default: false },
    },
    allowPositionals: true,
    strict: false,
  });

  return {
    options: {
      help: values.help as boolean,
      json: values.json as boolean,
      page: values.page as string | undefined,
      limit: values.limit as string | undefined,
      program: values.program as string[],
      state: values.state as string[],
      severity: values.severity as string[],
      scopes: values.scopes as boolean,
      withComments: values['with-comments'] as boolean,
      outputDir: values['output-dir'] as string | undefined,
      message: values.message as string | undefined,
      messageFile: values['message-file'] as string | undefined,
      internal: values.internal as boolean,
      attachmentIds: values['attachment-id'] as Array<string | boolean>,
      originalReportId: values['original-report-id'] as string | boolean | undefined,
      years: values.years as string | boolean | undefined,
      since: values.since as string | boolean | undefined,
      until: values.until as string | boolean | undefined,
      title: values.title as string | boolean | undefined,
      bodyFile: values['body-file'] as string | boolean | undefined,
      impact: values.impact as string | boolean | undefined,
      impactFile: values['impact-file'] as string | boolean | undefined,
      weaknessId: values['weakness-id'] as string | boolean | undefined,
      scopeId: values['scope-id'] as string | boolean | undefined,
      customFields: values['custom-field'] as Array<string | boolean>,
      dryRun: values['dry-run'] as boolean,
    },
    positionals,
  };
}

// Runs a Hacker API command. Returns false when the command is not one.
async function runHackerCommand(
  command: string,
  subcommand: string | undefined,
  options: ParsedOptions,
  positionals: string[]
): Promise<boolean> {
  if (
    command === 'programs' &&
    (subcommand === 'weaknesses' || subcommand === 'scopes')
  ) {
    const handle = positionals[0];
    if (!handle) {
      printError('Program handle required');
      process.exit(1);
    }
    const run =
      subcommand === 'weaknesses' ? runProgramsWeaknesses : runProgramsScopes;
    await run(getHackerClient(), handle, {
      page: options.page ? parseInt(options.page, 10) : undefined,
      limit: options.limit ? parseInt(options.limit, 10) : undefined,
      json: options.json,
    });
    return true;
  }

  if (command === 'reports' && subcommand === 'create') {
    if (options.program.length !== 1 || typeof options.program[0] !== 'string') {
      printError('A single --program <handle> is required to create a report');
      process.exit(1);
    }
    const title = readOptionalString(options.title, '--title');
    if (!title?.trim()) {
      printError('--title <text> is required to create a report');
      process.exit(1);
    }
    const bodyFile = readOptionalString(options.bodyFile, '--body-file');
    if (!bodyFile) {
      printError('--body-file <path> is required to create a report');
      process.exit(1);
    }
    const impactText = readOptionalString(options.impact, '--impact');
    const impactFile = readOptionalString(options.impactFile, '--impact-file');
    if (impactText !== undefined && impactFile !== undefined) {
      printError('Use either --impact or --impact-file, not both');
      process.exit(1);
    }
    if (impactText === undefined && impactFile === undefined) {
      printError(
        '--impact <text> or --impact-file <path> is required to create a report'
      );
      process.exit(1);
    }
    if (bodyFile === '-' && impactFile === '-') {
      printError('Only one of --body-file and --impact-file can read stdin');
      process.exit(1);
    }
    if (options.severity.length > 1) {
      printError('reports create accepts a single --severity');
      process.exit(1);
    }
    const severity = options.severity[0];
    if (
      severity !== undefined &&
      !severityRatings.includes(severity as SeverityRating)
    ) {
      printError(
        `Invalid severity: ${severity}. Valid severities: ${severityRatings.join(', ')}`
      );
      process.exit(1);
    }
    const [weaknessId] =
      options.weaknessId === undefined
        ? []
        : parseIds([options.weaknessId], 'weakness ID');
    const [structuredScopeId] =
      options.scopeId === undefined
        ? []
        : parseIds([options.scopeId], 'scope ID');
    const customFieldValues = parseCustomFields(options.customFields);

    const vulnerabilityInformation = readTextFile(bodyFile);
    if (!vulnerabilityInformation) {
      printError(`--body-file ${bodyFile} is empty`);
      process.exit(1);
    }
    const impact =
      impactFile !== undefined ? readTextFile(impactFile) : impactText!.trim();
    if (!impact) {
      printError('The impact is empty');
      process.exit(1);
    }

    await runReportsCreate(getHackerClient, {
      program: options.program[0],
      title,
      vulnerabilityInformation,
      impact,
      severityRating: severity as SeverityRating | undefined,
      weaknessId,
      structuredScopeId,
      customFieldValues,
      dryRun: options.dryRun,
      json: options.json,
    });
    return true;
  }

  return false;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    console.log(HELP);
    return;
  }

  const command = args[0];
  const subcommand = args[1];

  const { options, positionals } = parseOptions(
    args.slice(command === 'download' ? 1 : 2)
  );

  if (options.help) {
    console.log(HELP);
    return;
  }

  // Hacker API commands authenticate as a reporter and resolve their own
  // credentials; see getHackerClient().
  if (await runHackerCommand(command, subcommand, options, positionals)) return;

  const client = getClient();

  switch (command) {
    case 'programs':
      if (subcommand === 'list') {
        await runProgramsList(client, {
          page: options.page ? parseInt(options.page, 10) : undefined,
          limit: options.limit ? parseInt(options.limit, 10) : undefined,
          json: options.json,
        });
      } else if (subcommand === 'show') {
        const programId = positionals[0];
        if (!programId) {
          printError('Program ID required');
          process.exit(1);
        }
        await runProgramsShow(client, programId, {
          json: options.json,
          scopes: options.scopes,
        });
      } else if (subcommand === 'custom-fields') {
        const programId = positionals[0];
        if (!programId) {
          printError('Program ID required');
          process.exit(1);
        }
        await runProgramsCustomFields(client, programId, { json: options.json });
      } else {
        printError(`Unknown subcommand: ${subcommand}`);
        console.log(HELP);
        process.exit(1);
      }
      break;

    case 'reports':
      if (subcommand === 'list') {
        const states = options.state.length > 0 ? parseStates(options.state) : undefined;
        await runReportsList(client, {
          program: options.program.length === 1 ? options.program[0] : options.program.length > 0 ? options.program : undefined,
          state: states?.length === 1 ? states[0] : states,
          severity: options.severity.length > 0 ? options.severity : undefined,
          page: options.page ? parseInt(options.page, 10) : undefined,
          limit: options.limit ? parseInt(options.limit, 10) : undefined,
          json: options.json,
        });
      } else if (subcommand === 'show') {
        const reportId = positionals[0];
        if (!reportId) {
          printError('Report ID required');
          process.exit(1);
        }
        await runReportsShow(client, reportId, {
          withComments: options.withComments,
          program: options.program[0],
          json: options.json,
        });
      } else if (subcommand === 'comment') {
        const reportId = positionals[0];
        if (!reportId) {
          printError('Report ID required');
          process.exit(1);
        }
        const message = readMessage(options);
        if (!message) {
          printError(
            '--message <text> or --message-file <path> is required to post a comment'
          );
          process.exit(1);
        }
        await runReportsComment(client, reportId, {
          message,
          internal: options.internal,
          attachmentIds: parseIds(options.attachmentIds, 'attachment ID'),
          json: options.json,
        });
      } else if (subcommand === 'state') {
        const [reportId, stateArg] = positionals;
        if (!reportId || !stateArg) {
          printError('Report ID and state required');
          process.exit(1);
        }
        if (!isChangeableReportState(stateArg)) {
          printError(
            `Invalid state: ${stateArg}. Valid states: ${changeableReportStates.join(', ')}`
          );
          process.exit(1);
        }
        const [originalReportId] =
          options.originalReportId === undefined
            ? []
            : parseIds([options.originalReportId], 'original report ID');
        await runReportsState(client, reportId, stateArg, {
          message: readMessage(options),
          originalReportId,
          attachmentIds: parseIds(options.attachmentIds, 'attachment ID'),
          json: options.json,
        });
      } else if (subcommand === 'custom-field') {
        const [reportId, field, value] = positionals;
        if (!reportId || !field || !value) {
          printError('Report ID, custom field (ID or label), and value required');
          process.exit(1);
        }
        if (positionals.length > 3) {
          printError('Too many arguments; quote a label or value that has spaces');
          process.exit(1);
        }
        await runReportsCustomField(client, reportId, field, value, {
          json: options.json,
        });
      } else if (subcommand === 'analytics') {
        const program = options.program[0];
        if (!program) {
          printError('--program <handle> is required');
          process.exit(1);
        }
        if (options.program.length > 1) {
          printError('reports analytics accepts a single --program');
          process.exit(1);
        }
        const yearsRaw = readOptionalString(options.years, '--years');
        let years: number | undefined;
        if (yearsRaw !== undefined) {
          years = Number(yearsRaw);
          if (!Number.isFinite(years) || years <= 0) {
            printError('--years must be a positive number');
            process.exit(1);
          }
        }
        await runReportsAnalytics(client, {
          program,
          years,
          since: readOptionalString(options.since, '--since'),
          until: readOptionalString(options.until, '--until'),
          outputDir: options.outputDir,
          title: readOptionalString(options.title, '--title'),
          json: options.json,
        });
      } else {
        printError(`Unknown subcommand: ${subcommand}`);
        console.log(HELP);
        process.exit(1);
      }
      break;

    case 'download': {
      const reportId = positionals[0];
      const states = options.state.length > 0 ? parseStates(options.state) : undefined;

      if (reportId) {
        // Download single report
        await runDownloadReport(client, reportId, {
          outputDir: options.outputDir,
          program: options.program[0],
          state: states?.length === 1 ? states[0] : states,
        });
      } else if (options.program.length > 0) {
        // Bulk download
        await runDownloadBulk(client, {
          program: options.program[0],
          outputDir: options.outputDir,
          state: states?.length === 1 ? states[0] : states,
        });
      } else {
        printError('Report ID or --program required');
        process.exit(1);
      }
      break;
    }

    default:
      printError(`Unknown command: ${command}`);
      console.log(HELP);
      process.exit(1);
  }
}

main().catch((err) => {
  printError(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
