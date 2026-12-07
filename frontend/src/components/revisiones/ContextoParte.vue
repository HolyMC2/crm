<template>
  <section
    class="rounded-6 bg-surface-gray-1 p-3"
    :aria-label="
      __('Context of {0}', [contexto?.nombre || party], 'Revisiones')
    "
    data-contexto-parte
  >
    <p
      v-if="loading && !contexto"
      class="text-sm text-ink-gray-6"
      role="status"
    >
      {{ __('Loading…') }}
    </p>
    <p v-else-if="problem" role="alert" class="text-sm text-ink-red-7">
      {{ problem }}
    </p>
    <template v-else-if="contexto">
      <div class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <p class="min-w-0 flex-1 truncate text-base-medium text-ink-gray-9">
          {{ contexto.nombre }}
        </p>
        <span
          v-for="(saldo, i) in saldos"
          :key="i"
          class="num rounded-4 bg-surface-gray-3 px-1.5 py-0.5 text-sm text-ink-gray-8"
          data-contexto-saldo
          >{{
            contexto.party_type === 'Supplier'
              ? __('You owe {0}', [saldo], 'Revisiones')
              : __('Owes {0}', [saldo], 'Revisiones')
          }}</span
        >
      </div>
      <ul v-if="rows.length" class="mt-2 divide-y divide-outline-gray-1">
        <li v-for="row in rows" :key="row.key">
          <component
            :is="destino(row)?.to ? 'router-link' : 'a'"
            v-bind="
              destino(row)?.to ? { to: destino(row).to } : { href: row.url }
            "
            class="state-layer flex min-h-11 items-center gap-3 rounded-4 px-1 py-1.5"
            :data-contexto-fila="row.seccion"
          >
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm text-ink-gray-9">{{
                row.label
              }}</span>
              <span
                v-if="row.detalle || row.fechaTexto"
                class="block truncate text-xs text-ink-gray-6"
                >{{
                  [row.detalle, row.fechaTexto].filter(Boolean).join(', ')
                }}</span
              >
            </span>
            <span
              v-if="row.montoTexto"
              class="num shrink-0 text-sm text-ink-gray-9"
              >{{ row.montoTexto }}</span
            >
          </component>
        </li>
      </ul>
      <p v-else class="mt-1 text-sm text-ink-gray-6">
        {{
          __(
            'Nothing open and no recent payments with {0}.',
            [contexto.nombre],
            'Revisiones',
          )
        }}
      </p>
    </template>
  </section>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { contextoApi, destino, filas, saldosTexto } from './contexto'

// The context of a review card's customer or supplier (doco revisiones):
// open documents, balances, recent payments and conversations, read once
// when the card opens.
const props = defineProps({
  partyType: { type: String, required: true },
  party: { type: String, required: true },
  company: { type: String, default: '' },
})

const contexto = ref(null)
const loading = ref(false)
const problem = ref('')
const rows = computed(() => filas(contexto.value))
const saldos = computed(() => saldosTexto(contexto.value))

async function load() {
  loading.value = true
  problem.value = ''
  try {
    contexto.value = await contextoApi({
      party_type: props.partyType,
      party: props.party,
      company: props.company,
    })
  } catch (error) {
    contexto.value = null
    problem.value =
      error?.messages?.[0] ||
      __('We could not read this context.', null, 'Revisiones')
  } finally {
    loading.value = false
  }
}

onMounted(load)
watch(() => [props.partyType, props.party, props.company], load)
</script>
