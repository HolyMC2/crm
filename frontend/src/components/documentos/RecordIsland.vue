<template>
  <!-- A record's bar, WhatsApp-style: the ways to reach its person share one
       island (llamar, WhatsApp, correo), then the bolt with what to do next
       and «⋯» with every tool. On the phone correo waits in «⋯». -->
  <div
    class="flex flex-none items-center gap-1 large-text:min-w-0 large-text:flex-initial large-text:flex-wrap large-text:justify-end"
    data-record-island
  >
    <div
      v-if="callTo || whatsapp || showMail || sala"
      class="flex items-center rounded-full bg-surface-gray-1 p-0.5"
      role="group"
      aria-label="Contactar"
    >
      <button
        v-if="callTo && shellBoot?.whatsapp_calls"
        type="button"
        :class="ICON"
        :aria-label="`Llamar a ${who}`"
        :title="`Llamar por WhatsApp · ${reach.phone}`"
        data-reach="call"
        @click="callOnWhatsApp"
      >
        <span class="lucide-phone size-5" aria-hidden="true" />
      </button>
      <a
        v-else-if="callTo"
        :href="callTo"
        :class="ICON"
        :aria-label="`Llamar a ${who}`"
        :title="`Llamar · ${reach.phone}`"
        data-reach="call"
      >
        <span class="lucide-phone size-5" aria-hidden="true" />
      </a>
      <a
        v-if="whatsapp?.href"
        :href="whatsapp.href"
        target="_blank"
        rel="noopener"
        :class="ICON"
        :aria-label="`WhatsApp a ${who}`"
        :title="`WhatsApp · ${reach.phone}`"
        data-reach="whatsapp"
      >
        <WhatsAppIcon class="size-5" aria-hidden="true" />
      </a>
      <button
        v-else-if="whatsapp"
        type="button"
        :class="ICON"
        :aria-label="`WhatsApp a ${who}`"
        :title="`WhatsApp · ${reach.phone}`"
        data-reach="whatsapp"
        @click="emit('message')"
      >
        <WhatsAppIcon class="size-5" aria-hidden="true" />
      </button>
      <button
        v-if="showMail"
        type="button"
        :class="mail.allowed ? ICON : ICON_OFF"
        :aria-label="mail.allowed ? `Correo a ${who}` : 'Correo'"
        :title="mail.allowed ? reach.email || 'Enviar por correo' : mail.reason"
        :aria-disabled="mail.allowed ? undefined : 'true'"
        data-reach="mail"
        @click="emit('mail')"
      >
        <span class="lucide-mail size-5" aria-hidden="true" />
      </button>
      <!-- The record's room (crm.salas), where the shop turned rooms on. -->
      <SalaDoor v-if="sala" />
    </div>
    <AccionesMenu
      v-if="groups.length"
      ref="menu"
      :shortcut="boltKey"
      :groups="groups"
      :phone="phone"
      :subtitle="subtitle"
      @pick="emit('pick', $event)"
    />
    <button
      type="button"
      class="press flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7"
      aria-label="Herramientas"
      title="Herramientas"
      aria-keyshortcuts="."
      data-testid="documentos-tools-open"
      @click="emit('tools')"
    >
      <span class="lucide-ellipsis-vertical size-6" aria-hidden="true" />
    </button>
  </div>
</template>
<script setup>
import { computed, defineAsyncComponent, ref } from 'vue'
import WhatsAppIcon from '@/components/Icons/WhatsAppIcon.vue'
import { salasFor } from '@/salas/live'
import { useSalaRecord } from '@/salas/record'
import { useRecordActions } from '@/composables/recordActions'
import { keyOwner } from '@/composables/shellKeyboard'
import { leaveTo } from '@/composables/leavePage'
import { shellBoot } from '@/composables/muelleShell'
import AccionesMenu from './AccionesMenu.vue'

const props = defineProps({
  // header.reach: { phone, email }
  reach: { type: Object, default: () => ({}) },
  // Whose they are, for the labels («Llamar a Ana López»).
  who: { type: String, default: '' },
  // record.actions.email ({ allowed, reason }), or null where mail does not apply
  mail: { type: Object, default: null },
  // true: WhatsApp opens the shop's composer (emits `message`); false: wa.me
  composer: { type: Boolean, default: false },
  // ⚡ groups (documentos/acciones.js recordActionsFor)
  groups: { type: Array, default: () => [] },
  phone: { type: Boolean, default: false },
  subtitle: { type: String, default: '' },
})
const emit = defineEmits(['message', 'mail', 'pick', 'tools'])

const ICON_SHAPE =
  'press flex size-10 flex-none items-center justify-center rounded-full'
const ICON = `${ICON_SHAPE} text-ink-gray-7`
// Mail the worker cannot send from here: the kit's disabled ink, never a fade.
const ICON_OFF = `${ICON_SHAPE} text-ink-gray-5`

const digits = computed(() =>
  String(props.reach?.phone || '').replace(/[^+\d]/g, ''),
)
const callTo = computed(() => (digits.value ? `tel:${digits.value}` : ''))
async function callOnWhatsApp() {
  const { dial } = await import('@/telephony/whatsappCall')
  dial(digits.value, props.who)
}
const whatsapp = computed(() => {
  if (!digits.value) return null
  if (props.composer) return { href: '' }
  return { href: `https://wa.me/${digits.value.replace(/^\+/, '')}` }
})
const showMail = computed(() => !!props.mail && !props.phone)
// The page's record (provided by useRecordKit or DocumentoRecord) has a room
// door when the shop turned rooms on for its kind.
const SalaDoor = defineAsyncComponent(
  () => import('@/components/salas/SalaDoor.vue'),
)
const salaRecord = useSalaRecord()
const sala = computed(
  () => !!salaRecord?.name() && salasFor(salaRecord?.doctype()),
)

// The bolt says «a» only where the page has not taken it for itself
// (Garantía assigns with «a», Gasto factura asks for approval).
const boltKey = computed(() => (keyOwner('a') === 'record.acciones' ? 'a' : ''))
// From the keyboard: «a» opens the bolt, «.» opens «⋯», and Ctrl+K lists the
// bolt's steps and follow-ups first under «Acciones» (what the worker may do).
const menu = ref(null)
useRecordActions(() => [
  ...(props.groups.length
    ? [
        {
          id: 'acciones',
          title: 'Acciones',
          icon: 'lucide-zap',
          keys: ['a'],
          run: () => menu.value?.open(),
        },
      ]
    : []),
  ...props.groups
    .flatMap((group) => group.items || [])
    .filter((item) => item.allowed !== false && !item.to)
    .map((item) => ({
      id: `bolt.${item.key}`,
      title: item.label,
      icon: item.icon,
      keywords: item.hint || '',
      run: () => (item.href ? leaveTo(item.href) : emit('pick', item)),
    })),
  {
    id: 'herramientas',
    title: 'Herramientas',
    icon: 'lucide-ellipsis-vertical',
    keys: ['.'],
    run: () => emit('tools'),
  },
])
</script>
