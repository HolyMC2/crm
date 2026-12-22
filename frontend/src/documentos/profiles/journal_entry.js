// Póliza: the concept and the total lead, and the lines read as the path of the
// money (PolizaPanel). Its list stays on the generic floor.
import { genericProfile } from './_generic'

// voucher_type in the owner's words; the rest read «Póliza».
const KINDS = {
  'Bank Entry': 'Póliza de banco',
  'Cash Entry': 'Póliza de efectivo',
  'Credit Card Entry': 'Póliza de tarjeta',
  'Opening Entry': 'Póliza de apertura',
  'Depreciation Entry': 'Póliza de depreciación',
  'Write Off Entry': 'Póliza de cancelación de saldo',
  'Exchange Gain Or Loss': 'Póliza de tipo de cambio',
}

export default {
  kind: 'Póliza',
  sections: ['datos', 'conexiones', 'actividad', 'archivos'],
  // The panel and the bar already say these.
  hideData: [
    'total_debit',
    'total_credit',
    'total_amount',
    'pay_to_recd_from',
    'user_remark',
    'write_off_based_on',
    'is_opening',
    'voucher_type',
  ],
  header(record) {
    return {
      ...genericProfile.header(record),
      kind: KINDS[record.doc?.voucher_type] || 'Póliza',
    }
  },
  panels: [
    {
      key: 'poliza',
      at: 'hero',
      load: () => import('@/components/documentos/poliza/PolizaPanel.vue'),
      when: (record) => !!record.doc?.accounts?.length,
    },
  ],
}
