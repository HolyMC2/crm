<template>
  <Dialog v-model="open" :title="__('Edit product details')">
    <template #default>
      <div class="space-y-4">
        <FormControl
          v-model="form.item_name"
          type="text"
          maxlength="140"
          :label="__('Name', null, 'Productos')"
        />
        <Link
          v-model="form.item_group"
          doctype="Item Group"
          :filters="{ is_group: 0 }"
          :label="__('Group', null, 'Productos')"
        />
        <Link
          v-model="form.brand"
          doctype="Brand"
          :label="__('Brand', null, 'Productos')"
        />
        <FormControl
          v-model="form.description"
          type="textarea"
          :label="__('Description', null, 'Productos')"
        />
        <fieldset class="space-y-2">
          <legend class="text-sm text-ink-gray-7">
            {{ __('Barcodes', null, 'Productos') }}
          </legend>
          <div
            v-for="(row, index) in form.barcodes"
            :key="index"
            class="flex items-center gap-2"
          >
            <FormControl
              v-model="row.barcode"
              class="flex-1"
              type="text"
              inputmode="numeric"
              :aria-label="__('Barcode {0}', [index + 1])"
            />
            <Button
              :icon="LucideX"
              :aria-label="__('Remove barcode {0}', [row.barcode])"
              class="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8"
              @click="form.barcodes.splice(index, 1)"
            />
          </div>
          <Button
            :icon-left="LucidePlus"
            :label="__('Add barcode')"
            @click="form.barcodes.push({ barcode: '', barcode_type: '' })"
          />
        </fieldset>
        <label class="flex min-h-11 items-center gap-2 text-sm">
          <input v-model="form.disabled" type="checkbox" />
          {{ __('Disabled: not sold or bought any more') }}
        </label>
        <div
          v-if="compare.length"
          role="status"
          class="rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-7"
        >
          <p class="font-medium">
            {{
              __(
                'Someone else changed this product. Their changes stay; yours go on top:',
              )
            }}
          </p>
          <ul class="mt-1 space-y-2">
            <li v-for="line in compare" :key="line.field">
              <template v-if="line.conflict">
                {{
                  __('{0}: now «{1}», yours «{2}»', [
                    labelOf(line.field),
                    shown(line.field, line.current),
                    shown(line.field, line.mine),
                  ])
                }}
                <span class="mt-1 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    :variant="
                      choice[line.field] === 'theirs' ? 'subtle' : 'solid'
                    "
                    :label="__('Keep mine')"
                    @click="choose(line, 'mine')"
                  />
                  <Button
                    size="sm"
                    :variant="
                      choice[line.field] === 'theirs' ? 'solid' : 'subtle'
                    "
                    :label="__('Use theirs')"
                    @click="choose(line, 'theirs')"
                  />
                </span>
              </template>
              <template v-else>
                {{
                  __('{0}: now «{1}» (kept)', [
                    labelOf(line.field),
                    shown(line.field, line.current),
                  ])
                }}
              </template>
            </li>
          </ul>
        </div>
        <div
          v-if="problem"
          ref="problemEl"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          <strong>{{ problem.title }}.</strong> {{ problem.detail }}
          <div class="mt-2 flex flex-wrap gap-2">
            <Button
              v-if="problem.kind === 'conflict'"
              :label="__('Refresh and compare')"
              @click="refresh"
            />
            <Button
              v-if="problem.kind === 'permission'"
              :label="__('Ask for the change')"
              @click="$emit('request')"
            />
            <Button
              v-if="problem.kind === 'offline'"
              :label="__('Check result')"
              @click="save"
            />
          </div>
        </div>
      </div>
    </template>
    <template #actions>
      <div class="flex flex-wrap justify-end gap-2">
        <Button
          :label="__('Cancel', null, 'Productos')"
          @click="open = false"
        />
        <Button
          variant="solid"
          :label="
            compare.some((line) => line.conflict)
              ? __('Save mine')
              : __('Save', null, 'Productos')
          "
          :disabled="!changed || !form.item_name.trim()"
          @click="save"
        />
      </div>
    </template>
  </Dialog>
</template>
<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { Button, Dialog, FormControl } from 'frappe-ui'
import Link from '@/components/Controls/Link.vue'
import { scrollWithin } from '@/utils/scrollWithin'
import {
  editPayload,
  outcomeUnknown,
  problemOf,
  productosApi,
  rebaseEdit,
  requestId,
} from '@/composables/useProductos'
import LucideX from '~icons/lucide/x'
import LucidePlus from '~icons/lucide/plus'

