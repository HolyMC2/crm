// «Mándame una prueba» (doco entrega.prueba, doco_marketing api.push): how late
// a phone showed a notice, in words, and what to do on it when it was late.

// A phone that is on shows a notice in a second or two; past this it was held.
export const LATE_MS = 10000

export function lapse(ms) {
  const seconds = Math.max(1, Math.round((Number(ms) || 0) / 1000))
  if (seconds < 60) return __('{0} s', [seconds], 'Avisos del equipo')
  const rest = seconds % 60
  const minutes = Math.floor(seconds / 60)
  return rest
    ? __('{0} min {1} s', [minutes, rest], 'Avisos del equipo')
    : __('{0} min', [minutes], 'Avisos del equipo')
}

export function testLine(test, computer = false) {
  const took = lapse(test?.ms)
  return (
    {
      sending: __('Sending the test…', null, 'Avisos del equipo'),
      lock: __(
        'Lock your phone now. The test arrives in about a minute.',
        null,
        'Avisos del equipo',
      ),
      shown: test?.locked
        ? __('Locked, it arrived in {0}', [took], 'Avisos del equipo')
        : __('It arrived in {0}', [took], 'Avisos del equipo'),
      late: __('It arrived {0} late', [took], 'Avisos del equipo'),
      missing: computer
        ? __('This computer has not shown it', null, 'Avisos del equipo')
        : __('This phone has not shown it', null, 'Avisos del equipo'),
    }[test?.step] || ''
  )
}

// The maker, from the model Chrome gives (its user agent says only «K»).
export function makerOf(model) {
  const name = String(model || '').trim()
  if (/^SM-/i.test(name)) return 'samsung'
  if (/^(vivo\b|V\d{4})/i.test(name)) return 'vivo'
  if (/^Pixel\b/i.test(name)) return 'pixel'
  return ''
}

export function browserName(nav = globalThis.navigator) {
  const brands = (nav?.userAgentData?.brands || []).map((b) => b.brand).join()
  const ua = `${brands} ${nav?.userAgent || ''}`
  return (
    [
      [/Samsung/, 'Samsung Internet'],
      [/Edg/, 'Edge'],
      [/OPR|Opera/, 'Opera'],
      [/Brave/, 'Brave'],
      [/Firefox|FxiOS/, 'Firefox'],
      [/Chrome|CriOS/, 'Chrome'],
      [/Safari/, 'Safari'],
    ].find(([pattern]) => pattern.test(ua))?.[1] || 'Chrome'
  )
}

export async function phoneModel(nav = globalThis.navigator) {
  try {
    const more = await nav.userAgentData.getHighEntropyValues(['model'])
    return more?.model || ''
  } catch {
    return ''
  }
}

// What the steps below are worth, said before them: a phone may hold a notice
// until its screen goes on whatever its settings say. A vivo does it with its
// battery limit off and the browser exempt, so for it the line is stronger.
export function stepsWorth({ maker = '', kind = 'android' }) {
  if (kind !== 'android') return ''
  return maker === 'vivo'
    ? __(
        'A vivo can hold notices until the screen goes on, and no setting makes sure it does not. You can try this:',
        null,
        'Avisos del equipo',
      )
    : __(
        'You can try this. It is not always enough: some phones hold notices until the screen goes on.',
        null,
        'Avisos del equipo',
      )
}

// What to do on a phone that holds its notices. A menu is named only where its
// maker documents it, in the maker's own words:
// - vivo, «Introducción y Guía de inicio rápido» (2024), Batería: «En
//   Administración de consumo de energía en segundo plano, […] permita o no que
//   ciertas aplicaciones sigan ejecutándose en segundo plano».
// - Samsung, samsung.com/latin/support/galaxy-battery/optimization: Ajustes,
//   Cuidado del dispositivo, Batería, Límites de uso en segundo plano,
//   Aplicaciones sin autosuspensión, «Toca '+' para agregar aplicaciones».
// - Google, support.google.com/googlepixeltablet/answer/13555454 (es-419):
//   Batería, Uso de batería, the app, Permitir uso en segundo plano, Sin
//   restricciones.
export function phoneSteps({
  maker = '',
  browser = 'Chrome',
  kind = 'android',
}) {
  if (kind === 'apple')
    return [
      __(
        'Check that your iPhone allows Muelle’s notifications.',
        null,
        'Avisos del equipo',
      ),
    ]
  if (kind === 'computer')
    return [
      __(
        'Check that this computer allows {0}’s notifications.',
        [browser],
        'Avisos del equipo',
      ),
    ]
  if (maker === 'vivo')
    return [
      __(
        'Open Settings, Battery, Background power consumption management.',
        null,
        'Avisos del equipo',
      ),
      __(
        'Let {0} keep running in the background.',
        [browser],
        'Avisos del equipo',
      ),
    ]
  if (maker === 'samsung')
    return [
      __(
        'Open Settings, Device care, Battery, Background usage limits.',
        null,
        'Avisos del equipo',
      ),
      __(
        'In Never auto sleeping apps, tap + and add {0}.',
        [browser],
        'Avisos del equipo',
      ),
    ]
  if (maker === 'pixel')
    return [
      __('Open Settings, Battery, Battery usage.', null, 'Avisos del equipo'),
      __(
        'Tap {0}, then Allow background usage, and pick Unrestricted.',
        [browser],
        'Avisos del equipo',
      ),
    ]
  return [
    __(
      'Find {0}’s battery use in your phone’s settings and remove its limit.',
      [browser],
      'Avisos del equipo',
    ),
  ]
}
