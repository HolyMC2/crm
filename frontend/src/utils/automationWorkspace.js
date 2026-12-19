import { call } from 'frappe-ui'

/** Where the sales automation workspace opens for this worker, or why it can't (crm.api.automation_workspace). */
export async function workspaceContext(query = {}, returnTo = '/crm/ventas') {
  const result = await call('crm.api.automation_workspace.get_context', {
    reference_doctype: query.reference_doctype || undefined,
    reference_name: query.reference_name || undefined,
    return_to: query.return_to || returnTo,
  })
  // Only the workspace's own Desk page is a way out of the SPA.
  if (
    typeof result?.available !== 'boolean' ||
    (result.available &&
      !result.workspace_url?.startsWith('/desk/automatizaciones?'))
  )
    throw new Error(__('The automation response is incomplete. Try again.'))
  return result
}

// The router's last read, so the guard page draws from it instead of asking again.
let kept = null

/** The router's read for a route: { returnTo, context } or { returnTo, error }, kept for the page. */
export async function readWorkspace(route, returnTo) {
  const read = { fullPath: route.fullPath, returnTo }
  try {
    read.context = await workspaceContext(route.query, returnTo)
  } catch (error) {
    read.error = error
  }
  kept = read
  return read
}

/** The router's read for this route, handed over once; null when the page has to ask. */
export function takeWorkspaceRead(fullPath) {
  const read = kept?.fullPath === fullPath ? kept : null
  kept = null
  return read
}
