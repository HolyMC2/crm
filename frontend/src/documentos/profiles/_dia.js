// A day of someone's work (Attendance, Employee Checkin, Shift Assignment,
// Leave Application): the record opens on that day of the person's week.
import { statusLabel, statusTone } from '@/utils/display'
import { genericProfile } from './_generic'

export default {
  statusKind: 'dia',
  people: true,
  hideData: [
    'employee',
    'employee_name',
    'latitude',
    'longitude',
    'department',
  ],
  header(record) {
    const view = genericProfile.header(record)
    return {
      ...view,
      statusLabel: view.status ? statusLabel(view.status, 'dia') : '',
      tone: statusTone(view.status, 'dia'),
    }
  },
  panels: [
    {
      key: 'dia',
      at: 'hero',
      load: () => import('@/components/documentos/persona/DiaPersonaPanel.vue'),
      when: (record) => !!record.doc?.employee,
    },
  ],
}
