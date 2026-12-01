// «Mejorar el texto» choices, in the order the menu lists them. The values are the
// server's (doco_marketing services/rewrite.py ACTIONS). A function, so the labels
// are translated when the menu opens, not when the module loads.
export function rewriteActions() {
  return [
    { value: 'mejorar', label: __('Que se entienda mejor') },
    { value: 'corregir', label: __('Corregir ortografía') },
    { value: 'acortar', label: __('Más corto') },
    { value: 'amable', label: __('Más amable') },
    { value: 'formal', label: __('Más formal') },
  ]
}
