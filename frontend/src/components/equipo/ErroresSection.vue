<template>
  <!-- «Errores»: the person's mistakes for the owner or the encargado. The
       system notes some by itself (a device model corrected after the
       intake); «Anotar error» notes one by hand; «No fue error» keeps it,
       counted apart, with the reason. -->
  <section
    class="px-4"
    aria-labelledby="equipo-errores"
    data-testid="equipo-errores"
  >
    <h2
      id="equipo-errores"
      class="pb-1 text-base font-semibold text-ink-gray-9"
    >
      {{ __('Mistakes', null, 'Errores') }}
    </h2>
    <p class="text-sm text-ink-gray-7" data-testid="equipo-errores-cuenta">
      {{ countLine(errores) }}
    </p>
    <p v-if="kindsLine(errores)" class="text-sm text-ink-gray-6">
      {{ kindsLine(errores) }}
    </p>
    <ul
      v-if="errores.recientes?.length"
      class="mt-1 divide-y divide-outline-gray-1"
    >
      <li
        v-for="row in errores.recientes"
        :key="row.name"
        class="flex min-h-14 items-center gap-3 py-2"
        :data-error="row.name"
      >
        <span
          class="min-w-0 flex-1"
          :class="row.estado === 'Descartado' ? 'opacity-60' : ''"
        >
          <span class="block break-words text-base text-ink-gray-9">{{
            row.que_paso
          }}</span>
          <span class="block break-words text-sm text-ink-gray-6">{{
            rowLine(row)
          }}</span>
          <span
            v-if="row.estado === 'Descartado' && row.motivo"
            class="block break-words text-sm text-ink-gray-6"
            >{{ __('Not a mistake: {0}', [row.motivo], 'Errores') }}</span
          >
        </span>
        <StatusChip
          v-if="row.estado === 'Descartado'"
          :label="__('Not a mistake', null, 'Errores')"
          tone="neutral"
        />
        <button
          v-else-if="row.can_discard"
          type="button"
          class="press flex size-10 flex-none items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-8 [@media(hover:hover)]:hover:bg-surface-gray-3"
          :aria-label="`${__('It was not a mistake', null, 'Errores')} · ${row.que_paso}`"
          :title="__('It was not a mistake', null, 'Errores')"
          @click="openDiscard(row)"
        >
          <span class="lucide-undo-2 size-5" aria-hidden="true" />
        </button>
      </li>
    </ul>
    <button
      v-if="errores.can_add"
      type="button"
      :class="['press mt-2', BTN.tonal]"
      data-testid="equipo-errores-anotar"
      @click="openNote"
    >
      {{ __('Note a mistake', null, 'Errores') }}
    </button>
    <p
      v-if="said"
      :role="said.error ? 'alert' : undefined"
      :aria-live="said.error ? undefined : 'polite'"
      :class="[
        'mt-1 text-sm',
        said.error ? 'text-ink-red-7' : 'text-ink-green-8',
      ]"
    >
      {{ said.text }}
    </p>

    <BottomSheet
      :open="sheet.open"
      :title="__('Note a mistake of {0}', [name], 'Errores')"
      @update:open="(value) => (sheet.open = value)"
    >
      <div class="space-y-3 px-4 pb-2">
        <label class="block">
          <span class="text-sm text-ink-gray-7">{{
            __('What happened', null, 'Errores')
          }}</span>
          <textarea
            v-model="form.que_paso"
            rows="3"
            class="mt-1 w-full rounded-6 border-transparent bg-surface-gray-2 px-3 py-2 text-base text-ink-gray-9 focus:border-outline-gray-4 focus:ring-0"
            data-testid="equipo-errores-que"
          />
        </label>
        <div>
          <p class="text-sm text-ink-gray-7">
            {{ __('Kind', null, 'Errores') }}
          </p>
          <div class="mt-1 flex flex-wrap gap-1.5">
            <button
              v-for="tipo in errores.tipos || []"
              :key="tipo"
              type="button"
              :class="['press', chipClass(form.tipo === tipo)]"
              :aria-pressed="form.tipo === tipo"
              @click="form.tipo = tipo"
            >
              {{ tipo }}
            </button>
          </div>
        </div>
        <label class="block">
          <span class="text-sm text-ink-gray-7">{{
            __('Document (repair order, sale…), if any', null, 'Errores')
          }}</span>
          <input
            v-model="form.documento"
            type="text"
            autocapitalize="characters"
            class="mt-1 h-11 w-full rounded-6 border-transparent bg-surface-gray-2 px-3 text-base text-ink-gray-9 focus:border-outline-gray-4 focus:ring-0"
          />
        </label>
        <label class="block">
          <span class="text-sm text-ink-gray-7">{{
            __('What it cost, if you know', null, 'Errores')
          }}</span>
          <input
            v-model="form.costo"
            type="number"
            inputmode="decimal"
            min="0"
            class="num mt-1 h-11 w-full rounded-6 border-transparent bg-surface-gray-2 px-3 text-base text-ink-gray-9 focus:border-outline-gray-4 focus:ring-0"
          />
        </label>
        <p v-if="sheet.problem" role="alert" class="text-sm text-ink-red-7">
          {{ sheet.problem }}
        </p>
      </div>
      <template #actions>
        <button
          type="button"
          :class="['press', BTN.text]"
          @click="sheet.open = false"
        >
          {{ __('Cancel', null, 'Equipo') }}
        </button>
        <button
          type="button"
          :class="['press', BTN.filled]"
          :disabled="sheet.busy || !form.que_paso.trim()"
          data-testid="equipo-errores-guardar"
          @click="saveNote"
        >
          {{ __('Note it', null, 'Errores') }}
        </button>
      </template>
    </BottomSheet>

    <BottomSheet
      :open="drop.open"
      :title="__('It was not a mistake', null, 'Errores')"
      :subtitle="drop.row?.que_paso || ''"
      @update:open="(value) => (drop.open = value)"
    >
      <div class="space-y-3 px-4 pb-2">
        <label class="block">
          <span class="text-sm text-ink-gray-7">{{
            __('Why', null, 'Errores')
          }}</span>
          <textarea
            v-model="drop.motivo"
            rows="2"
            class="mt-1 w-full rounded-6 border-transparent bg-surface-gray-2 px-3 py-2 text-base text-ink-gray-9 focus:border-outline-gray-4 focus:ring-0"
          />
        </label>
        <p v-if="drop.problem" role="alert" class="text-sm text-ink-red-7">
          {{ drop.problem }}
        </p>
      </div>
      <template #actions>
        <button
          type="button"
          :class="['press', BTN.text]"
          @click="drop.open = false"
        >
          {{ __('Cancel', null, 'Equipo') }}
        </button>
        <button
          type="button"
          :class="['press', BTN.filled]"
          :disabled="drop.busy || !drop.motivo.trim()"
          @click="saveDiscard"
        >
          {{ __('Not a mistake', null, 'Errores') }}
        </button>
      </template>
    </BottomSheet>
  </section>
