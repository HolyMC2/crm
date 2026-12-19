<!-- «¿De quién es este depósito?»: a deposit the bank brought that nothing
     explained, what the bank says about it, what it may pay (best first) and
     the one tap that books it, or «No es de un cliente». A decided deposit
     says what it paid and who decided (or which rule), with «Deshacer» while
     it can be undone. A tap answers on the card at once and its write waits
     in the page's queue: «Guardando» until the books answer, «Deshaciendo»
     for an undo (a stamped payment is cancelled at the PAC). -->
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
        :label="pendiente ? pendiente.chip : estado.label"
        :tone="pendiente ? 'neutral' : estado.tone"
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

    <template v-if="pendiente || !deposito.puede_decidir">
      <p class="text-sm text-ink-gray-8" data-deposito-decidido>
        {{ pendiente ? pendiente.texto : decididoTexto(deposito) }}
      </p>
      <template v-if="!pendiente && deposito.puede_deshacer">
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
          data-deposito-deshacer-si
          @click="deshacer()"
        />
      </template>
      <Button
        v-if="
          !pendiente && deposito.comprobante && deposito.estado === 'Aplicado'
        "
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
            data-deposito-no-es
            @click="noEs()"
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
import { useTapWrites } from '@/composables/useTapWrites'
import { formatDate, formatMoney } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import { booksSaidNo } from './porExplicar'
import {
  decididoTexto,
  depositosApi,
  eleccionTexto,
  estadoDe,
  opcion,
  preseleccion,
} from './depositos'

const CustomerLink = defineAsyncComponent(
  () => import('@/components/ajustes/AjustesLink.vue'),
)

const props = defineProps({
  deposito: { type: Object, default: null },
  /** The page's write queue (useTapWrites): its read follows a run of taps. */
  writes: { type: Object, default: null },
})
const emit = defineEmits(['update:deposito', 'comprobante'])

const writes = props.writes || useTapWrites()
const elegido = ref('')
const aFavor = ref(false)
const cliente = ref('')
const confirmandoDeshacer = ref(false)
// {chip, texto} while a decision or an undo saves
const pendiente = ref(null)
const problema = ref('')

// Another deposit or another state starts the card over; the same one read
// again (the page's read after a run of taps) keeps the pick and a refusal.
watch(
  () => `${props.deposito?.name}|${props.deposito?.estado}`,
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
// The name the line says for a balance in favour: the deposit's own customer
// has it already; another one takes the title the search box shows, from the
// same cache, so nothing more is asked.
const clienteNombre = ref('')
watch(
  cliente,
  async (value) => {
    const suyo = props.deposito?.cliente
    if (!value || value === suyo?.customer) {
      clienteNombre.value = suyo?.nombre || ''
      return
    }
    clienteNombre.value = ''
    const { loadLinkTitle } = await import('@/components/ajustes/ajustes')
    const title = await loadLinkTitle('Customer', value)
    if (cliente.value === value) clienteNombre.value = title
  },
  { immediate: true },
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

// The card answers at the tap; the write waits its turn in the queue. With no
// answer the deposit is read again first: the books may have kept it.
function run(method, args, paint) {
  const { name, estado: antes } = props.deposito
  problema.value = ''
  pendiente.value = paint
  return writes.run(async () => {
    try {
      const next = await depositosApi(method, { name, ...args })
      emit('update:deposito', next)
      return next
    } catch (e) {
      const leido = booksSaidNo(e)
        ? null
        : await depositosApi('ver', { name }).catch(() => null)
      if (leido && leido.estado !== antes) {
        emit('update:deposito', leido)
        return leido
      }
      problema.value = errorText(e, 'No se pudo. Intenta otra vez.')
      return null
    } finally {
      pendiente.value = null
    }
  })
}

async function aplicar(saldoAFavor) {
  const c = actual.value
  const args = saldoAFavor
    ? { doctype: 'Customer', docname: cliente.value, como: 'saldo_a_favor' }
    : { doctype: c?.doctype, docname: c?.name, como: c?.como }
  const texto = eleccionTexto({
    como: args.como,
    titulo: c?.titulo,
    cliente: clienteNombre.value || cliente.value,
  })
  const next = await run('aplicar', args, { chip: 'Guardando', texto })
  if (next?.comprobante && args.como === 'comprobante')
    emit('comprobante', next.comprobante)
}

function noEs() {
  run(
    'no_es',
    {},
    { chip: 'Guardando', texto: eleccionTexto({ como: 'no_es' }) },
  )
}

function deshacer() {
  confirmandoDeshacer.value = false
  run(
    'deshacer',
    {},
    { chip: 'Deshaciendo', texto: decididoTexto(props.deposito) },
  )
}
</script>