// «Editar datos»: the native Item save as this worker. Over a newer version
// only the worker's own edits are re-applied; everyone else's stay. «Guardar»
// closes at the tap; a refusal opens it again as typed, with the reason.
const props = defineProps({
  item: { type: Object, required: true },
  // The page's write (its queue paints the typed data at the tap and patches
  // the record from the answer); without it, the call alone.
  send: { type: Function, default: null },
})
const emit = defineEmits(['saved', 'refresh', 'request'])
const open = defineModel({ type: Boolean, default: false })
const form = reactive(blank(props.item))
const base = ref({ ...props.item })
const problem = ref(null)
const problemEl = ref(null)
const waitingRefresh = ref(false)
const compare = ref([])
const choice = reactive({})
let mineBeforeRefresh = {}
let rid = null
let sentPayload = ''
// Opened again by a refusal: the form, its base and the reason stay.
let reopening = false

function blank(item) {
  return {
    item_name: item.item_name || '',
    item_group: item.item_group || '',
    brand: item.brand || '',
    description: item.description || '',
    disabled: Boolean(Number(item.disabled || 0)),
    barcodes: (item.barcodes || []).map((row) => ({ ...row })),
  }
}
const payload = computed(() =>
  editPayload(base.value, { ...form, disabled: form.disabled ? 1 : 0 }),
)
const changed = computed(() => Object.keys(payload.value).length > 0)

watch(open, (value) => {
  if (!value) return
  if (reopening) {
    reopening = false
    return
  }
  Object.assign(form, blank(props.item))
  base.value = { ...props.item }
  problem.value = null
  compare.value = []
  for (const key of Object.keys(choice)) delete choice[key]
  rid = null
})
// After «Actualizar y comparar» the newer version arrives: it becomes the
// base, the worker's own edits go on top and a field both changed is shown
// with keep/discard. Untouched fields and barcode rows keep the new values.
watch(
  () => props.item,
  (current) => {
    if (!waitingRefresh.value) return
    waitingRefresh.value = false
    const rebased = rebaseEdit(base.value, form, current)
    mineBeforeRefresh = Object.fromEntries(
      rebased.changes
        .filter((line) => line.conflict)
        .map((line) => [line.field, form[line.field]]),
    )
    Object.assign(form, rebased.form)
    compare.value = rebased.changes
    for (const key of Object.keys(choice)) delete choice[key]
    base.value = { ...current }
    problem.value = null
    rid = null
  },
)
const LABELS = {
  item_name: () => __('Name', null, 'Productos'),
  item_group: () => __('Group', null, 'Productos'),
  brand: () => __('Brand', null, 'Productos'),
  description: () => __('Description', null, 'Productos'),
  disabled: () => __('Status', null, 'Productos'),
  barcodes: () => __('Barcodes', null, 'Productos'),
}
function labelOf(field) {
  return LABELS[field]?.() || field
}
function shown(field, value) {
  if (field === 'disabled')
    return value
      ? __('Disabled', null, 'Productos')
      : __('Active', null, 'Productos')
  return value || '—'
}
function choose(line, side) {
  choice[line.field] = side
  const value =
    side === 'theirs' ? props.item[line.field] : mineBeforeRefresh[line.field]
  form[line.field] =
    line.field === 'disabled' ? Boolean(Number(value || 0)) : value || ''
}

function refresh() {
  waitingRefresh.value = true
  emit('refresh')
}
async function save() {
  if (!changed.value || !form.item_name.trim()) return
  const body = JSON.stringify(payload.value)
  if (!rid || body !== sentPayload) rid = requestId()
  sentPayload = body
  const args = {
    request_id: rid,
    item: props.item.name,
    modified: base.value.modified,
    data: payload.value,
  }
  problem.value = null
  open.value = false
  try {
    const result = await (props.send
      ? props.send(args)
      : productosApi('save_item', args))
    if (rid === args.request_id) rid = null
    compare.value = []
    emit('saved', result)
  } catch (error) {
    problem.value = problemOf(error)
    if (!outcomeUnknown(error)) rid = null
    reopening = true
    open.value = true
    showProblem()
  }
}
// Opened again by a refusal: its reason in sight, even on a small phone.
function showProblem() {
  requestAnimationFrame(() =>
    requestAnimationFrame(
      () =>
        problemEl.value &&
        scrollWithin(problemEl.value, { block: 'nearest', behavior: 'auto' }),
    ),
  )
}
</script>
