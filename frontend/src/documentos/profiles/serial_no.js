// Número de serie: the unit by its product, with its whole life under it
// (SeriePanel). Its list stays on the generic floor, in a unit's words.
import { statusLabel, statusTone } from '@/utils/display'
import { genericProfile } from './_generic'

export default {
  statusKind: 'serie',
  sections: ['datos', 'conexiones', 'actividad', 'archivos'],
  hideData: [
    'serial_no',
    'item_name',
    'status',
    'reference_doctype',
    'reference_name',
    'warranty_expiry_date',
  ],
  header(record) {
    const view = genericProfile.header(record)
    const doc = record.doc || {}
    return {
      ...view,
      title: doc.item_name || view.title,
      number: record.name,
      statusLabel: statusLabel(view.status, 'serie'),
      tone: statusTone(view.status, 'serie'),
      date: '',
    }
  },
  panels: [
    {
      key: 'vida',
      at: 'hero',
      load: () => import('@/components/documentos/serie/SeriePanel.vue'),
    },
  ],
}
