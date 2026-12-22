import { movementProfile } from './_movimiento'

export default movementProfile({
  title: (record) => String(record.doc?.account || '').replace(/ - [^-]+$/, ''),
})
