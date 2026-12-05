// A call's status in the worker's words: the stored CRM Call Log status
// (statusLabelMap, statusColorMap) and the softphone's live line
// (liveCallStatus). No imports, so the softphone loads it without the call
// log's meta.

// Getters: each label translates when it renders, with the dictionary in use
// then (a table filled when the module loads keeps the words of that moment).
// A call's words carry the 'Call' context: «Ringing» is «Sonando» on a call,
// and a call (una llamada) is «Contestada», not «Completado».
export const statusLabelMap = {
  get Completed() {
    return __('Completed', null, 'Call')
  },
  get Initiated() {
    return __('Initiated', null, 'Call')
  },
  get Busy() {
    return __('Declined')
  },
  get Failed() {
    return __('Failed', null, 'Call')
  },
  get Queued() {
    return __('Queued', null, 'Call')
  },
  get Canceled() {
    return __('Canceled', null, 'Call')
  },
  get Ringing() {
    return __('Ringing', null, 'Call')
  },
  get 'No Answer'() {
    return __('Missed Call')
  },
  get 'In Progress'() {
    return __('In Progress', null, 'Call')
  },
}

// The softphone's live line (Telephony/ExotelCallUI): the state it keeps and
// its words when it renders.
const liveCallStatusLabels = {
  get 'Calling...'() {
    return __('Calling...')
  },
  get 'Ringing...'() {
    return __('Ringing...')
  },
  get 'In progress'() {
    return __('In progress', null, 'Call')
  },
  get 'No answer'() {
    return __('No answer')
  },
  get 'Call ended'() {
    return __('Call ended')
  },
  get 'Incoming call'() {
    return __('Incoming call')
  },
}

/** The words for a live call's state; '' for none or one it does not know. */
export function liveCallStatus(status) {
  return Object.hasOwn(liveCallStatusLabels, status || '')
    ? liveCallStatusLabels[status]
    : ''
}

export const statusColorMap = {
  Completed: 'green',
  Busy: 'orange',
  Failed: 'red',
  Initiated: 'gray',
  Queued: 'gray',
  Canceled: 'gray',
  Ringing: 'gray',
  'No Answer': 'red',
  'In Progress': 'blue',
}
