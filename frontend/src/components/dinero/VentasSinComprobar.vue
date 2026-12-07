<!-- Sales charged by transfer that nothing proves after the owner's hours:
     ask the customer for the proof (a draft the inbox approves) or say the
     money is in the bank. -->
<template>
  <div class="flex flex-col gap-3" data-ventas-sin-comprobar>
    <EmptyState
      v-if="filas && !filas.length"
      state="empty"
      title="Todas las ventas por transferencia tienen prueba"
    />
    <ListGroup v-else-if="filas" tag="ul">
      <li
        v-for="f in filas"
        :key="f.name"
        class="flex flex-col gap-2 px-4 py-3"
        :data-venta-sin-comprobar="f.name"
      >
        <div class="flex items-baseline gap-3">
          <span class="min-w-0 flex-1">
            <span class="block truncate text-base text-ink-gray-9">{{
              f.cliente_nombre || f.name
            }}</span>
            <span
              class="block truncate text-sm text-[var(--muelle-on-surface-variant)]"
              >{{ f.name }}, hace {{ f.horas }} h</span
            >
          </span>
          <span class="num flex-none text-base font-medium text-ink-gray-9">{{
            formatMoney(f.monto, f.moneda || undefined)
          }}</span>
        </div>
        <p
          v-if="hecho[f.name]"
          class="text-sm text-ink-gray-8"
          data-venta-hecho
        >
          {{ hecho[f.name] }}
        </p>
        <div v-else class="flex flex-wrap gap-2">
          <Button
            v-if="f.puede_pedir"
            label="Pedir comprobante"
            :loading="busy === `p:${f.name}`"
            data-venta-pedir
            @click="pedir(f)"
          />
          <Button
            label="Ya lo vi en el banco"
            :loading="busy === `c:${f.name}`"
            data-venta-vista
            @click="vista(f)"
          />
        </div>
      </li>
    </ListGroup>
    <p v-if="problema" role="alert" class="text-sm text-ink-red-7">
      {{ problema }}
    </p>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import { EmptyState, ListGroup } from '@/components/ui'
import { formatMoney } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { depositosApi } from './depositos'

const props = defineProps({
  company: { type: String, default: '' },
})
const emit = defineEmits(['cambio'])

const filas = ref(null)
const busy = ref('')
const problema = ref('')
const hecho = reactive({})

async function load() {
  try {
    const out = await depositosApi('sin_comprobar', {
      company: props.company || undefined,
    })
    filas.value = out.filas || []
  } catch (e) {
    problema.value = errorText(e, 'No se pudieron leer las ventas.')
    filas.value = []
  }
}

async function act(key, method, f, done) {
  busy.value = `${key}:${f.name}`
  problema.value = ''
  try {
    await depositosApi(method, { doctype: f.doctype, name: f.name })
    hecho[f.name] = done
    emit('cambio')
  } catch (e) {
    problema.value = errorText(e, 'No se pudo. Intenta otra vez.')
  } finally {
    busy.value = ''
  }
}

function pedir(f) {
  return act(
    'p',
    'pedir_comprobante',
    f,
    'Mensaje listo: apruébalo en la bandeja.',
  )
}

function vista(f) {
  return act('c', 'venta_vista', f, 'Anotado: llegó al banco.')
}

watch(() => props.company, load)
onMounted(load)
defineExpose({ reload: load })
</script>
