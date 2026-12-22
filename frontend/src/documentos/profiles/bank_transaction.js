import { fieldTitle, movementProfile } from './_movimiento'

export default movementProfile({
  statusKind: 'banco',
  title: (record) => fieldTitle(record, 'bank_account'),
})
