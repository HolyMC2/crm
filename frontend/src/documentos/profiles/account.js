import { movementProfile } from './_movimiento'

export default {
  ...movementProfile({ title: (record) => record.doc?.account_name }),
  hideData: ['account_name', 'freeze_account'],
}
