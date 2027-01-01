export const STATE_ORDER = [
  'new',
  'pending-program-review',
  'triaged',
  'needs-more-info',
  'retesting',
  'resolved',
  'informative',
  'not-applicable',
  'duplicate',
  'spam'
]

export const CLOSED_STATES = new Set([
  'resolved',
  'informative',
  'not-applicable',
  'duplicate',
  'spam'
])

const DAY_MS = 86400000

export function monthKey(value) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

export function monthLabel(key) {
  return key
}

export function shiftMonth(key, delta) {
  const [year, month] = key.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1 + delta, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

export function formatDurationDays(value) {
  if (value == null || !Number.isFinite(value)) return '—'
  const seconds = value * 86400
  if (seconds < 60) {
    const shown = seconds < 10 ? Number(seconds.toFixed(1)) : Math.round(seconds)
    return `${shown} sec`
  }
  const minutes = seconds / 60
  if (minutes < 60) {
    const shown = minutes < 10 ? Number(minutes.toFixed(1)) : Math.round(minutes)
    return `${shown} min`
  }
  const hours = minutes / 60
  if (hours < 24) {
    const shown = hours < 10 ? Number(hours.toFixed(1)) : Math.round(hours)
    return `${shown} h`
  }
  const days = hours / 24
  if (days < 10) return `${Number(days.toFixed(1))} d`
  return `${Math.round(days)} d`
}

export function completeMonthBounds(since, until) {
  const start = new Date(since)
  const end = new Date(until)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return { startTime: NaN, endExclusiveTime: NaN, startMonth: null, endMonth: null, months: [] }
  }

  // A month counts as complete only when the dataset covers the whole month.
  // If the dataset starts mid-month, start with the following month.
  let startTime = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1)
  if (start.getTime() > startTime) {
    startTime = Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)
  }

  // The month containing `until` is partial unless `until` is the first
  // instant of the following month, so stop before that month.
  const endExclusiveTime = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), 1)
  const months = endExclusiveTime > startTime
    ? listMonths(new Date(startTime).toISOString(), new Date(endExclusiveTime - 1).toISOString())
    : []
  return {
    startTime,
    endExclusiveTime,
    startMonth: months[0] ?? null,
    endMonth: months.at(-1) ?? null,
    months
  }
}

export function listMonths(since, until) {
  const start = new Date(since)
  const end = new Date(until)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return []
  let y = start.getUTCFullYear()
  let m = start.getUTCMonth()
  const endY = end.getUTCFullYear()
  const endM = end.getUTCMonth()
  const months = []
  while (y < endY || (y === endY && m <= endM)) {
    months.push(`${y}-${String(m + 1).padStart(2, '0')}`)
    m++
    if (m > 11) {
      m = 0
      y++
    }
  }
  return months
}

function daysBetween(from, to) {
  if (!from || !to) return null
  const start = Date.parse(from)
  const end = Date.parse(to)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  return (end - start) / DAY_MS
}

export function percentile(sortedValues, p) {
  if (sortedValues.length === 0) return null
  if (sortedValues.length === 1) return sortedValues[0]
  const rank = (p / 100) * (sortedValues.length - 1)
  const lo = Math.floor(rank)
  const hi = Math.ceil(rank)
  if (lo === hi) return sortedValues[lo]
  const weight = rank - lo
  return sortedValues[lo] * (1 - weight) + sortedValues[hi] * weight
}

function summarize(values) {
  const sorted = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b)
  if (sorted.length === 0) return { count: 0, median: null, p90: null, mean: null }
  const mean = sorted.reduce((sum, v) => sum + v, 0) / sorted.length
  return {
    count: sorted.length,
    median: percentile(sorted, 50),
    p90: percentile(sorted, 90),
    mean
  }
}

function addToGroup(groups, key, value) {
  if (!key || !Number.isFinite(value)) return
  let list = groups.get(key)
  if (!list) {
    list = []
    groups.set(key, list)
  }
  list.push(value)
}

function groupByMonthOf(records, dateField, valueFn) {
  const groups = new Map()
  for (const record of records) {
    const key = monthKey(record[dateField])
    const value = valueFn(record)
    if (key && Number.isFinite(value)) addToGroup(groups, key, value)
  }
  return groups
}

