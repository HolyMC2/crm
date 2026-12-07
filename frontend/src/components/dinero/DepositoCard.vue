<!-- «¿De quién es este depósito?»: a deposit the bank brought that nothing
     explained, what the bank says about it, what it may pay (best first) and
     the one tap that books it, or «No es de un cliente». A decided deposit
     says what it paid and who decided (or which rule), with «Deshacer» while
     it can be undone. -->
<template>
  <article
    v-if="deposito"
    class="flex flex-col gap-3 rounded-7 bg-surface-gray-1 p-4"
    :data-deposito-card="deposito.name"
    :data-estado="deposito.estado"
  >
    <header class="flex items-start gap-3">
      <div class="min-w-0 flex-1">
        <p class="num text-2xl font-semibold leading-tight text-ink-gray-9">
          {{ amount }}
        </p>
        <p class="break-words text-base text-ink-gray-8" data-deposito-quien>
          {{ quien }}
        </p>
        <p class="truncate text-sm text-[var(--muelle-on-surface-variant)]">
          {{ detalle }}
        </p>
      </div>
      <StatusChip
        :label="estado.label"
        :tone="estado.tone"
        data-deposito-estado
      />
    </header>

    <p
      v-if="deposito.descripcion"
      class="break-words text-sm text-ink-gray-7"
      data-deposito-descripcion
    >
      {{ deposito.descripcion }}
    </p>
    <p
      v-if="deposito.alerta"
      role="alert"
      class="text-sm text-ink-amber-7"
      data-deposito-alerta
    >
      {{ deposito.alerta }}
    </p>

    <template v-if="!deposito.puede_decidir">
      <p class="text-sm text-ink-gray-8" data-deposito-decidido>
        {{ decididoTexto(deposito) }}
      </p>
      <template v-if="deposito.puede_deshacer">
        <Button
          v-if="!confirmandoDeshacer"
          label="Deshacer"
          data-deposito-deshacer
          @click="confirmandoDeshacer = true"
        />
        <Button
          v-else
          theme="red"
          :label="`Deshacer ${amount}`"
          :loading="busy"
          data-deposito-deshacer-si
          @click="run('deshacer')"
        />
      </template>
      <Button
        v-if="deposito.comprobante && deposito.estado === 'Aplicado'"
        label="Abrir el comprobante"
        data-deposito-abrir-comprobante
        @click="emit('comprobante', deposito.comprobante)"
      />
    </template>

    <template v-else>
      <ul
        v-if="opciones.length"
        class="divide-y divide-outline-gray-1 overflow-hidden rounded-6 bg-surface-base"
        role="radiogroup"
        aria-label="Qué paga"
        data-deposito-candidatos
      >
        <li v-for="c in opciones" :key="c.key">
          <button
            type="button"
            role="radio"
            class="state-layer flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left"
            :class="
              elegido === c.key
                ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                : ''
            "
            :aria-checked="elegido === c.key"
            :data-deposito-candidato="c.name"
            :data-deposito-como="c.como"
            @click="elegido = c.key"
          >
            <span class="min-w-0 flex-1">
              <span class="block truncate text-base">{{ c.titulo }}</span>
              <span class="block truncate text-sm">{{ c.texto }}</span>
            </span>
            <span class="num flex-none text-base">{{ c.debeTexto }}</span>
          </button>
        </li>
      </ul>
      <p v-else class="text-sm text-ink-gray-7" data-deposito-sin-candidatos>
        Nada espera exactamente este monto.
      </p>

      <div v-if="aFavor" class="flex flex-col gap-2" data-deposito-a-favor>
        <CustomerLink
          :model-value="cliente"
          doctype="Customer"
          label="Cliente"
          required
          @update:model-value="(v) => (cliente = v || '')"
        />
        <div class="flex gap-2">
          <Button class="flex-1" label="Cancelar" @click="aFavor = false" />
          <Button
            class="flex-1"
            variant="solid"
            label="Dejarlo a su favor"
            :disabled="!cliente"
            :loading="busy"
            data-deposito-a-favor-si
            @click="aplicar(true)"
          />
        </div>
      </div>
      <div v-else class="flex flex-col gap-2">
        <Button
          variant="solid"
          class="min-h-12"
          :label="siLabel"
          :disabled="!actual"
          :loading="busy"
          data-deposito-si
          @click="aplicar(false)"
        />
        <p v-if="!actual" class="text-sm text-ink-gray-7">
          Elige qué paga el depósito.
        </p>
        <div class="flex gap-2">
          <Button
            class="flex-1"
            label="Saldo a favor de…"
            data-deposito-a-favor-abrir
            @click="aFavor = true"
          />
          <Button
            class="flex-1"
            variant="ghost"
            label="No es de un cliente"
            :loading="busy"
            data-deposito-no-es
            @click="run('no_es')"
          />
        </div>
      </div>
    </template>

    <p v-if="problema" role="alert" class="text-sm text-ink-red-7">
      {{ problema }}
    </p>
  </article>
