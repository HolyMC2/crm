/** The name of a customers' channel, or '' when it has none but its key: the shop's own chat comes named by 64 letters and figures, and a key is never shown. */
export function channelName(account) {
  const label = String(account?.label || '').trim()
  return /^[0-9a-f]{32,}$/i.test(label) ? '' : label
}
