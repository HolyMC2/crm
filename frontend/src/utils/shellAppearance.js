import {
  FRAPPE_THEMES,
  MIN_CONTRAST,
  accentCss,
  accentProperties,
  appearanceFrom,
  contrast,
  shellAccent,
} from '@/vendor/muelle-shell/tokens'

const PAGES = ['surface-base', 'surface-gray-1']

function readsOnPages(appearance, theme) {
  const accent = shellAccent(appearance)[theme].accent
  return PAGES.every(
    (page) => contrast(accent, FRAPPE_THEMES[theme][page]) >= MIN_CONTRAST,
  )
}

// A hex, or the boot `palette` the server resolved. The server's light and
// dark colours are kept while they read on the shell's page and sidebar; one
// that does not is derived again from the shop's colour itself.
function appearanceOf(color) {
  try {
    const sent = appearanceFrom(
      typeof color === 'string' ? { accent: color } : color || undefined,
    )
    const own = appearanceFrom({ accent: sent.accent, tone: sent.tone })
    const out = { ...sent }
    for (const theme of ['light', 'dark'])
      if (!readsOnPages(sent, theme)) {
        out[`accent_${theme}`] = own[`accent_${theme}`]
        out[`accent_${theme}_ink`] = own[`accent_${theme}_ink`]
      }
    return out
  } catch {
    // Not a colour: the default palette.
    return appearanceFrom(undefined)
  }
}

// The shop's colour as the shell paints it, per theme: the accent, the ink
// that reads on a filled accent, its tint and the ink on the tint. Takes a
// hex or the boot `palette`. Each pair holds 4.5:1 for any colour: one too
// pale for the light page is darkened, one too dark for the dark page is
// lifted, and the ink is white or dark, whichever reads.
export function brandPalette(color) {
  const appearance = appearanceOf(color)
  return {
    light: accentProperties(appearance, 'light'),
    dark: accentProperties(appearance, 'dark'),
  }
}

// Site palette (Doco Business Settings, default «Gris») → --muelle-accent*.
// tokens.css carries the default; this overrides it for the site's colour.
export function applyShellAppearance(palette) {
  if (typeof document === 'undefined') return
  let style = document.getElementById('muelle-accent')
  if (!style) {
    style = document.createElement('style')
    style.id = 'muelle-accent'
    document.head.appendChild(style)
  }
  style.textContent = accentCss(appearanceOf(palette))
}
