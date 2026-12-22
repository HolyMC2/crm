import { fieldTitle, movementProfile } from './_movimiento'

export default movementProfile({
  title: (record) => fieldTitle(record, 'user') || 'Movimiento de efectivo',
})
