// Ventas' «Llamar» for a shop whose calls go out by WhatsApp (telephony/media.js).
// It draws nothing: the call shows in the shell's CallCard.
import { dial } from './whatsappCall'

export default {
  name: 'WhatsAppDialer',
  setup(_props, { expose }) {
    expose({ setup: () => {}, makeOutgoingCall: dial })
    return () => null
  },
}
