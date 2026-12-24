<!--
  «Pregúntale a Muelle» about the open conversation (S46 item 2): what a worker asks
  for a customer. The chat's star lists the jobs (components/chat/ChatMuelle); the pick
  opens the assistant with the conversation as its screen, so it reads the thread
  (doco conversacion_cliente) and prepares the work as cards: a reply for the
  customer (responder_al_cliente), a quote, a repair intake. The tap on a card does it;
  nothing is sent from here. Offers nothing where the assistant is off for this person.
-->
<template>
  <span hidden />
</template>

<script setup>
import { computed, onBeforeUnmount, watch } from 'vue'
import {
  assistantOn,
  loadAssistant,
} from '@/components/assistant/assistantDoor'
import {
  activeDeal,
  activeDealDoctype,
  hasTaller,
  queueRows,
} from '@/composables/inbox'

// Literal icon classes: a class built at runtime is never generated.
const asks = [
  {
    key: 'responder',
    icon: 'lucide-message-circle',
    label: __('Escribirle la respuesta'),
    text: __('Lee la conversación con este cliente y prepárame la respuesta.'),
  },
  {
    key: 'cotizar',
    icon: 'lucide-receipt',
    label: __('Cotizar lo que pide'),
    text: __('Lee lo que pide este cliente y prepárale la cotización.'),
  },
  {
    key: 'reparacion',
    taller: true,
    icon: 'lucide-wrench',
    label: __('Registrar su reparación'),
    text: __(
      'Con lo que dice este cliente, registra la reparación de su equipo.',
    ),
  },
  {
    key: 'estado',
    taller: true,
    icon: 'lucide-clipboard-check',
    label: __('Mandarle el estado de su equipo'),
    text: __(
      'Revisa cómo va la reparación de este cliente y prepárale el mensaje con el estado.',
    ),
  },
]

let dropContext = null
async function pick(ask) {
  const m = await loadAssistant()
  dropContext?.()
  const doctype = activeDealDoctype.value
  const name = activeDeal.value
  // The conversation's record is the assistant's screen while this sheet opens.
  // It says whose chat it is, never the record's id.
  const title =
    queueRows.value.find((r) => r.name === name)?.contact_name || name
  dropContext = m.useAssistantContext(() => ({ doctype, name, title }))
  await m.openAssistant({ text: ask.text, send: true })
}

// Another conversation: this one's record stops being the assistant's screen.
watch([activeDeal, activeDealDoctype], () => {
  dropContext?.()
  dropContext = null
})
onBeforeUnmount(() => dropContext?.())

defineExpose({
  /** What it offers here; the repairs' jobs only where the shop repairs. */
  asks: computed(() =>
    assistantOn.value ? asks.filter((a) => !a.taller || hasTaller.value) : [],
  ),
  ask: (key) => pick(asks.find((a) => a.key === key)),
})
</script>