</template>

<script setup>
import { reactive, ref } from 'vue'
import { BottomSheet, StatusChip } from '@/components/ui'
import { chipClass } from '@/components/ui/chipClass'
import { BTN } from '@/documentos/tools'
import { equipoApi, problemOf } from '@/composables/useEquipo'
import { countLine, kindsLine, noteArgs, rowLine } from './errores'

const props = defineProps({
  errores: { type: Object, required: true },
  user: { type: String, required: true },
  name: { type: String, default: '' },
})
const emit = defineEmits(['update'])

const said = ref(null)
const form = reactive({
  que_paso: '',
  tipo: 'Recepción',
  documento: '',
  costo: '',
})
const sheet = reactive({ open: false, busy: false, problem: '' })
const drop = reactive({
  open: false,
  busy: false,
  problem: '',
  row: null,
  motivo: '',
})

function openNote() {
  Object.assign(form, {
    que_paso: '',
    tipo: 'Recepción',
    documento: '',
    costo: '',
  })
  Object.assign(sheet, { open: true, busy: false, problem: '' })
}
async function saveNote() {
  sheet.busy = true
  sheet.problem = ''
  try {
    const answer = await equipoApi(
      'doco.erp_experience.equipo.add_error',
      noteArgs(props.user, form),
    )
    if (answer?.errores) emit('update', answer.errores)
    sheet.open = false
    said.value = { text: __('Noted.', null, 'Errores'), error: false }
  } catch (error) {
    sheet.problem = problemOf(error).detail
  } finally {
    sheet.busy = false
  }
}
function openDiscard(row) {
  Object.assign(drop, { open: true, busy: false, problem: '', row, motivo: '' })
}
async function saveDiscard() {
  drop.busy = true
  drop.problem = ''
  try {
    const answer = await equipoApi('doco.erp_experience.equipo.discard_error', {
      name: drop.row.name,
      motivo: drop.motivo.trim(),
    })
    if (answer?.errores) emit('update', answer.errores)
    drop.open = false
    said.value = {
      text: __('It no longer counts as a mistake.', null, 'Errores'),
      error: false,
    }
  } catch (error) {
    drop.problem = problemOf(error).detail
  } finally {
    drop.busy = false
  }
}
</script>
