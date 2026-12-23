<template>
  <!-- A labelled picker, the kit's filled field with its choices one tap
       below it. No second sheet over the form: the list opens in place and
       collapses on a choice; a long one opens on its search. -->
  <div class="relative">
    <button
      ref="control"
      type="button"
      class="ui-focus flex min-h-14 w-full items-center gap-3 rounded-6 bg-[var(--muelle-surface-container-highest)] px-4 text-left text-base"
      :aria-label="showLabel"
      :aria-expanded="String(open)"
      aria-haspopup="listbox"
      :data-field="field"
      @click="toggle"
    >
      <span class="flex min-w-0 flex-1 flex-col">
        <span
          class="truncate text-xs font-medium text-[var(--muelle-on-surface-variant)]"
          >{{ label }}</span
        >
        <span
          class="truncate"
          :class="
            selected
              ? 'text-ink-gray-9'
              : 'text-[var(--muelle-on-surface-variant)]'
          "
          >{{ selected ? selected.label : placeholder }}</span
        >
      </span>
      <span
        v-if="selected?.meta"
        class="hidden max-w-[45%] truncate text-sm text-ink-gray-7 sm:block"
        >{{ selected.meta }}</span
      >
      <span
        class="lucide-chevron-down size-4 flex-none text-ink-gray-6 transition-transform"
        :class="open ? 'rotate-180' : ''"
        aria-hidden="true"
      />
    </button>
    <div
      v-if="open"
      ref="listEl"
      class="mt-2 rounded-6 bg-surface-gray-3 p-1"
      @keydown.esc.stop="close"
    >
      <input
        v-if="searchable"
        v-model="search"
        type="search"
        autocomplete="off"
        enterkeyhint="done"
        class="ui-focus mb-1 h-11 w-full rounded-6 border-0 bg-surface-gray-4 px-3 text-base text-ink-gray-9 placeholder:text-[var(--muelle-on-surface-variant)]"
        :placeholder="searchLabel"
        :aria-label="searchLabel"
        data-enter-keeps
        @keydown.enter.prevent="shown.length === 1 && choose(shown[0].value)"
      />
      <ul role="listbox" :aria-label="label" class="max-h-72 overflow-y-auto">
        <li v-for="option in shown" :key="option.value" role="none">
          <button
            type="button"
            role="option"
            :aria-selected="String(option.value === modelValue)"
            class="state-layer flex min-h-11 w-full items-center gap-3 rounded-5 px-3 text-left text-base"
            :class="
              option.value === modelValue
                ? 'bg-[var(--muelle-secondary-container)] font-medium text-[var(--muelle-on-secondary-container)]'
                : 'text-ink-gray-8'
            "
            @click="choose(option.value)"
          >
            <span class="min-w-0 flex-1 break-words py-1">{{
              option.label
            }}</span>
            <span
              v-if="option.meta"
              class="max-w-[45%] truncate text-sm"
              :class="option.value === modelValue ? '' : 'text-ink-gray-7'"
              >{{ option.meta }}</span
            >
            <span
              v-if="option.value === modelValue"
              class="lucide-check size-4 flex-none"
              aria-hidden="true"
            />
          </button>
        </li>
      </ul>
      <p
        v-if="!shown.length"
        role="status"
        class="px-3 py-3 text-sm text-ink-gray-7"
      >
        {{ __('Nobody by that name in your list') }}
      </p>
    </div>
    <p v-if="hint" class="mt-1.5 px-4 text-sm text-ink-gray-6">{{ hint }}</p>
  </div>
</template>
<script setup>
import { computed, nextTick, ref } from 'vue'
import { isMobile } from '@/composables/breakpoint'
import { matchTokens } from '@/vendor/muelle-shell/contracts'

// The choices come from the server (whose expense it may be, the ready expense
// types, the people who may decide); this control only shows them and hands the
// picked value back.
const props = defineProps({
  modelValue: { type: [String, Number], default: '' },
  label: { type: String, required: true },
  placeholder: { type: String, default: '' },
  /** [{ value, label, meta? }] */
  options: { type: Array, default: () => [] },
  /** The form's field key, for «point at what is missing». */
  field: { type: String, default: '' },
  hint: { type: String, default: '' },
  /** Names the search box; a list longer than SHORT opens with it. */
  searchLabel: { type: String, default: '' },
})
const SHORT = 7
const emit = defineEmits(['update:modelValue'])
const open = ref(false)
const search = ref('')
const listEl = ref(null)
const control = ref(null)
const searchable = computed(
  () => Boolean(props.searchLabel) && props.options.length > SHORT,
)
const shown = computed(() =>
  searchable.value
    ? props.options.filter((o) => matchTokens(search.value, o.label, o.meta))
    : props.options,
)
const selected = computed(() =>
  props.options.find((option) => option.value === props.modelValue),
)
const showLabel = computed(() =>
  selected.value ? `${props.label}: ${selected.value.label}` : props.label,
)
async function toggle() {
  open.value = !open.value
  if (!open.value) return
  search.value = ''
  // The sheet scrolls: bring the choices into sight, never half under the actions.
  await nextTick()
  listEl.value?.scrollIntoView?.({ block: 'nearest' })
  // On a phone the names show first: the keyboard would cover them.
  if (searchable.value && !isMobile.value)
    listEl.value?.querySelector('input')?.focus({ preventScroll: true })
}
function close() {
  open.value = false
  control.value?.focus({ preventScroll: true })
}
function choose(value) {
  emit('update:modelValue', value)
  close()
}
</script>