</template>

<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { Button } from 'frappe-ui'
import { StatusChip } from '@/components/ui'
import { formatDate, formatMoney } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import {
  decididoTexto,
  depositosApi,
  estadoDe,
  opcion,
  preseleccion,
} from './depositos'

const CustomerLink = defineAsyncComponent(
  () => import('@/components/ajustes/AjustesLink.vue'),
)

const props = defineProps({
  deposito: { type: Object, default: null },
})
const emit = defineEmits(['update:deposito', 'decidido', 'comprobante'])

const elegido = ref('')
const aFavor = ref(false)
const cliente = ref('')
const confirmandoDeshacer = ref(false)
const busy = ref(false)
const problema = ref('')

watch(
  () => [props.deposito?.name, props.deposito?.estado],
  () => {
    elegido.value = preseleccion(props.deposito)
    aFavor.value = false
    cliente.value = props.deposito?.cliente?.customer || ''
    confirmandoDeshacer.value = false
    problema.value = ''
  },
  { immediate: true },
)

const estado = computed(() => estadoDe(props.deposito?.estado))
const amount = computed(() =>
  formatMoney(props.deposito?.monto, props.deposito?.moneda || undefined),
)
const quien = computed(
  () =>
    props.deposito?.cliente?.nombre ||
    props.deposito?.ordenante ||
    'El banco no dice quién lo mandó',
)
const detalle = computed(() =>
  [
    props.deposito?.banco,
    props.deposito?.fecha ? formatDate(props.deposito.fecha) : '',
    props.deposito?.aviso ? 'aviso del banco' : '',
  ]
    .filter(Boolean)
    .join(', '),
)
const opciones = computed(() => (props.deposito?.candidatos || []).map(opcion))
const actual = computed(() =>
  opciones.value.find((c) => c.key === elegido.value),
)
const siLabel = computed(() =>
  actual.value?.como === 'comprobante'
    ? 'Es de este comprobante'
    : actual.value?.como === 'transferencia'
      ? 'Es esta transferencia'
      : 'Es su pago',
)

async function run(method, args = {}) {
  busy.value = true
  problema.value = ''
  try {
    const next = await depositosApi(method, {
      name: props.deposito.name,
      ...args,
    })
    emit('update:deposito', next)
    emit('decidido', next)
    return next
  } catch (e) {
    problema.value = errorText(e, 'No se pudo. Intenta otra vez.')
    return null
  } finally {
    busy.value = false
  }
}

async function aplicar(saldoAFavor) {
  const c = actual.value
  const args = saldoAFavor
    ? { doctype: 'Customer', docname: cliente.value, como: 'saldo_a_favor' }
    : { doctype: c?.doctype, docname: c?.name, como: c?.como }
  const next = await run('aplicar', args)
  if (next?.comprobante && args.como === 'comprobante')
    emit('comprobante', next.comprobante)
}
</script>
