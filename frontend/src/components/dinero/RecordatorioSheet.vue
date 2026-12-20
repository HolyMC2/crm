<template>
  <!-- The daily reminder (crm docs/DINERO_EN_ORDEN.md §3d): what is left to
       explain and the cash to count, in the owner's chat and the bell. Saved
       in the company's «Plan de Dinero». -->
  <BottomSheet
    :open="open"
    title="Recordatorio"
    subtitle="Te aviso en el chat del asistente y en la campana. Solo a ti."
    layer="por-explicar-recordatorio"
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-5 pb-2" data-recordatorio>
      <button
        type="button"
        role="switch"
        class="press flex min-h-11 w-full items-center gap-3 text-left"
        :aria-checked="form.on"
        data-recordatorio-activo
        @click="form.on = !form.on"
      >
        <span class="min-w-0 flex-1">
          <span class="block text-base text-ink-gray-9"
            >Recuérdame lo que falta explicar</span
          >
          <span class="block text-xs text-ink-gray-6"
            >Una vez al día, solo si hay algo.</span
          >
        </span>
        <span
          class="relative h-7 w-12 flex-none rounded-full transition-colors"
          :class="form.on ? 'bg-[var(--muelle-accent)]' : 'bg-surface-gray-4'"
          aria-hidden="true"
        >
          <span
            class="absolute top-0.5 size-6 rounded-full bg-surface-base shadow transition-transform"
            :class="form.on ? 'translate-x-5' : 'translate-x-0.5'"
          />
        </span>
      </button>

      <div v-if="form.on">
        <p class="text-sm font-medium text-ink-gray-7">¿A qué hora?</p>
        <div
          class="mt-2 flex flex-wrap gap-2"
          role="radiogroup"
          aria-label="¿A qué hora?"
        >
          <button
            v-for="h in REMIND_HOURS"
            :key="h"
            type="button"
            role="radio"
            class="press min-h-11 rounded-full px-4 text-sm"
            :class="
              form.hour === h
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'border border-outline-gray-2 text-ink-gray-8'
            "
            :aria-checked="form.hour === h"
            :data-recordatorio-hora="h"
            @click="form.hour = h"
          >
            {{ hourText(h) }}
          </button>
        </div>
      </div>

      <div>
        <p class="text-sm font-medium text-ink-gray-7">
          Pedirme contar la caja
        </p>
        <div
          class="mt-2 flex flex-wrap gap-2"
          role="radiogroup"
          aria-label="Pedirme contar la caja"
        >
          <button
            v-for="n in COUNT_EVERY"
            :key="n"
            type="button"
            role="radio"
            class="press min-h-11 rounded-full px-4 text-sm"
            :class="
              form.every === n
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : 'border border-outline-gray-2 text-ink-gray-8'
            "
            :aria-checked="form.every === n"
            :data-recordatorio-cada="n"
            @click="form.every = n"
          >
            {{ everyText(n) }}
          </button>
        </div>
      </div>
    </div>
    <template #actions>
      <!-- in the foot, so a sheet that comes back refused shows why at once -->
      <p
        v-if="form.problem"
        role="alert"
        class="text-sm text-ink-red-7"
        data-recordatorio-problema
      >
        {{ form.problem }}
      </p>
      <div class="flex gap-2">
        <Button
          class="min-h-11 flex-1"
          label="Cancelar"
          @click="emit('update:open', false)"
        />
        <Button
          class="min-h-11 flex-1"
          variant="solid"
          label="Guardar"
          data-recordatorio-guardar
          @click="save()"
        />
      </div>
    </template>
  </BottomSheet>
</template>

<script setup>
import { inject, onBeforeUnmount, reactive, toRaw, watch } from 'vue'
import { Button, toast } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import { errorText } from '@/components/bancos/bancos'
import {
  COUNT_EVERY,
  REMIND_HOURS,
  booksSaidNo,
  everyText,
  hourText,
  PAGE_WRITES,
  porExplicarApi,
} from '@/components/dinero/porExplicar'

const props = defineProps({
  open: { type: Boolean, default: false },
  data: { type: Object, default: null },
})
const emit = defineEmits(['update:open'])
const queue = inject(PAGE_WRITES)

const form = reactive({
  on: true,
  hour: 20,
  every: 7,
  problem: '',
})

// a refused save opens the sheet again on what was typed, with the reason
let reopening = false
let gone = false
onBeforeUnmount(() => (gone = true))

// what the page holds now, in the form's terms
function stored() {
  const r = props.data?.recordatorio || {}
  return {
    on: Boolean(r.remind ?? 1),
    hour: Number(r.hour ?? 20),
    every: Number(r.every ?? 7),
  }
}

watch(
  () => props.open,
  (open) => {
    if (!open) return
    if (reopening) {
      reopening = false
      return
    }
    Object.assign(form, stored(), { problem: '' })
  },
  { immediate: true },
)

// The bell shows the choice and the sheet closes at the tap; the books follow.
// Nothing changed: it closes and saves nothing.
function save() {
  const typed = { on: form.on, hour: form.hour, every: form.every }
  const was = stored()
  emit('update:open', false)
  if (Object.keys(typed).every((k) => typed[k] === was[k])) return
  const before = props.data?.recordatorio
  const shown = {
    remind: typed.on ? 1 : 0,
    hour: typed.hour,
    every: typed.every,
  }
  const { set, here } = queue.part()
  set({ recordatorio: shown })
  return queue.run(
    async ({ company, reread }) => {
      try {
        const out = await porExplicarApi('recordatorio_guardar', {
          company,
          activo: shown.remind,
          hora: shown.hour,
          contar_cada: shown.every,
          pagina: 0,
        })
        if (mine(shown) && out?.recordatorio)
          set({ recordatorio: out.recordatorio })
      } catch (e) {
        // no answer: a read of the page says whether the books kept it
        if (!booksSaidNo(e) && (await reread([])) !== null && same(shown))
          return
        if (mine(shown)) set({ recordatorio: before })
        refused(typed, errorText(e), here())
      }
    },
    { settle: false },
  )
}

// the bell still shows this save's choice (no later save replaced it)
const mine = (shown) => toRaw(props.data?.recordatorio) === shown

function same(shown) {
  const r = props.data?.recordatorio || {}
  return ['remind', 'hour', 'every'].every((k) => Number(r[k]) === shown[k])
}

function refused(typed, problem, here) {
  if (!here || gone) return toast.error(`Recordatorio: ${problem}`)
  // open again meanwhile: the reason joins what the worker is choosing now
  if (props.open) {
    form.problem = problem
    return
  }
  if (queue.sheetOpen()) return toast.error(`Recordatorio: ${problem}`)
  Object.assign(form, typed, { problem })
  reopening = true
  emit('update:open', true)
}
</script>
