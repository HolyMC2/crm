// The calling media this SPA can use, one per telephony provider of the server
// (crm_telephony_providers). `key` is the provider's key, `medium` its name in
// CRM Call Log and in a person's default. `ui` loads its softphone, which
// exposes setup() and makeOutgoingCall(number). `numberField` is where a
// person's CRM Telephony Agent keeps their number on it, `settingsStep` its page
// in Ajustes › Teléfono.
export const callingMedia = [
  {
    key: 'twilio',
    medium: 'Twilio',
    numberField: 'twilio_number',
    settingsStep: 'twilio-settings',
    ui: () => import('@/components/Telephony/TwilioCallUI.vue'),
  },
  {
    key: 'exotel',
    medium: 'Exotel',
    numberField: 'exotel_number',
    settingsStep: 'exotel-settings',
    ui: () => import('@/components/Telephony/ExotelCallUI.vue'),
  },
  {
    // Switched on per number in Bandeja › Llamadas, not in Ajustes › Teléfono.
    key: 'whatsapp',
    medium: 'WhatsApp',
    numberField: 'whatsapp_number',
    ui: () => import('@/telephony/whatsappDialer'),
  },
]
