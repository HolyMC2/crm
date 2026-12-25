<template>
  <!-- Storefront Profile home shelf source and checkout reassurance note
       (doco storefront_profile_settings). Own independent read so it never
       blocks the address or steps; hidden where there is no shop or read permission. -->
  <div
    v-if="view"
    id="cuenta-tienda-perfil"
    class="scroll-mt-16 space-y-4 border-t border-outline-gray-1 py-4"
    data-testid="tienda-perfil"
  >
    <div class="space-y-1.5">
      <label
        for="tienda-fila-origen"
        class="block text-base font-semibold text-ink-gray-9"
      >
        {{ __('Home page shelf', null, 'Cuenta') }}
      </label>
      <p class="text-sm text-ink-gray-7">
        {{
          __(
            'Choose what fills the main product row on your store’s home page.',
            null,
            'Cuenta',
          )
        }}
      </p>
      <div class="flex max-w-lg flex-wrap gap-2 pt-1">
        <select
          id="tienda-fila-origen"
          v-model="source"
          :disabled="!view.canChange || saving"
          class="h-11 min-w-0 flex-1 basis-48 rounded-6 border-0 bg-surface-gray-2 px-3 text-base text-ink-gray-9 focus:ring-0"
          data-testid="tienda-fila-origen"
        >
          <option value="featured">
            {{ __('Featured items', null, 'Cuenta') }}
          </option>
          <option value="item_group">
            {{ __('A category', null, 'Cuenta') }}
          </option>
        </select>
        <select
          v-if="source === 'item_group'"
          id="tienda-fila-categoria"
          v-model="group"
          :disabled="!view.canChange || saving"
          :aria-label="__('Category for the home shelf', null, 'Cuenta')"
          class="h-11 min-w-0 flex-1 basis-48 rounded-6 border-0 bg-surface-gray-2 px-3 text-base text-ink-gray-9 focus:ring-0"
          data-testid="tienda-fila-categoria"
        >
          <option value="">
            {{ __('Choose a category', null, 'Cuenta') }}
          </option>
          <option v-for="item in view.groups" :key="item" :value="item">
            {{ item }}
          </option>
        </select>
      </div>
    </div>

    <div class="space-y-1.5">
      <label
        for="tienda-nota-pago"
        class="block text-base font-semibold text-ink-gray-9"
      >
        {{ __('Checkout and order-status note', null, 'Cuenta') }}
      </label>
      <p class="text-sm text-ink-gray-7">
        {{
          __(
            'Optional short note buyers see at checkout and on their order status.',
            null,
            'Cuenta',
          )
        }}
      </p>
      <textarea
        id="tienda-nota-pago"
        v-model="note"
        rows="2"
        maxlength="280"
        :disabled="!view.canChange || saving"
        :placeholder="
          __(
            'For example: discreet packaging or delivery warranty',
            null,
            'Cuenta',
          )
        "
        class="w-full max-w-lg rounded-6 border-0 bg-surface-gray-2 px-3 py-2 text-base text-ink-gray-9 focus:ring-0"
        data-testid="tienda-nota-pago"
      />
      <p class="text-xs text-ink-gray-6">{{ note.length }}/280</p>
    </div>

    <div v-if="view.canChange" class="flex flex-wrap items-center gap-2">
      <Button
        variant="solid"
        class="min-h-11 max-sm:w-full"
        :label="__('Save', null, 'Cuenta')"
        :loading="saving"
        :disabled="!canSave"
        data-testid="tienda-perfil-guardar"
        @click="save"
      />
    </div>
    <p
      v-else
      class="text-sm text-ink-gray-6"
      data-testid="tienda-perfil-solo-ver"
    >
      {{ __('Whoever runs the system can change it.', null, 'Cuenta') }}
    </p>
  </div>
</template>
<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { Button, toast } from 'frappe-ui'
import { errorText } from '@/utils/errorText'
import { saveStorefrontProfileSettings, storefrontProfileSettings } from './api'
import { profileSettingsView } from './tiendaEnLinea'

const view = ref(null)
const source = ref('featured')
const group = ref('')
const note = ref('')
const saving = ref(false)
let alive = true
onBeforeUnmount(() => {
  alive = false
})

function sync(parsed) {
  view.value = parsed
  if (!parsed) return
  source.value = parsed.source
  group.value = parsed.group
  note.value = parsed.note
}

const dirty = computed(() => {
  if (!view.value) return false
  return (
    source.value !== view.value.source ||
    group.value.trim() !== view.value.group ||
    note.value.trim() !== view.value.note
  )
})

const canSave = computed(() => {
  if (!view.value?.canChange || saving.value || !dirty.value) return false
  if (source.value === 'item_group' && !group.value.trim()) return false
  return true
})

async function load() {
  try {
    const out = await storefrontProfileSettings()
    if (alive) sync(profileSettingsView(out))
  } catch {
    // Hidden when this user does not read storefront settings or the cell predates it.
  }
}
load()

async function save() {
  if (!canSave.value) return
  saving.value = true
  try {
    const out = await saveStorefrontProfileSettings({
      featured_source: source.value,
      featured_group: source.value === 'item_group' ? group.value.trim() : '',
      checkout_note: note.value.trim(),
    })
    if (!alive) return
    const parsed = profileSettingsView(out)
    if (parsed) sync(parsed)
    toast.success(__('Store settings saved.', null, 'Cuenta'))
  } catch (error) {
    if (!alive) return
    toast.error(
      errorText(error, __('It did not change. Try again.', null, 'Cuenta')),
    )
  } finally {
    saving.value = false
  }
}
</script>
