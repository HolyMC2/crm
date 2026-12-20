<template>
  <!-- «No lo tenía» in the chat: what the customer asked for and the shop did
       not have. The assistant's notes of this conversation wait here as drafts
       for the seller to confirm or discard; the button records one by hand.
       Hidden for someone who may not record lost sales. -->
  <section
    v-if="allowed"
    class="flex-none border-b border-outline-gray-1 p-3.5"
    :aria-label="__('Lost sales', null, 'VentasPerdidas')"
    data-testid="inbox-lost-sales"
  >
    <div class="flex items-center gap-2">
      <h3 class="min-w-0 flex-1 text-sm font-semibold text-ink-gray-8">
        {{ __('Lost sales', null, 'VentasPerdidas') }}
      </h3>
      <Button
        size="sm"
        :label="__('We did not have it', null, 'VentasPerdidas')"
        class="min-h-11 flex-none sm:min-h-8"
        @click="sheetOpen = true"
      />
    </div>
    <p v-if="problem" role="alert" class="mt-2 text-sm text-ink-red-7">
      {{ problem }}
    </p>
    <ul v-if="shown.length" class="mt-2 space-y-2">
      <li
        v-for="row in shown"
        :key="row.name"
        class="rounded-6 border border-outline-gray-2 p-2.5"
      >
        <span class="block text-sm font-medium text-ink-gray-9">{{
          row.title
        }}</span>
        <span class="block text-xs text-ink-gray-6">{{
          __('Noted by the assistant', null, 'VentasPerdidas')
        }}</span>
        <span class="mt-2 flex justify-end gap-2">
          <Button
            size="sm"
            :label="__('Discard', null, 'VentasPerdidas')"
            class="min-h-11 sm:min-h-8"
            @click="decide(row, 'discard')"
          />
          <Button
            size="sm"
            variant="solid"
            :label="__('Confirm', null, 'VentasPerdidas')"
            class="min-h-11 sm:min-h-8"
            @click="decide(row, 'confirm')"
          />
        </span>
      </li>
    </ul>
    <LostSaleSheet
      v-model:open="sheetOpen"
      channel="WhatsApp"
      :reference-doctype="doctype"
      :reference-name="name"
      @recorded="load"
    />
  </section>
</template>
<script>
import { useTapWrites } from '@/composables/useTapWrites'

// One queue for every conversation's card: a decided draft stays off any card
// (this one mounted again, a read that crossed its write) until its write ends,
// and comes back only when the server refuses it.
const writes = useTapWrites()
// «Deshacer» while the toast shows: the decision leaves only once it goes.
export const UNDO_MS = 4000
// draft name → { send, cancel } of a decision still inside its window
const waiting = new Map()
// Leaving the app does not take a decision with it: what waits goes now, as a
// keepalive write.
function sendWaiting() {
  for (const { send } of [...waiting.values()]) send({ keepalive: true })
}
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', sendWaiting)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') sendWaiting()
  })
}
</script>
<script setup>
import {
  computed,
  defineAsyncComponent,
  onBeforeUnmount,
  ref,
  watch,
} from 'vue'
import { Button, toast } from 'frappe-ui'
import { comprasApi, problemOf } from '@/composables/useCompras'
import { saidNo } from '@/utils/errorText'

const LostSaleSheet = defineAsyncComponent(
  () => import('@/components/compras/LostSaleSheet.vue'),
)

const props = defineProps({
  doctype: { type: String, required: true },
  name: { type: String, required: true },
})

const API = 'doco.workspaces.ventas_perdidas.'
const allowed = ref(false)
const drafts = ref([])
// the write generation the drafts were read at
const readAt = ref(0)
const shown = computed(() =>
  drafts.value.filter((row) => !writes.isHidden(row.name, readAt.value)),
)
const problem = ref('')
const sheetOpen = ref(false)
let alive = true
onBeforeUnmount(() => (alive = false))

async function load() {
  problem.value = ''
  const from = writes.readFrom()
  try {
    drafts.value = await comprasApi(API + 'drafts', {
      reference_doctype: props.doctype,
      reference_name: props.name,
    })
    readAt.value = from
    writes.release(from)
    allowed.value = true
  } catch (error) {
    const got = problemOf(error)
    // no counter, till, workshop or store post (or no lost sales on this site):
    // nothing to record from here; once shown, a failure says why
    if (got.kind === 'permission') allowed.value = false
    drafts.value = []
    if (allowed.value) problem.value = got.detail
  }
}

// The row leaves at the tap and the toast offers «Deshacer» while the decision
// waits; it goes to the server in its turn, and nothing is read again.
function decide(row, action) {
  if (waiting.has(row.name) || writes.pending.has(row.name)) return
  problem.value = ''
  writes.hide(row.name)
  const where = { reference_doctype: props.doctype, reference_name: props.name }
  const text =
    action === 'confirm'
      ? __('Confirmed: it counts as demand', null, 'VentasPerdidas')
      : __('Discarded', null, 'VentasPerdidas')
  let timer = null
  let said = null
  let gone = false
  const send = (opts) => {
    clearTimeout(timer)
    waiting.delete(row.name)
    // a toast held open (hovered, the page hidden) no longer offers «Deshacer»
    if (!gone)
      toast.success(text, { id: said, action: undefined, duration: 2000 })
    writes.pending.add(row.name)
    writes.run(() => write(row, action, where, opts), { settle: false })
  }
  const cancel = () => {
    if (waiting.get(row.name)?.send !== send) return
    clearTimeout(timer)
    waiting.delete(row.name)
    writes.show(row.name)
  }
  timer = setTimeout(() => send(), UNDO_MS)
  waiting.set(row.name, { send, cancel })
  const over = () => (gone = true)
  said = toast.success(text, {
    duration: UNDO_MS,
    action: { label: __('Undo'), onClick: cancel },
    onDismiss: over,
    onAutoClose: over,
  })
}

async function write(row, action, where, opts) {
  try {
    await comprasApi(API + action, { name: row.name }, opts)
    writes.leaves(row.name)
  } catch (error) {
    // no answer: the conversation's drafts say whether it went
    if (!saidNo(error)) {
      const rows = await comprasApi(API + 'drafts', where).catch(() => null)
      if (rows && !rows.some((r) => r.name === row.name)) {
        writes.leaves(row.name)
        return
      }
    }
    writes.show(row.name)
    const detail = problemOf(error).detail
    const here =
      alive &&
      props.doctype === where.reference_doctype &&
      props.name === where.reference_name
    if (here) problem.value = detail
    else toast.error(detail)
  } finally {
    writes.pending.delete(row.name)
  }
}

watch(() => [props.doctype, props.name], load, { immediate: true })
</script>
