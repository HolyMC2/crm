// Vendored from muelle/workspace/packages/ui@0.5.0 (1d02d11577e1). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory.
// The words of DecideCard. They go through the app's translation like every
// kit string; where the app has none for one of them and the page is in
// Spanish, the kit's own es-MX word shows. Kept here and not in host.js:
// host.js is in every page's first load, the card is not.
import { t as translate } from './host'

const ES = {
  'Already decided': 'Ya se decidió',
  'Always do it this way': 'Hazlo siempre así',
  'Applying…': 'Aplicando…',
  'Apply like this': 'Aplicar así',
  'Change it': 'Cambiar',
  'Comes back {0}': 'Vuelve {0}',
  'Decided by {0}': 'Lo decidió {0}',
  Discard: 'Descartar',
  'Do not tell me about this': 'No me avises de esto',
  Done: 'Listo',
  Edit: 'Editar',
  Edited: 'Editada',
  'Goes ahead in {0} s': 'Se hace en {0} s',
  'It changed': 'Cambió',
  Later: 'Después',
  Less: 'Menos',
  More: 'Más',
  'Muelle noticed': 'Muelle vio',
  'Muelle proposes': 'Muelle propone',
  No: 'No',
  'Open it': 'Abrir',
  'Pass to': 'Pasar a',
  'Passed to {0}': 'Se la pasaste a {0}',
  Recommended: 'Recomendada',
  'Signature 1 of 2': 'Firma 1 de 2',
  Tomorrow: 'Mañana',
  Undo: 'Deshacer',
  'Waiting for {0} to sign': 'Falta la firma de {0}',
  'What to do': 'Qué hacer',
  'You said no': 'Dijiste que no',
  '{0} more': '{0} más',
}

const fill = (message, args) =>
  message.replace(/{(\d+)}/g, (match, i) => (args?.[i] !== undefined ? args[i] : match))

export function t(message, args) {
  const said = translate(message, args)
  if (said !== fill(message, args) || !ES[message]) return said
  const spanish = (
    (typeof document !== 'undefined' && document.documentElement.lang) ||
    (typeof navigator !== 'undefined' && navigator.language) ||
    ''
  ).startsWith('es')
  return spanish ? fill(ES[message], args) : said
}
