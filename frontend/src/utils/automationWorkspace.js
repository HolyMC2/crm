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
