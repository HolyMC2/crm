<template>
  <!-- «¿Qué fue?» (crm docs/DINERO_EN_ORDEN.md §3d): the answer, then the
       account. The picked account and its «Al guardar» lines dock beside
       «Explicar» in #actions so no tap books to an unseen account. -->
  <BottomSheet
    :open="open"
    :title="sheetTitle"
    :subtitle="sheetSubtitle"
    layer="por-explicar"
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-4 pb-2" data-por-explicar-sheet>
      <p
        v-if="gone"
        role="status"
        class="rounded-6 bg-surface-gray-1 p-3 text-sm text-ink-gray-8"
        data-por-explicar-sheet-hecho
      >
        Ya no queda nada por explicar aquí: se explicó desde otro lado.
      </p>

      <ChipGroup
        :model-value="kind"
        label="¿Qué fue?"
        :options="kindOptions"
        :allow-empty="false"
        testid="por-explicar-tipo"
        data-por-explicar-tipos
        @update:model-value="pickKind"
      />

      <div v-if="kind" class="space-y-2">
        <Field
          v-model="query"
          type="search"
          :label="accountQuestion"
          placeholder="Buscar cuenta"
          autocomplete="off"
          data-por-explicar-buscar
        />
        <ul
          role="radiogroup"
          :aria-label="accountQuestion"
          class="max-h-60 space-y-1 overflow-y-auto"
        >
          <li v-for="a in shownAccounts" :key="a.account">
            <button
              type="button"
              role="radio"
              class="state-layer flex min-h-11 w-full items-center gap-3 rounded-5 px-3 py-2 text-left"
              :class="
                account === a.account
                  ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                  : 'text-ink-gray-9'
              "
              :aria-checked="account === a.account"
              :data-por-explicar-cuenta="a.account"
              @click="account = a.account"
            >
              <span class="min-w-0 flex-1 break-words text-base">
                {{ a.label }}
              </span>
              <span
                v-if="account === a.account"
                class="lucide-check size-5 flex-none"
                aria-hidden="true"
              />
            </button>
          </li>
          <li
            v-if="!shownAccounts.length"
            class="px-3 py-3 text-sm text-ink-gray-6"
          >
            {{
              query.trim()
                ? 'Ninguna cuenta con ese nombre.'
                : 'No hay cuentas disponibles.'
            }}
          </li>
        </ul>
      </div>

      <EtiquetasPicker
        v-if="kind"
        v-model="tags"
        :options="etiquetas"
        :suggested="group?.tags || []"
      />

      <!-- Context for whoever explains it next and for Muelle's books:
           kept on the movements and the entry, remembered for the merchant. -->
      <div v-if="!gone">
        <Field
          id="por-explicar-nota"
          v-model="nota"
          type="textarea"
          label="Nota (opcional)"
          :rows="2"
          maxlength="500"
          autocomplete="off"
          data-por-explicar-nota-campo
        />
        <!-- An answer is chosen (a guess fills it): the note can still go alone. -->
        <Button
          v-if="nota.trim() && !noteOnly"
          class="mt-1 min-h-11"
          variant="ghost"
          label="Guardar solo la nota"
          :disabled="busy"
          data-por-explicar-solo-nota
          @click="saveNote"
        />
      </div>
    </div>

    <template #actions>
      <div
        v-if="!gone && kind && account"
        class="rounded-6 bg-[var(--muelle-secondary-container)] px-3.5 py-2.5 text-[var(--muelle-on-secondary-container)]"
        data-por-explicar-elegida
      >
        <div class="flex items-center gap-2">
          <span class="lucide-check size-4 flex-none" aria-hidden="true" />
          <span class="min-w-0 flex-1 break-words text-sm font-semibold">
            {{ pickedAccountLabel }}
          </span>
        </div>
        <ul
          v-if="sheetEffect.length"
          class="mt-1 space-y-0.5 text-xs font-normal"
          aria-label="Al guardar"
          data-por-explicar-sheet-efecto
        >
          <li v-for="(line, i) in sheetEffect" :key="i">
            <span v-if="i === 0">Al guardar: </span>{{ line }}
          </li>
        </ul>
      </div>
      <div class="flex gap-2">
        <Button
          class="min-h-11 flex-1"
          :label="gone ? 'Cerrar' : 'Cancelar'"
          @click="emit('update:open', false)"
        />
        <!-- Only a note yet: it is kept, and the movements wait to be explained. -->
        <Button
          v-if="!gone && noteOnly"
          class="min-h-11 flex-1"
          variant="solid"
          label="Guardar nota"
          :loading="busy"
          data-por-explicar-guardar-nota
          @click="saveNote"
        />
        <Button
          v-else-if="!gone"
          class="min-h-11 flex-1"
          variant="solid"
          :label="sheetAction"
          :disabled="!kind || !account"
          :loading="busy"
          data-por-explicar-guardar
          @click="submit"
        />
      </div>
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import { BottomSheet, ChipGroup, Field } from '@/components/ui'
import EtiquetasPicker from '@/components/dinero/EtiquetasPicker.vue'
import {
  accountsFor,
  countText,
  effectLines,
  kindsFor,
  merchantTitle,
  shownAccountsFor,
} from '@/components/dinero/porExplicar'

