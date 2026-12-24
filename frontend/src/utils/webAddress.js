/** The http(s) address a person typed, ready to open («tienda.mx» is https), or '' when it opens no web page. The server checks it again. */
export function webAddress(text) {
  const typed = String(text || '').trim()
  if (!typed || /\s/.test(typed)) return ''
  const whole = /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`
  try {
    const url = new URL(whole)
    const web = url.protocol === 'https:' || url.protocol === 'http:'
    return web && url.hostname.includes('.') && !url.username ? whole : ''
  } catch {
    return ''
  }
}
