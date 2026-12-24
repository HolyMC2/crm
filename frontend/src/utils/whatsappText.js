import { sanitizeHTML } from '@/utils'

// A WhatsApp message as WhatsApp shows it: *bold*, _italic_, ~struck~, `code`,
// ```code```, a line that starts with «> » quoted and one with «- » or «* » a
// point; links open. A mark counts only against a word's edge, so an hour, a
// price or a link with a «_» stays as it was written («11:00. Hoy abrimos» is
// not a list, and no number is ever taken out).

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+[^\s<>"'.,;:!?)\]}*_~]/gi
const HOLD = '\uE000' // a private character: no message carries it
const HELD = new RegExp(`${HOLD}(\\d+)${HOLD}`, 'g')
const EDGE = '[\\s.,;:!?¡¿()\\[\\]{}"\'«»<>/\\-*_~]'

function mark(sign, tag) {
  const s = `\\${sign}`
  const re = new RegExp(
    `(^|${EDGE})${s}(?!\\s)([^${s}\\n]*[^${s}\\s])${s}(?=$|${EDGE})`,
    'g',
  )
  return (text) => text.replace(re, `$1<${tag}>$2</${tag}>`)
}
const MARKS = [mark('*', 'b'), mark('_', 'i'), mark('~', 's')]

function link(url) {
  const href = /^www\./i.test(url) ? `https://${url}` : url
  return `<a href="${href}" target="_blank" rel="noopener noreferrer">${url}</a>`
}

/** `marks: false` for a channel without WhatsApp's marks: its links and lines only. */
export function whatsappHtml(message, { marks = true } = {}) {
  // a photo or a template row has no words of its own
  if (message == null) return ''
  let text = String(message).replaceAll(HOLD, '').replace(/\r\n?/g, '\n')
  const held = []
  const hold = (html) => `${HOLD}${held.push(html) - 1}${HOLD}`
  if (marks)
    text = text
      .replace(/```([\s\S]+?)```/g, (_, code) => hold(`<code>${code}</code>`))
      .replace(/`([^`\n]+)`/g, (_, code) => hold(`<code>${code}</code>`))
  // a message stored with its own links keeps them
  if (!/<a\s/i.test(text)) text = text.replace(URL_RE, (url) => hold(link(url)))
  if (marks) for (const apply of MARKS) text = apply(text)
  const lines = text.split('\n').map((line) => {
    if (!marks) return line
    const quoted = line.match(/^(?:>|&gt;) (.*)$/)
    if (quoted) return `<blockquote>${quoted[1]}</blockquote>`
    const point = line.match(/^\s*[-*] (\S.*)$/)
    return point ? `• ${point[1]}` : line
  })
  text = lines
    .join('<br>')
    .replace(/<\/blockquote><br>/g, '</blockquote>')
    .replace(HELD, (_, i) => held[i].replace(/\n/g, '<br>'))
  return sanitizeHTML(text, { ADD_ATTR: ['target'] })
}

/** The words alone, for «Copiar» and a one-line preview. */
export function whatsappPlain(message) {
  const box = document.createElement('div')
  box.innerHTML = sanitizeHTML(
    String(message ?? '').replace(/\r\n?|\n/g, '<br>'),
  ).replace(/<br\s*\/?>/gi, '\n')
  return box.textContent.trim()
}

const EMOJI =
  /^(?:\s*(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|\u200D\p{Extended_Pictographic})*)\s*){1,3}$/u

/** One to three emoji and nothing else. */
export const onlyEmoji = (message) => EMOJI.test(String(message ?? '').trim())
