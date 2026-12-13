<template>
  <!-- «Vincular un teléfono»: a one-time QR (30 minutes) that the phone's
       camera opens; the page there installs the app and pairs it. The link
       can also go to the phone by WhatsApp. The sheet waits for the phone and
       says when it is paired. -->
  <BottomSheet
    :open="open"
    title="Vincular un teléfono"
    :subtitle="company"
    layer="bancos-avisos-telefono"
    @update:open="(v) => emit('update:open', v)"
  >
    <div class="space-y-4" data-bancos-avisos-qr>
      <div
        v-if="!vinculo && !problem"
        role="status"
        aria-label="Preparando el código…"
        class="mx-auto size-56 animate-pulse rounded-7 bg-surface-gray-2"
      />
      <template v-else-if="vinculo">
        <div
          v-if="paired"
          class="rounded-7 bg-[var(--muelle-status-green-bg)] p-4 text-base text-[var(--muelle-status-green-ink)]"
          role="status"
          data-bancos-avisos-vinculado
        >
          Listo: {{ paired.nombre }} quedó vinculado. Ahora, en el teléfono,
          dale permiso de leer avisos y marca las apps de tu banco.
        </div>
        <template v-else>
          <img
            :src="qrSrc"
            alt="Código QR para vincular el teléfono"
            class="mx-auto size-56 rounded-6 bg-white p-2"
          />
          <p class="text-center text-base text-ink-gray-8">
            Escanéalo con la cámara del teléfono Android que recibe los avisos
            de tu banco.
          </p>
          <p class="text-center text-sm text-ink-gray-6">
            Sirve una vez, hasta las {{ venceText }}. En iPhone usa los correos
            del banco.
          </p>
          <div class="grid grid-cols-2 gap-2">
            <Button class="min-h-11" label="Copiar enlace" @click="copy" />
            <Button
              class="min-h-11"
              label="Enviar por WhatsApp"
              @click="openWhatsapp"
            />
          </div>
        </template>
      </template>
      <p
        v-if="problem"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
      >
        {{ problem }}
      </p>
    </div>
    <template #actions>
      <Button
        class="min-h-11 w-full"
        :variant="paired ? 'solid' : 'subtle'"
        :label="paired ? 'Listo' : 'Cerrar'"
        @click="emit('update:open', false)"
      />
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Button, toast } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import { formatTime, parseServerDate } from '@/utils/display'
import { pollWhileVisible } from '@/utils/visiblePolling'
import { errorText } from './bancos'
import { avisosApi, whatsappLink } from './avisos'

const props = defineProps({
  open: { type: Boolean, default: false },
  company: { type: String, required: true },
})
const emit = defineEmits(['update:open', 'paired'])
const vinculo = ref(null)
const problem = ref('')
const paired = ref(null)
let stopPolling = null

const qrSrc = computed(() =>
  vinculo.value
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(vinculo.value.qr_svg)}`
    : '',
)
const venceText = computed(() => {
  const date = parseServerDate(vinculo.value?.vence)
  return date ? formatTime(date) : ''
})
const whatsapp = computed(() =>
  vinculo.value ? whatsappLink(vinculo.value.url) : '',
)

async function start() {
  stop()
  vinculo.value = null
  paired.value = null
  problem.value = ''
  try {
    vinculo.value = await avisosApi('nuevo_telefono', {
      company: props.company,
    })
    stopPolling = pollWhileVisible(check, 4000)
  } catch (error) {
    problem.value = errorText(error)
  }
}
async function check() {
  if (!vinculo.value) return
  try {
    const r = await avisosApi('resumen', { company: props.company })
    const phone = (r.telefonos || []).find(
      (t) => t.name === vinculo.value.dispositivo && t.estado === 'Activo',
    )
    if (phone) {
      paired.value = phone
      stop()
      emit('paired', phone)
    }
  } catch {
    // The next tick tries again.
  }
}
function stop() {
  stopPolling?.()
  stopPolling = null
}
async function copy() {
  try {
    await navigator.clipboard.writeText(vinculo.value.url)
    toast.success('Enlace copiado')
  } catch {
    problem.value =
      'No se pudo copiar. Mantén presionado el código para compartirlo.'
  }
}
function openWhatsapp() {
  window.open(whatsapp.value, '_blank', 'noopener')
}
watch(
  () => props.open,
  (open) => (open ? start() : stop()),
  { immediate: true },
)
onBeforeUnmount(stop)
</script>