const SHOWN_ACCOUNTS = 40

const props = defineProps({
  open: { type: Boolean, default: false },
  group: { type: Object, default: null },
  gone: { type: Boolean, default: false },
  choices: { type: Object, default: () => ({}) },
  etiquetas: { type: Array, default: () => [] },
  ctx: { type: Object, default: () => ({}) },
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['update:open', 'explain', 'note'])

const kind = ref('')
const account = ref('')
const query = ref('')
const tags = ref([])
const nota = ref('')

// Reset only when the sheet opens or switches to another group: a live refresh
// of the open group updates its rows and total without wiping what was picked.
watch(
  () => [props.open, props.group?.id],
  ([isOpen, id], prev) => {
    if (!isOpen) return
    const [wasOpen, prevId] = prev || []
    if (wasOpen && id === prevId) return
    const g = props.group
    kind.value = g?.guess?.kind || ''
    account.value = g?.guess?.account || ''
    tags.value = [...(g?.tags || [])]
    nota.value = g?.nota || ''
    query.value = ''
  },
  { immediate: true },
)

const kindOptions = computed(() =>
  kindsFor(props.group?.direction).map((k) => ({
    value: k.kind,
    label: k.label,
  })),
)

const shownAccounts = computed(() =>
  shownAccountsFor(
    props.choices,
    kind.value,
    query.value,
    account.value,
    SHOWN_ACCOUNTS,
    props.ctx?.names,
  ),
)

const pickedAccountLabel = computed(() => {
  if (!account.value) return ''
  const inKind = (props.choices?.[kind.value] || []).find(
    (a) => a.account === account.value,
  )
  return inKind?.label || props.ctx?.names?.get(account.value) || account.value
})

const sheetTitle = computed(() =>
  merchantTitle(props.group?.label, props.group?.rows?.[0]?.description),
)

const sheetSubtitle = computed(() => {
  const g = props.group
  const fmt = props.ctx?.fmt || ((n) => String(n))
  return g ? `${countText(g.count)} · ${fmt(g.total)} · ${g.bank_label}` : ''
})

const sheetEffect = computed(() =>
  kind.value && account.value
    ? effectLines(props.group, kind.value, account.value, props.ctx)
    : [],
)

const accountQuestion = computed(() => {
  switch (kind.value) {
    case 'gasto':
      return '¿En qué cuenta de gastos?'
    case 'personal':
      return '¿En qué cuenta tuya?'
    case 'traspaso':
      return props.group?.direction === 'Withdrawal'
        ? '¿A qué cuenta fue?'
        : '¿De qué cuenta vino?'
    case 'ingreso':
      return '¿En qué cuenta de ingresos?'
    default:
      return ''
  }
})

// No answer chosen yet but a note written: the sheet saves the note alone.
const noteOnly = computed(
  () => (!kind.value || !account.value) && Boolean(nota.value.trim()),
)

const sheetAction = computed(() => {
  const n = (props.group?.rows || []).length
  return n === 1 ? 'Explicar 1 movimiento' : `Explicar ${n} movimientos`
})

function pickKind(next) {
  if (!next || kind.value === next) return
  kind.value = next
  account.value = accountsFor(props.choices, next)[0]?.account || ''
  query.value = ''
}

function submit() {
  if (props.gone || !props.group || !kind.value || !account.value || props.busy)
    return
  emit('explain', {
    group: props.group,
    kind: kind.value,
    account: account.value,
    tags: [...tags.value],
    nota: nota.value,
  })
}

function saveNote() {
  if (props.gone || !props.group || !nota.value.trim() || props.busy) return
  emit('note', { group: props.group, nota: nota.value })
}
</script>
