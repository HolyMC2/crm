<template>
  <!-- The end says what happened: what this visit settled, what waits, who has
       the rest; then today's decisions, each with its «Deshacer». -->
  <div
    class="mx-auto flex h-full w-full max-w-md flex-col gap-5 overflow-y-auto px-2 py-6"
    data-al-dia-fin
  >
    <div class="my-auto space-y-5">
      <h2
        ref="heading"
        tabindex="-1"
        class="title-face text-4xl font-semibold leading-none text-ink-gray-9 outline-none"
      >
        {{ title }}
      </h2>
      <dl
        v-if="tally.length"
        class="grid grid-cols-[auto_1fr] items-baseline gap-x-3.5 gap-y-2 text-lg"
        data-al-dia-cuenta
      >
        <template v-for="row in tally" :key="row.way">
          <dt class="num text-right font-semibold text-ink-gray-9">
            {{ row.count }}
          </dt>
          <dd class="text-[var(--muelle-on-surface-variant)]">
            {{ row.label }}
          </dd>
        </template>
      </dl>
      <p
        v-if="today.hechas"
        class="text-sm text-[var(--muelle-on-surface-variant)]"
        data-decidir-hecho
      >
        {{ di('Your decisions today: {0}', [today.hechas]) }}
      </p>
      <p
        v-if="today.regla"
        class="text-sm text-[var(--muelle-on-surface-variant)]"
      >
        {{ di('Your rules decided {0} today', [today.regla]) }}
      </p>
      <ul
        v-if="receipts.length"
        class="space-y-2"
        :aria-label="di('Done today')"
        data-decidir-recibos
      >
        <li
          v-for="receipt in receipts"
          :key="receipt.accion"
          class="flex min-h-11 items-center gap-2 rounded-6 bg-surface-gray-1 pl-3 pr-1 text-sm text-ink-gray-8"
        >
          <span class="min-w-0 flex-1 py-2">{{
            undoing.has(receipt.accion)
              ? di('Undoing: {0}', [receipt.recibo || receipt.resumen])
              : receipt.recibo || receipt.resumen
          }}</span>
          <button
            v-if="undoOf(receipt) && !undoing.has(receipt.accion)"
            type="button"
            class="press min-h-11 rounded-full px-3 font-medium text-ink-gray-9"
            @click="takeBack(receipt)"
          >
            {{ di('Undo') }}
          </button>
        </li>
      </ul>
      <p v-if="problem" role="alert" class="text-sm text-ink-red-7">
        {{ problem }}
      </p>
      <div class="flex flex-wrap gap-2">
        <Button
          v-if="more"
          class="min-h-12 flex-1"
          :label="di('See everything')"
          data-al-dia-todo
          @click="$emit('all')"
        />
        <Button
          v-else
          class="min-h-12 flex-1"
          :label="di('Back')"
          @click="$emit('back')"
        />
      </div>
    </div>
  </div>
</template>
<script setup>
import { di } from '@/utils/alDia'
import { computed, onMounted, reactive, ref } from 'vue'
import { Button } from 'frappe-ui'
import { inDoubt } from '@/composables/useAlDia'
import { undoOf } from '@/utils/decidir'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  /** Something still waits behind another chip. */
  more: { type: Boolean, default: false },
  tally: { type: Array, default: () => [] },
  /** mesa.hoy: { hechas, regla, recibos } */
  today: { type: Object, required: true },
  /** (receipt) → its card back on the deck; a refusal rejects. */
  undo: { type: Function, required: true },
  /** Asks the door how today's decisions stand. */
  refresh: { type: Function, required: true },
})
defineEmits(['all', 'back'])
const title = computed(() =>
  props.more ? di('Nothing else here') : di('You are up to date'),
)
const receipts = computed(() => props.today.recibos || [])
const undoing = reactive(new Set())
const problem = ref('')
async function takeBack(receipt) {
  if (undoing.has(receipt.accion)) return
  undoing.add(receipt.accion)
  problem.value = ''
  try {
    await props.undo(receipt)
  } catch (error) {
    problem.value = errorText(error, di('It could not be undone. Try again.'))
    // a cancel that came too late: the row shows its receipt as it is now
    if (!inDoubt(error)) await props.refresh()
  } finally {
    undoing.delete(receipt.accion)
  }
}
const heading = ref(null)
// a reader and the keyboard land where the deck ended
onMounted(() => {
  if (document.activeElement === document.body || !document.activeElement)
    heading.value?.focus({ preventScroll: true })
})
</script>
