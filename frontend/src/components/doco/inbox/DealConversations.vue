<template>
  <!-- compact: a line above the deal's thread (it wraps when a deal has several
       conversations); the thread is the primary surface, so it stays out of the
       way while loading, empty or failed -->
  <nav
    v-if="compact"
    v-show="items.length"
    class="flex min-w-0 flex-wrap items-center gap-2 text-xs"
    :aria-label="__('Conversaciones vinculadas')"
  >
    <span class="hidden flex-none text-ink-gray-5 sm:inline"
      >{{ __('Conversaciones') }}:</span
    >
    <component
      :is="item.name ? RouterLink : 'button'"
      v-for="item in items"
      :key="itemKey(item)"
      v-bind="
        item.name
          ? { to: conversationRoute(item.name) }
          : { type: 'button', disabled: opening === itemKey(item) }
      "
      :title="`${item.provider} · ${__('Cuenta')} ${item.account_id}`"
      class="flex-none whitespace-nowrap rounded-4 border border-outline-gray-2 px-2 py-0.5 text-xs text-ink-gray-7 hover:bg-surface-gray-2 disabled:opacity-60"
      @click="item.name ? null : open(item)"
    >
      {{ item.provider }} · {{ item.display_name || item.peer_id }}
      {{ opening === itemKey(item) ? __('Abriendo…') : '→' }}
    </component>
    <span v-if="error" role="alert" class="flex-none text-ink-red-7">{{
      error
    }}</span>
  </nav>
  <section
    v-else
    class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5"
    aria-label="Conversaciones vinculadas"
  >
    <div>
      <h2 class="text-base font-semibold">
        {{ __('Conversaciones vinculadas') }}
      </h2>
      <p v-if="items.length" class="mt-1 text-sm text-ink-gray-5">
        {{
          __(
            'Abre una conversación para ver su historial y responder desde su cuenta.',
          )
        }}
      </p>
    </div>
    <p v-if="error" role="alert" class="text-sm text-ink-red-7">{{ error }}</p>
    <p v-if="loading" role="status" class="text-sm text-ink-gray-5">
      {{ __('Cargando conversaciones…') }}
    </p>
    <ul v-if="items.length" class="flex flex-col gap-2">
      <li v-for="item in items" :key="itemKey(item)">
        <component
          :is="item.name ? RouterLink : 'button'"
          v-bind="
            item.name
              ? { to: conversationRoute(item.name) }
              : { type: 'button', disabled: opening === itemKey(item) }
          "
          class="flex w-full items-center justify-between gap-3 rounded-6 border border-outline-gray-2 p-3 text-left hover:bg-surface-gray-2 disabled:opacity-60"
          @click="item.name ? null : open(item)"
        >
          <span class="min-w-0">
            <span class="block truncate text-sm font-medium text-ink-gray-9">{{
              item.display_name || item.peer_id
            }}</span>
            <span class="block text-xs text-ink-gray-5">
              {{ item.provider }} · {{ __('Cuenta') }} {{ item.account_id }}
              <template v-if="item.last_message_at">
                · {{ age(item.last_message_at) }}</template
              >
            </span>
            <span
              v-if="item.preview"
              class="mt-1 block truncate text-sm text-ink-gray-7"
              >{{ item.preview }}</span
            >
          </span>
          <span class="shrink-0 text-sm text-ink-gray-5">
            {{
              item.name
                ? __(item.control_state)
                : opening === itemKey(item)
                  ? __('Abriendo…')
                  : __('Abrir historial')
            }}
            →
          </span>
        </component>
      </li>
    </ul>
    <p v-else-if="!loading && !error" class="text-sm text-ink-gray-5">
      {{ __('Este trato todavía no tiene conversaciones.') }}
    </p>
    <button
      v-if="error || cursor"
      type="button"
      class="self-start text-sm underline"
      :disabled="loading"
      @click="load"
    >
      {{ error ? __('Reintentar') : __('Cargar más') }}
    </button>
    <RouterLink
      :to="{ name: 'Inbox', query: { workspace: 'conversations' } }"
      class="self-start text-sm font-medium text-ink-green-7 underline"
      >{{ __('Abrir conversaciones') }}</RouterLink
    >
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import { relativeAge } from '@/utils/reviewCardFormat'
import { afterThread } from '@/utils/threadGate'
import { pageRead } from '@/utils/recordPage'

// Rows come from conversation_threads.list_for_reference: a materialized
// conversation (name set) opens directly; a thread only implied by the record's
// messages (name null) is materialized here through the explicit open, exactly
// like a legacy row in the conversation queue.
const props = defineProps({
  doctype: { type: String, required: true },
  name: { type: String, required: true },
  compact: Boolean,
})
// `shown`: how many there are to open, so its bar takes room only then.
const emit = defineEmits(['shown'])
const router = useRouter()
const items = ref([]),
  cursor = ref(null),
  // loading from mount: the first read waits for the thread (utils/threadGate)
  loading = ref(true),
  error = ref(''),
  opening = ref('')

const itemKey = (item) =>
  item.name || `${item.provider}:${item.account_id}:${item.peer_id}`
const conversationRoute = (name) => ({
  name: 'Inbox',
  query: { workspace: 'conversations', conversation: name },
})
const age = (ts) => relativeAge(ts, Date.now(), { now: __('ahora') })

let inFlight = false
async function load() {
  if (inFlight) return
  inFlight = true
  loading.value = true
  error.value = ''
  try {
    const method = 'crm.api.conversation_threads.list_for_reference'
    const args = {
      doctype: props.doctype,
      name: props.name,
      cursor: cursor.value,
    }
    // Deal 360's page read carries the first page (utils/recordPage).
    const hit = await pageRead(method, args)
    const result = hit ? hit.data : await call(method, args)
    items.value.push(...result.items)
    cursor.value = result.next_cursor
    emit('shown', items.value.length)
  } catch {
    error.value = __(
      'No se pudieron cargar las conversaciones. Reintenta o revisa tu acceso a la cuenta.',
    )
  } finally {
    inFlight = false
    loading.value = false
  }
}

async function open(item) {
  if (opening.value) return
  opening.value = itemKey(item)
  error.value = ''
  try {
    const doc = await call('crm.api.conversation_threads.open_thread', {
      provider: item.provider,
      account_id: item.account_id,
      peer_id: item.peer_id,
    })
    await router.push(conversationRoute(doc.name))
  } catch {
    error.value = __(
      'No se pudo abrir la conversación. Reintenta o revisa tu acceso a la cuenta.',
    )
  } finally {
    opening.value = ''
  }
}
// The phone's ⋮ opens the record's conversation without a line over the thread.
function show() {
  const [item] = items.value
  if (!item) return
  if (item.name) router.push(conversationRoute(item.name))
  else open(item)
}
defineExpose({ show })
onMounted(() => afterThread(load)) // after the conversation's messages (utils/threadGate)
</script>
