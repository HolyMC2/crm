<!--
  Supplier names the assistant learned (doco books/alias_proveedores.py): when the owner answers
  «which supplier is this?» on a captured ticket, the printed name is learned as that supplier.
  Each one shows who taught it, in which capture, and the seller's tax id printed with it; the
  owner points it to another supplier or forgets it. The same service backs the bot's
  nombres_de_proveedor / corregir_nombre_proveedor. Shown only on sites with doco.
-->
<template>
  <section
    v-if="names.data"
    class="flex flex-col gap-2 px-2 py-3"
    data-testid="assistant-supplier-names"
  >
    <div class="flex flex-col gap-0.5">
      <div class="text-p-base-medium text-ink-gray-7">
        {{ __('Supplier names it learned') }}
      </div>
      <p class="text-p-sm text-ink-gray-5">
        {{
          __(
            'When you tell the assistant which supplier a ticket is from, it learns the printed name. A tax id printed on the ticket always decides first.',
          )
        }}
      </p>
      <ErrorMessage v-if="error" :message="error" />
    </div>
    <p v-if="!rows.length" class="text-p-sm text-ink-gray-5">
      {{ __('It has not learned any supplier name yet.') }}
    </p>
    <div
      v-for="row in rows"
      :key="row.name"
      class="flex items-center justify-between gap-4 border-t border-outline-gray-1 py-2"
      :data-testid="`supplier-name-${row.name}`"
    >
      <div class="flex min-w-0 flex-col gap-0.5">
        <div class="truncate text-p-base-medium text-ink-gray-8">
          {{ row.alias }}
        </div>
        <div class="text-p-sm text-ink-gray-5">
          {{ origin(row) }}
        </div>
        <div v-if="row.conflict" class="text-p-sm text-ink-amber-8">
          {{ row.conflict }}
        </div>
      </div>
      <div class="flex shrink-0 items-center gap-2">
        <Link
          :model-value="row.supplier"
          doctype="Supplier"
          class="w-48"
          :disabled="!names.data.can_edit || busy === row.name"
          @update:model-value="(value) => change(row, value)"
        />
        <Button
          v-if="names.data.can_edit"
          variant="ghost"
          :title="__('Forget this name')"
          :aria-label="__('Forget this name')"
          :loading="busy === row.name"
          @click="forget(row)"
        >
          <template #icon>
            <span class="lucide-trash-2 size-4" aria-hidden="true" />
          </template>
        </Button>
      </div>
    </div>
  </section>
</template>

<script setup>
import Link from '@/components/Controls/Link.vue'
import { hasApp } from '@/utils/crmCapabilities'
import { Button, ErrorMessage, call, createResource, toast } from 'frappe-ui'
import { computed, ref } from 'vue'

const API = 'doco.docoutils.books.alias_proveedores'

const names = createResource({
  url: `${API}.lista`,
  auto: hasApp('doco'),
})
const rows = computed(() => names.data?.rows || [])
const busy = ref('')
const error = ref('')

function origin(row) {
  const parts = []
  if (row.rfc) parts.push(__('Tax id {0}', [row.rfc]))
  const who = row.taught_by_name || row.taught_by
  if (who && row.taught_in) {
    parts.push(__('taught by {0} in {1}', [who, row.taught_in]))
  } else if (who) {
    parts.push(__('taught by {0}', [who]))
  } else if (row.taught_in) {
    parts.push(__('taught in {0}', [row.taught_in]))
  } else {
    parts.push(__('no record of who taught it'))
  }
  if (row.taught_on) parts.push(String(row.taught_on).slice(0, 10))
  return parts.join(' · ')
}

async function run(row, method, args, done) {
  busy.value = row.name
  error.value = ''
  try {
    await call(`${API}.${method}`, args)
    toast.success(done)
    await names.reload()
  } catch (err) {
    error.value = err?.messages?.[0] || __('Could not save. Try again.')
  } finally {
    busy.value = ''
  }
}

function change(row, supplier) {
  if (!supplier || supplier === row.supplier) return
  run(
    row,
    'cambiar',
    { name: row.name, supplier },
    __('«{0}» is now {1}', [row.alias, supplier]),
  )
}

function forget(row) {
  run(
    row,
    'quitar',
    { name: row.name },
    __('Forgot «{0}»: the next ticket with it asks again', [row.alias]),
  )
}
</script>
