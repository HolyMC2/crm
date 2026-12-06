<template>
  <!-- Whose list it is: the likeliest suppliers first (the list's name, the
       words it came with, the newest lists and purchases), any other by its
       name. A tap picks it; «Guardar» sets it and the list is compared with
       that supplier's previous one (doco lista_precios.set_supplier). -->
  <BottomSheet
    :open="open"
    :title="__('Supplier of the list', null, 'Lista')"
    :subtitle="title"
    layer="lista-proveedor"
    @update:open="emit('update:open', $event)"
  >
    <div class="space-y-3 pb-2">
      <label class="relative block">
        <span
          :class="[
            loading ? 'lucide-loader-circle animate-spin' : 'lucide-search',
            'pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-gray-5',
          ]"
          aria-hidden="true"
        />
        <input
          v-model="query"
          type="search"
          autocomplete="off"
          class="block h-11 w-full rounded-6 border-0 bg-surface-gray-4 pl-9 pr-3 text-base text-ink-gray-9 placeholder:text-ink-gray-5 focus:ring-2 focus:ring-[var(--muelle-accent)] sm:text-sm"
          :placeholder="__('Search a supplier', null, 'Lista')"
          :aria-label="__('Search a supplier', null, 'Lista')"
          data-lista-proveedor-buscar
        />
      </label>
      <ul
        class="max-h-72 divide-y divide-outline-gray-1 overflow-y-auto rounded-6"
        :aria-label="__('Suppliers', null, 'Lista')"
      >
        <li v-for="option in options" :key="option.value">
          <button
            type="button"
            class="state-layer flex min-h-11 w-full items-center gap-2 px-3 text-left text-sm text-ink-gray-9"
            :class="
              option.value === picked
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : ''
            "
            :aria-pressed="option.value === picked"
            :disabled="busy"
            :data-lista-proveedor-opcion="option.value"
            @click="picked = option.value"
          >
            <span class="min-w-0 flex-1 truncate">{{ option.label }}</span>
            <span
              v-if="option.value === value"
              class="text-xs text-ink-gray-6"
              >{{ __('Now', null, 'Lista') }}</span
            >
            <span
              v-if="option.value === picked"
              class="lucide-check size-4 flex-none"
              aria-hidden="true"
            />
          </button>
        </li>
        <li
          v-if="!loading && !options.length"
          role="status"
          class="px-3 py-3 text-sm text-ink-gray-6"
        >
          {{ __('No supplier has those words.', null, 'Lista') }}
        </li>
      </ul>
      <p v-if="problem" class="text-sm text-ink-red-7" role="alert">
        {{ problem }}
      </p>
    </div>
    <template #actions>
      <div class="flex items-center justify-end gap-2">
        <button
          type="button"
          class="press inline-flex h-10 items-center rounded-full px-4 text-sm font-medium text-ink-gray-8"
          @click="emit('update:open', false)"
        >
          {{ __('Cancel', null, 'Lista') }}
        </button>
        <button
          type="button"
          class="press inline-flex h-10 items-center gap-1.5 rounded-full bg-surface-gray-10 px-5 text-sm font-medium text-ink-base disabled:opacity-50"
          :disabled="!picked || picked === value || busy"
          data-lista-proveedor-guardar
          @click="emit('save', picked)"
        >
          <span
            v-if="busy"
            class="lucide-loader-circle size-4 animate-spin"
            aria-hidden="true"
          />
          {{ __('Save', null, 'Lista') }}
        </button>
      </div>
    </template>
  </BottomSheet>
</template>

<script setup>
import { ref, watch } from 'vue'
import { BottomSheet } from '@/components/ui'

const props = defineProps({
  open: { type: Boolean, default: false },
  /** The list's title. */
  title: { type: String, default: '' },
  /** The list's supplier now ('' without one). */
  value: { type: String, default: '' },
  /** (words) → [{value, label}]: the likeliest with no words. */
  load: { type: Function, required: true },
  busy: { type: Boolean, default: false },
  problem: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'save'])

const query = ref('')
const options = ref([])
const picked = ref('')
const loading = ref(false)
let timer = null
let asked = 0

async function search(words) {
  const mine = ++asked
  loading.value = true
  try {
    const rows = await props.load(words)
    if (mine === asked) options.value = rows || []
  } catch {
    if (mine === asked) options.value = []
  } finally {
    if (mine === asked) loading.value = false
  }
}

watch(query, (value) => {
  clearTimeout(timer)
  timer = setTimeout(() => search(value.trim()), 250)
})

watch(
  () => props.open,
  (open) => {
    if (!open) return
    query.value = ''
    picked.value = props.value || ''
    clearTimeout(timer)
    search('')
  },
  { immediate: true },
)
</script>
