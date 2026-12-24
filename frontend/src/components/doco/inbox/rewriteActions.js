// «Mejorar el texto» choices, in the order the menu lists them. The values are the
// server's (doco_marketing services/rewrite.py ACTIONS). A function, so the labels
// are translated when the menu opens, not when the module loads.
export function rewriteActions() {
  return [
    {
      value: 'mejorar',
      label: __('Que se entienda mejor'),
      icon: 'lucide-wand-sparkles',
    },
    {
      value: 'corregir',
      label: __('Corregir ortografía'),
      icon: 'lucide-spell-check',
    },
    { value: 'acortar', label: __('Más corto'), icon: 'lucide-fold-vertical' },
    { value: 'amable', label: __('Más amable'), icon: 'lucide-smile' },
    { value: 'formal', label: __('Más formal'), icon: 'lucide-briefcase' },
  ]
}
