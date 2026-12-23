// A first read that failed, as an EmptyState: who may not enter reads whom to
// ask and gets no «Reintentar», which could not help them.
import { errorText, httpStatus } from '@/utils/errorText'

/** The server said this person may not: a role, a company, a module. */
export function refused(error) {
  return error?.exc_type === 'PermissionError' || httpStatus(error) === 403
}

/** `{ state, title, message, action }`; `ask` is the page's own words for whom to ask, used where the server's would name roles. */
export function readFailure(error, { ask = '' } = {}) {
  if (refused(error))
    return {
      state: 'denied',
      title: __('Your role does not open this page'),
      message:
        ask ||
        errorText(error, __('Ask the owner or whoever manages the shop.')),
      action: '',
    }
  return {
    state: 'error',
    title: __('This could not be loaded'),
    message: errorText(error, __('Check your connection and try again.')),
    action: __('Retry'),
  }
}
