<!--
  Suppliers the assistant knows by their paper (doco books/paper_memory.py): learned from the
  purchases the shop captured and confirmed, so a ticket without a name on it is booked to its
  supplier. Each row says how many papers taught it and when the last one came, and names another
  supplier of the shop that sends the same one; the bin, twice, makes the assistant forget it.
  The bot answers the same through formatos_de_proveedor. Shown only on sites with doco.
-->
<template>
  <section
    v-if="papers.data && (rows.length || error)"
    class="flex flex-col gap-2 px-2 py-3"
    data-testid="assistant-supplier-papers"
  >
    <div class="text-p-base-medium text-ink-gray-7">
      {{ __('Suppliers it knows by their paper') }}
    </div>
    <ErrorMessage v-if="error" :message="error" />
    <ListGroup v-if="rows.length" tag="ul">
      <li
        v-for="row in rows"
        :key="row.name"
        class="flex min-h-14 items-center gap-3 px-4 py-2"
        :data-testid="`supplier-paper-${row.name}`"
      >
        <div class="min-w-0 flex-1">
          <div class="truncate text-p-base-medium text-ink-gray-8">
            {{ row.supplier_name }}
          </div>
          <div class="text-p-sm text-ink-gray-6">{{ seen(row) }}</div>
          <div v-if="row.twins.length" class="text-p-sm text-ink-amber-8">
            {{ __('{0} sends the same paper', [row.twins.join(', ')]) }}
          </div>
        </div>
        <Button
          v-if="arming === row.name"
          variant="ghost"
          theme="red"
          :label="__('Forget')"
          :loading="busy === row.name"
          @click="forget(row)"
        />
        <Button
          v-else
          variant="ghost"
          :title="__('Forget this paper')"
          :aria-label="__('Forget this paper')"
          @click="arming = row.name"
        >
          <template #icon>
            <span class="lucide-trash-2 size-4" aria-hidden="true" />
          </template>
        </Button>
      </li>
    </ListGroup>
  </section>
</template>

<script setup>
import { ListGroup } from '@/components/ui'
import { hasApp } from '@/utils/crmCapabilities'
import { formatDate } from '@/utils/display'
import { Button, ErrorMessage, call, createResource, toast } from 'frappe-ui'
import { computed, ref } from 'vue'

const API = 'doco.docoutils.books.paper_memory'

const papers = createResource({ url: `${API}.lista`, auto: hasApp('doco') })
const rows = computed(() => papers.data?.rows || [])
const arming = ref('')
const busy = ref('')
const error = ref('')

function seen(row) {
  const count =
    row.papers === 1 ? __('1 paper') : __('{0} papers', [row.papers])
  return row.last
    ? __('{0}, the last on {1}', [count, formatDate(row.last)])
    : count
}

async function forget(row) {
  busy.value = row.name
  error.value = ''
  try {
    await call(`${API}.olvidar`, { name: row.name })
    toast.success(
      __('Forgot the paper of {0}: the next one is asked', [row.supplier_name]),
    )
    await papers.reload()
  } catch (err) {
    error.value = err?.messages?.[0] || __('Could not save. Try again.')
  } finally {
    busy.value = ''
    arming.value = ''
  }
}
</script>
