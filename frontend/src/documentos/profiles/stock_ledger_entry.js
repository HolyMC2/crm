import { fieldTitle, movementProfile } from './_movimiento'

export default movementProfile({
  title: (record) => fieldTitle(record, 'item_code'),
})
