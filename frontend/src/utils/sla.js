import { dayjsLocal } from 'frappe-ui'
import { formatDate, formatTime, timeAgo } from '@/utils'

// A lead's or deal's response SLA in the worker's words: the badge the record
// page (SLASection) and the Leads and Deals lists show, its colour and its
// tooltip. The stored values (CRM Lead/Deal `sla_status`) stay English; every
// word here goes through __() with the 'SLA' context where it needs one.

const DUE = ['First Response Due', 'Rolling Response Due']

/** «Cumplido» / «Vencido» for a closed SLA, '' for any other status. */
export function slaOutcome(status) {
  if (status === 'Fulfilled') return __('Fulfilled', null, 'SLA')
  if (status === 'Failed') return __('Failed', null, 'SLA')
  return ''
}

/**
 * `{ label, tooltip, color }` for a record's SLA, or null when it has none.
 * `withTime` adds how long the answer took to a closed SLA (the record page);
 * the lists show the outcome alone.
 */
export function slaBadge(doc, { now = new Date(), withTime = false } = {}) {
  const status = doc?.sla_status
  if (!status) return null

  if (DUE.includes(status)) {
    // response_by is a naive datetime in the site's timezone: read it the way
    // timeAgo does, so the colour and the words agree with the relative time.
    const due = doc.response_by ? dayjsLocal(doc.response_by) : null
    if (!due?.isValid())
      return { label: __(status), tooltip: __(status), color: 'orange' }
    const gap = due.valueOf() - now.valueOf()
    const late = gap < 0
    const soon = Math.abs(gap) < 60_000
    const label = !soon
      ? timeAgo(doc.response_by)
      : late
        ? __('Less than a minute ago', null, 'SLA')
        : __('In less than a minute')
    return {
      label,
      tooltip: formatDate(doc.response_by),
      color: late ? 'red' : 'orange',
    }
  }

  const outcome = slaOutcome(status)
  if (!outcome)
    return { label: __(status), tooltip: __(status), color: 'orange' }
  const respondedOn = doc.last_responded_on || doc.first_responded_on
  const took = doc.last_response_time || doc.first_response_time
  const label =
    withTime && took
      ? status === 'Fulfilled'
        ? __('Fulfilled in {0}', [formatTime(took)], 'SLA')
        : __('Failed, answered in {0}', [formatTime(took)], 'SLA')
      : outcome
  return {
    label,
    tooltip: respondedOn ? formatDate(respondedOn) : outcome,
    color: status === 'Failed' ? 'red' : 'green',
  }
}

/**
 * The Leads and Deals list cell for `sla_status`: the badge's words and
 * colour, and `name`, the stored status a tap on the badge filters the list by.
 */
export function slaListCell(doc, options) {
  const badge = slaBadge(doc, options)
  return {
    name: doc?.sla_status || '',
    label: badge?.tooltip || '',
    value: badge?.label || '',
    color: badge?.color || 'orange',
  }
}

/** «Primera respuesta» until the record has a later answer, then «Siguiente respuesta». */
export function slaResponseLabel(doc) {
  const rolling =
    Boolean(doc?.first_responded_on) &&
    Boolean(doc?.last_responded_on) &&
    (doc.sla_status != 'Fulfilled' ||
      doc.first_responded_on != doc.last_responded_on)
  return rolling
    ? __('Rolling Response', null, 'SLA')
    : __('First Response', null, 'SLA')
}

/** A communication status (CRM Communication Status: Open, Replied, or the site's own) in words. */
export function communicationStatusLabel(name) {
  return name ? __(name, null, 'Communication status') : ''
}
