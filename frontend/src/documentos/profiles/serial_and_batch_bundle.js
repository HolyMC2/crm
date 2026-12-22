import { movementProfile } from './_movimiento'

const profile = movementProfile({
  title: (record) => record.doc?.item_name || record.doc?.item_code,
})
export default {
  ...profile,
  hideData: [
    ...profile.hideData,
    'item_name',
    'type_of_transaction',
    'total_qty',
  ],
}