export function computeStats(data) {
  const allReports = data.reports ?? []
  const meta = data.meta ?? {}
  const datasetSince = meta.since ?? allReports.map((r) => r.created_at).filter(Boolean).sort()[0] ?? new Date().toISOString()
  const datasetUntil = meta.until ?? new Date().toISOString()
  const bounds = completeMonthBounds(datasetSince, datasetUntil)
  const startTime = bounds.startTime
  const endExclusiveTime = bounds.endExclusiveTime
  const months = bounds.months
  const reports = allReports.filter((report) => {
    if (!report.created_at) return false
    const created = Date.parse(report.created_at)
    return Number.isFinite(created) && created >= startTime && created < endExclusiveTime
  })
  const inRange = (value) => {
    if (!value) return false
    const time = Date.parse(value)
    return Number.isFinite(time) && time >= startTime && time < endExclusiveTime
  }
  const effectiveMeta = {
    ...meta,
    since: Number.isFinite(startTime) ? new Date(startTime).toISOString() : datasetSince,
    until: Number.isFinite(endExclusiveTime)
      ? new Date(Math.max(startTime, endExclusiveTime - 1)).toISOString()
      : datasetUntil
  }

  const receivedByMonth = new Map(months.map((m) => [m, 0]))
  const outcomeByMonth = new Map(
    months.map((m) => [m, Object.fromEntries(STATE_ORDER.map((state) => [state, 0]))])
  )
  const closedByMonth = new Map(
    months.map((m) => [m, Object.fromEntries([...CLOSED_STATES].map((state) => [state, 0]))])
  )
  const publishedByMonth = new Map(months.map((m) => [m, 0]))
  const duplicateByMonth = new Map(months.map((m) => [m, 0]))
  const closedByCreatedMonth = new Map(months.map((m) => [m, 0]))
  const disclosedByCreatedMonth = new Map(months.map((m) => [m, 0]))
  const severityByMonth = new Map(
    months.map((m) => [m, Object.fromEntries(['critical', 'high', 'medium', 'low', 'none', 'unknown'].map((s) => [s, 0]))])
  )

  const stateTotals = Object.fromEntries(STATE_ORDER.map((state) => [state, 0]))
  const severityTotals = Object.fromEntries(['critical', 'high', 'medium', 'low', 'none', 'unknown'].map((s) => [s, 0]))
  const bountyByMonth = new Map(months.map((m) => [m, 0]))
  let totalBounty = 0
  let totalBountyCount = 0

  for (const report of reports) {
    const createdMonth = monthKey(report.created_at)
    const state = report.state ?? 'unknown'
    const severity = report.severity?.rating ?? 'unknown'

    if (createdMonth) {
      receivedByMonth.set(createdMonth, (receivedByMonth.get(createdMonth) ?? 0) + 1)
      if (outcomeByMonth.has(createdMonth)) {
        outcomeByMonth.get(createdMonth)[state] = (outcomeByMonth.get(createdMonth)[state] ?? 0) + 1
        if (inRange(report.disclosed_at)) {
          disclosedByCreatedMonth.set(createdMonth, (disclosedByCreatedMonth.get(createdMonth) ?? 0) + 1)
        }
        if (state === 'duplicate') {
          duplicateByMonth.set(createdMonth, (duplicateByMonth.get(createdMonth) ?? 0) + 1)
        }
        if (CLOSED_STATES.has(state)) {
          closedByCreatedMonth.set(createdMonth, (closedByCreatedMonth.get(createdMonth) ?? 0) + 1)
        }
        if (severityByMonth.has(createdMonth)) {
          const bucket = severityByMonth.get(createdMonth)
          bucket[severity in bucket ? severity : 'unknown']++
        }
      }
    }

    if (CLOSED_STATES.has(state)) {
      stateTotals[state] = (stateTotals[state] ?? 0) + 1
    } else {
      stateTotals[state] = (stateTotals[state] ?? 0) + 1
    }
    severityTotals[severity in severityTotals ? severity : 'unknown']++

    const closedMonth = monthKey(report.closed_at)
    if (closedMonth && closedByMonth.has(closedMonth) && CLOSED_STATES.has(state)) {
      const bucket = closedByMonth.get(closedMonth)
      bucket[state] = (bucket[state] ?? 0) + 1
    }

    const disclosedMonth = monthKey(report.disclosed_at)
    if (disclosedMonth && publishedByMonth.has(disclosedMonth)) {
      publishedByMonth.set(disclosedMonth, (publishedByMonth.get(disclosedMonth) ?? 0) + 1)
    }

    const bountyTotal = (report.bounties ?? []).reduce(
      (sum, bounty) => sum + (Number.isFinite(bounty.awarded_amount) ? bounty.awarded_amount : 0),
      0
    )
    if (bountyTotal > 0 || report.bounty_awarded_at) {
      totalBounty += bountyTotal
      totalBountyCount++
      const bountyMonth = monthKey(report.bounty_awarded_at ?? report.closed_at ?? report.created_at)
      if (bountyMonth && bountyByMonth.has(bountyMonth)) {
        bountyByMonth.set(bountyMonth, (bountyByMonth.get(bountyMonth) ?? 0) + bountyTotal)
      }
    }
  }

  const triageLatency = groupByMonthOf(reports, 'triaged_at', (report) => {
    if (!inRange(report.triaged_at)) return null
    const submitted = report.submitted_at ?? report.created_at
    return daysBetween(submitted, report.triaged_at)
  })

  const firstResponseLatency = groupByMonthOf(reports, 'first_program_activity_at', (report) => {
    if (!inRange(report.first_program_activity_at)) return null
    const submitted = report.submitted_at ?? report.created_at
    return daysBetween(submitted, report.first_program_activity_at)
  })

  const remediationLatency = groupByMonthOf(
    reports.filter((report) => report.state === 'resolved'),
    'closed_at',
    (report) => {
      if (!report.triaged_at || !inRange(report.closed_at)) return null
      return daysBetween(report.triaged_at, report.closed_at)
    }
  )

  const resolutionLatency = groupByMonthOf(
    reports.filter((report) => report.state === 'resolved'),
    'closed_at',
    (report) => {
      if (!inRange(report.closed_at)) return null
      return daysBetween(report.submitted_at ?? report.created_at, report.closed_at)
    }
  )

  const totalReports = reports.length
  const openReports = reports.filter((report) => !CLOSED_STATES.has(report.state)).length
  const closedReports = totalReports - openReports
  const duplicates = reports.filter((report) => report.state === 'duplicate').length
  const published = reports.filter((report) => inRange(report.disclosed_at)).length
  const resolved = reports.filter((report) => report.state === 'resolved').length

  const triageValues = reports
    .filter((report) => inRange(report.triaged_at))
    .map((report) => daysBetween(report.submitted_at ?? report.created_at, report.triaged_at))
    .filter(Number.isFinite)
  const allTriage = summarize(triageValues)
  const allRemediation = summarize(
    reports
      .filter((report) => report.state === 'resolved' && inRange(report.closed_at))
      .map((report) => (report.triaged_at ? daysBetween(report.triaged_at, report.closed_at) : null))
      .filter(Number.isFinite)
  )
  const allResolution = summarize(
    reports
      .filter((report) => report.state === 'resolved' && inRange(report.closed_at))
      .map((report) => daysBetween(report.submitted_at ?? report.created_at, report.closed_at))
      .filter(Number.isFinite)
  )
  const allFirstResponse = summarize(
    reports
      .filter((report) => inRange(report.first_program_activity_at))
      .map((report) => daysBetween(report.submitted_at ?? report.created_at, report.first_program_activity_at))
      .filter(Number.isFinite)
  )

  const monthly = months.map((month) => {
    const received = receivedByMonth.get(month) ?? 0
    const outcomes = outcomeByMonth.get(month) ?? {}
    const closed = closedByCreatedMonth.get(month) ?? 0
    const duplicatesCount = duplicateByMonth.get(month) ?? 0
    const disclosedCount = disclosedByCreatedMonth.get(month) ?? 0
    const triage = summarize(triageLatency.get(month) ?? [])
    const remediation = summarize(remediationLatency.get(month) ?? [])
    const resolution = summarize(resolutionLatency.get(month) ?? [])
    const firstResponse = summarize(firstResponseLatency.get(month) ?? [])

    return {
      month,
      received,
      outcomes,
      closed,
      published: publishedByMonth.get(month) ?? 0,
      disclosedInCohort: disclosedCount,
      publishedRate: received ? (disclosedCount / received) * 100 : null,
      duplicates: duplicatesCount,
      duplicateRate: received ? (duplicatesCount / received) * 100 : null,
      duplicateShareOfClosed: closed ? (duplicatesCount / closed) * 100 : null,
      triageCount: triage.count,
      triageMedian: triage.median,
      triageP90: triage.p90,
      triageMean: triage.mean,
      firstResponseCount: firstResponse.count,
      firstResponseMedian: firstResponse.median,
      firstResponseP90: firstResponse.p90,
      remediationCount: remediation.count,
      remediationMedian: remediation.median,
      remediationP90: remediation.p90,
      resolutionCount: resolution.count,
      resolutionMedian: resolution.median,
      resolutionP90: resolution.p90,
      bounty: bountyByMonth.get(month) ?? 0
    }
  })

  return {
    meta: effectiveMeta,
    months,
    totals: {
      totalReports,
      openReports,
      closedReports,
      resolved,
      published,
      duplicates,
      duplicateRate: totalReports ? (duplicates / totalReports) * 100 : null,
      publishedRate: totalReports ? (published / totalReports) * 100 : null,
      totalBounty,
      totalBountyCount,
      stateTotals,
      severityTotals,
      firstResponse: allFirstResponse,
      triage: allTriage,
      remediation: allRemediation,
      resolution: allResolution
    },
    monthly
  }
}
