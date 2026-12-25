<template>
  <!-- What is needed, whom to ask, by when. Every message is shown before it
       leaves, so asking is one button. -->
  <BottomSheet
    :open="open"
    :title="__('Ask suppliers')"
    :dismissible="!dirty"
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-3">
      <Segmented
        v-model="kind"
        :label="__('What to ask for')"
        :options="[
          { value: 'Cotizar', label: __('Prices', null, 'Proveedores') },
          { value: 'Lista', label: __('Their new list') },
        ]"
      />
      <template v-if="kind === 'Cotizar'">
        <div
          v-for="(line, i) in lines"
          :key="line.key"
          class="flex items-start gap-2"
        >
          <Field
            v-model="line.descripcion"
            class="min-w-0 flex-1"
            :label="__('Product', null, 'Proveedores')"
            :data-autofocus="i === 0 || undefined"
          />
          <Field
            v-model="line.cantidad"
            class="w-24 flex-none"
            type="number"
            :label="__('Pieces', null, 'Proveedores')"
          />
          <button
            v-if="lines.length > 1"
            type="button"
            class="press mt-1 flex size-12 flex-none items-center justify-center rounded-full text-ink-gray-7"
            :aria-label="__('Remove this product')"
            @click="lines.splice(i, 1)"
          >
            <span class="lucide-x size-5" aria-hidden="true" />
          </button>
        </div>
        <button type="button" :class="BTN.text" @click="add">
          <span class="lucide-plus size-4" aria-hidden="true" />
          {{ __('Another product') }}
        </button>
      </template>
      <div>
        <Field
          v-model="query"
          :label="__('Search supplier', null, 'Proveedores')"
        />
        <div class="mt-2 flex flex-wrap gap-1.5" data-proveedores>
          <button
            v-for="s in shown"
            :key="s.supplier"
            type="button"
            :class="chipClass(chosen.has(s.supplier))"
            :aria-pressed="chosen.has(s.supplier)"
            :disabled="!s.tiene_contacto"
            :title="
              s.tiene_contacto ? '' : __('No WhatsApp or email on their record')
            "
            @click="toggle(s)"
          >
            {{ s.nombre }}
          </button>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-2 large-text:grid-cols-1">
        <Field v-model="date" type="date" :label="__('Needed by')" />
        <Field
          v-if="kind === 'Cotizar'"
          v-model="budget"
          type="money"
          :currency="tenantCurrency()"
          :label="__('Budget', null, 'Proveedores')"
        />
      </div>
      <p v-if="error" class="text-sm text-ink-red-7" role="alert">
        {{ error }}
      </p>
    </div>
    <template #actions>
      <button
        type="button"
        :class="BTN.text"
        @click="emit('update:open', false)"
      >
        {{ __('Cancel') }}
      </button>
      <button
        type="button"
        :class="BTN.filled"
        :disabled="busy || !ready"
        data-crear
        @click="create"
      >
        {{ __('Prepare the messages') }}
      </button>
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { BottomSheet, Field, Segmented, chipClass } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { problemOf } from '@/composables/useCompras'
import { proveedoresApi } from '@/composables/useProveedores'
import { tenantCurrency } from '@/utils/tenantFormat'

const props = defineProps({ open: { type: Boolean, default: false } })
const emit = defineEmits(['update:open', 'created'])

let next = 0
const blank = () => ({ key: ++next, descripcion: '', cantidad: 1 })
const kind = ref('Cotizar')
const lines = reactive([blank()])
const query = ref('')
const found = ref([])
const chosen = reactive(new Map())
const date = ref('')
const budget = ref('')
const error = ref('')
const busy = ref(false)

const filled = computed(() => lines.filter((l) => l.descripcion.trim()))
const dirty = computed(() => !!filled.value.length)
const ready = computed(
  () => chosen.size && (kind.value === 'Lista' || filled.value.length),
)
// The ones already picked stay in sight whatever is searched.
const shown = computed(() => {
  const picked = [...chosen.values()]
  return [
    ...picked,
    ...found.value.filter((s) => !chosen.has(s.supplier)),
  ].slice(0, 24)
})
const add = () => lines.push(blank())
function toggle(s) {
  if (!chosen.delete(s.supplier)) chosen.set(s.supplier, s)
}

let timer = 0
let ticket = 0
async function search() {
  const mine = ++ticket
  try {
    const rows = await proveedoresApi('elegir_proveedores', { q: query.value })
    if (mine === ticket) found.value = rows
  } catch (e) {
    error.value = problemOf(e).detail
  }
}
watch(query, () => {
  window.clearTimeout(timer)
  timer = window.setTimeout(search, 250)
})
watch(
  () => props.open,
  (on) => on && !found.value.length && search(),
  { immediate: true },
)

async function create() {
  busy.value = true
  error.value = ''
  try {
    const task = await proveedoresApi('crear_encargo', {
      datos: {
        clase: kind.value,
        lineas: filled.value.map(({ descripcion, cantidad }) => ({
          descripcion,
          cantidad,
        })),
        proveedores: [...chosen.keys()],
        para_cuando: date.value || null,
        tope_total: budget.value || 0,
      },
    })
    emit('created', task)
  } catch (e) {
    error.value = problemOf(e).detail
  } finally {
    busy.value = false
  }
}
</script>
