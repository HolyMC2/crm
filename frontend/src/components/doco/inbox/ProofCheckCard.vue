<!-- A payment proof a customer sent by chat, as a check for one person: what
     it says, what the bank says, whose it is (the person picks the customer
     when the chat did not tell), what of the customer's it may pay or «Saldo
     a favor», and the one tap that books it («Sí, es su pago»), or «No
     coincide» with its reason, or «No es comprobante». The same card sits in
     the thread, the deal's panel and Bancos > Transferencias. -->
<template>
  <article
    v-if="proof"
    class="flex flex-col gap-3 rounded-7 bg-surface-gray-1 p-4"
    :data-proof-card="proof.name"
    :data-estado="proof.estado"
  >
    <header class="flex items-start gap-3">
      <button
        v-if="proof.archivo && !proof.archivo_pdf"
        type="button"
        class="press size-16 flex-none overflow-hidden rounded-5 bg-surface-gray-3"
        aria-label="Ver comprobante"
        title="Ver comprobante"
        data-proof-foto
        @click="openFile"
      >
        <img :src="proof.archivo" alt="" class="size-full object-cover" />
      </button>
      <button
        v-else-if="proof.archivo"
        type="button"
        class="press grid size-16 flex-none place-items-center rounded-5 bg-surface-gray-3 text-xs font-semibold text-ink-gray-7"
        aria-label="Ver comprobante"
        title="Ver comprobante"
        @click="openFile"
      >
        PDF
      </button>
      <div class="min-w-0 flex-1">
        <p class="num text-2xl font-semibold leading-tight text-ink-gray-9">
          {{ amount || 'Sin monto' }}
        </p>
        <p class="truncate text-base text-ink-gray-8" data-proof-cliente>
          {{ proof.cliente?.nombre || clienteSinNombre }}
        </p>
        <p class="truncate text-sm text-[var(--muelle-on-surface-variant)]">
          {{ detalle }}
        </p>
      </div>
      <StatusChip :label="estado.label" :tone="estado.tone" data-proof-estado />
    </header>

    <div class="flex flex-wrap items-center gap-2">
      <StatusChip :label="banco.label" :tone="banco.tone" data-proof-banco />
      <StatusChip
        v-if="proof.backfill"
        label="Leído después"
        tone="neutral"
        data-proof-backfill
      />
      <StatusChip
        v-if="proof.cliente_avisado"
        :label="avisadoTexto"
        tone="info"
        data-proof-avisado
      />
    </div>
    <p
      v-for="aviso in proof.avisos"
      :key="aviso"
      class="text-sm text-ink-amber-7"
    >
      {{ aviso }}
    </p>

    <!-- Decided: what it paid and who decided. -->
    <p
      v-if="!proof.puede_decidir && proof.estado !== 'Por revisar'"
      class="text-sm text-ink-gray-8"
      data-proof-decidido
    >
      {{ decididoTexto }}
    </p>
    <!-- Applied by the owner's rule: undone in place while it can be. -->
    <template v-if="proof.regla?.puede_deshacer">
      <Button
        v-if="!deshaciendo"
        label="Deshacer"
        data-proof-deshacer
        @click="deshaciendo = true"
      />
      <Button
        v-else
        theme="red"
        :label="`Deshacer ${amount}`"
        :loading="busy"
        data-proof-deshacer-si
        @click="deshacer"
      />
    </template>

    <template v-if="proof.puede_decidir">
      <!-- Misread amount or date: fixed in place. -->
      <div
        v-if="corrigiendo"
        class="grid grid-cols-2 gap-2"
        data-proof-corregir
      >
        <Field
          v-model="fix.monto"
          type="money"
          label="Monto"
          :currency="proof.moneda"
        />
        <Field v-model="fix.fecha" type="date" label="Fecha del pago" />
        <div class="col-span-2 flex gap-2">
          <Button
            class="flex-1"
            label="Cancelar"
            @click="corrigiendo = false"
          />
          <Button
            class="flex-1"
            label="Guardar corrección"
            :loading="busy"
            data-proof-guardar-correccion
            @click="corregir"
          />
        </div>
      </div>
      <!-- Whose payment: the chat's customer, or the one the person picks. -->
      <div
        v-else-if="eligiendoCliente"
        class="flex flex-col gap-2"
        data-proof-buscar-cliente
      >
        <CustomerLink
          :model-value="proof.cliente?.customer || ''"
          doctype="Customer"
          label="Cliente"
          required
          @update:model-value="pickCustomer"
        />
        <Button label="Cancelar" @click="eligiendoCliente = false" />
      </div>
      <div v-else class="flex flex-wrap gap-1">
        <button
          type="button"
          class="press rounded-full px-3 py-1.5 text-sm text-ink-gray-8 state-layer"
          data-proof-abrir-corregir
          @click="startFix"
        >
          <span class="lucide-pencil mr-1 inline-block size-3.5 align-[-2px]" />
          Corregir monto o fecha
        </button>
        <button
          type="button"
          class="press rounded-full px-3 py-1.5 text-sm text-ink-gray-8 state-layer"
          data-proof-cambiar-cliente
          @click="eligiendoCliente = true"
        >
          <span
            class="lucide-user-round mr-1 inline-block size-3.5 align-[-2px]"
          />
          {{ proof.cliente?.customer ? 'Es de otro cliente' : '¿De quién es?' }}
        </button>
      </div>

      <p
        v-if="!(proof.candidatos || []).length"
        class="text-sm text-ink-gray-7"
        data-proof-sin-candidatos
      >
        {{
          proof.cliente?.customer
            ? 'Este cliente no tiene saldos abiertos.'
            : 'Elige de qué cliente es para ver lo que debe.'
        }}
      </p>
      <!-- What it pays: the customer's balances, best first, then «Saldo a
           favor» (only when picked). -->
      <ul
        v-if="opciones.length"
        class="divide-y divide-outline-gray-1 overflow-hidden rounded-6 bg-surface-base"
        role="radiogroup"
        aria-label="Qué paga"
        data-proof-candidatos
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
            :data-proof-candidato="c.name"
            :data-proof-como="c.como"
            @click="elegido = c.key"
          >
            <span class="min-w-0 flex-1">
              <span class="block truncate text-base">{{
                c.label || c.name
              }}</span>
              <span class="block truncate text-sm">{{ c.texto }}</span>
            </span>
            <span class="num flex-none text-base">{{ c.debeTexto }}</span>
          </button>
        </li>
      </ul>

      <Field
        v-if="necesitaCuenta"
        v-model="cuenta"
        type="select"
        label="Cuenta donde llegó"
        :options="cuentaOpciones"
        data-proof-cuenta
      />
      <Field
        v-model="confirmacion"
        type="textarea"
        label="Mensaje al cliente"
        data-proof-confirmacion
      />

      <div v-if="rechazando" class="flex flex-col gap-2" data-proof-rechazo>
        <div
          class="flex flex-wrap gap-2"
          role="radiogroup"
          aria-label="Por qué"
        >
          <button
            v-for="m in MOTIVOS"
            :key="m.value"
            type="button"
            role="radio"
            :class="chipClass(motivo === m.value)"
            :aria-checked="motivo === m.value"
            :data-proof-motivo="m.value"
            @click="pickMotivo(m.value)"
          >
            {{ m.label }}
          </button>
        </div>
        <Field
          v-model="rechazoTexto"
          type="textarea"
          label="Mensaje al cliente"
        />
        <div class="flex gap-2">
          <Button class="flex-1" label="Cancelar" @click="rechazando = false" />
          <Button
            class="flex-1"
            label="No coincide"
            :disabled="!motivo"
            :loading="busy"
            data-proof-no-confirmar
            @click="decidir('no')"
          />
        </div>
      </div>
      <div v-else class="flex flex-col gap-2">
        <Button
          variant="solid"
          class="min-h-12"
          :label="siLabel(proof, actual)"
          :disabled="!puedeSi"
          :loading="busy"
          data-proof-si
          @click="decidir('si')"
        />
        <p v-if="!puedeSi" class="text-sm text-ink-gray-7">{{ porQueNo }}</p>
        <div class="flex gap-2">
          <Button
            class="flex-1"
            label="No coincide"
            data-proof-no
            @click="rechazando = true"
          />
          <Button
            class="flex-1"
            label="No es comprobante"
            variant="ghost"
            :loading="busy"
            data-proof-no-es
            @click="decidir('no_es')"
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
import { Field, StatusChip, chipClass } from '@/components/ui'
import { formatDate, formatMoney } from '@/utils/display'
import { errorText } from '@/utils/errorText'
import {
  MOTIVOS,
  bancoDe,
  candidatoKey,
  candidatoTexto,
  estadoDe,
  pideCuenta,
  preseleccion,
  proofMoney,
  proofsApi,
  saldoAFavor,
  siLabel,
} from './proofs'

// The customer search (with «Crear cliente»), loaded when the person opens it.
const CustomerLink = defineAsyncComponent(
  () => import('@/components/ajustes/AjustesLink.vue'),
)

const props = defineProps({
  proof: { type: Object, default: null },
})
const emit = defineEmits(['update:proof', 'decidido'])

const elegido = ref('')
const cuenta = ref('')
const confirmacion = ref('')
const rechazando = ref(false)
const motivo = ref('')
const rechazoTexto = ref('')
const corrigiendo = ref(false)
const eligiendoCliente = ref(false)
const fix = ref({ monto: '', fecha: '' })
const busy = ref(false)
const problema = ref('')
const deshaciendo = ref(false)

watch(
  () => props.proof?.name,
  () => {
    elegido.value = preseleccion(props.proof)
    confirmacion.value = props.proof?.texto_confirmacion || ''
    cuenta.value = ''
    rechazando.value = false
    motivo.value = ''
    problema.value = ''
    eligiendoCliente.value = false
  },
  { immediate: true },
)

const estado = computed(() => estadoDe(props.proof?.estado))
const banco = computed(() => bancoDe(props.proof?.banco?.estado))
const amount = computed(() => proofMoney(props.proof))
const clienteSinNombre = computed(() =>
  props.proof?.telefono
    ? `Cliente sin identificar (${props.proof.telefono})`
    : 'Cliente sin identificar',
)
const detalle = computed(() =>
  [
    props.proof?.banco_emisor,
    props.proof?.fecha ? formatDate(props.proof.fecha) : '',
    props.proof?.hora,
  ]
    .filter(Boolean)
    .join(', '),
)
const avisadoTexto = computed(
  () =>
    ({
      acuse: 'Ya se le avisó',
      confirmacion: 'Ya se le confirmó',
      rechazo: 'Ya se le explicó',
    })[props.proof?.cliente_avisado] || '',
)
const decididoTexto = computed(() => {
  const p = props.proof || {}
  if (p.estado === 'Confirmado' && p.regla)
    return `Lo apliqué solo${p.destino ? ` a ${p.destino.name}` : ''} con la regla «${p.regla.nombre}».`
  const quien = p.revisado_por || (p.decision === 'caja' ? 'La caja' : '')
  if (p.estado === 'Confirmado')
    return [quien, p.destino ? `pagó ${p.destino.name}` : 'lo confirmó']
      .filter(Boolean)
      .join(' ')
  if (p.estado === 'Duplicado')
    return p.duplicado_de
      ? `Ya se registró con ${p.duplicado_de}.`
      : p.motivo_texto || 'Ya se había mandado.'
  if (p.estado === 'No coincide') return p.motivo_texto || 'No coincide.'
  return ''
})

const opciones = computed(() =>
  [...(props.proof?.candidatos || []), saldoAFavor(props.proof)]
    .filter(Boolean)
    .map((c) => ({
      ...c,
      key: candidatoKey(c),
      texto: candidatoTexto(c),
      debeTexto: c.debe ? formatMoney(c.debe, c.moneda || undefined) : '',
    })),
)
const actual = computed(() =>
  opciones.value.find((c) => c.key === elegido.value),
)
const necesitaCuenta = computed(() => pideCuenta(props.proof, actual.value))
const cuentaOpciones = computed(() => [
  { value: '', label: 'Elige la cuenta' },
  ...(props.proof?.cuentas || []).map((c) => ({
    value: c.name,
    label: c.account_name || c.name,
  })),
])
const puedeSi = computed(
  () =>
    Boolean(props.proof?.monto) &&
    Boolean(actual.value) &&
    (!necesitaCuenta.value || Boolean(cuenta.value)),
)
const porQueNo = computed(() =>
  !props.proof?.monto
    ? 'Escribe el monto con «Corregir monto o fecha».'
    : !actual.value
      ? 'Elige qué paga el comprobante.'
      : 'Elige la cuenta donde llegó.',
)

function pickMotivo(value) {
  motivo.value = value
  rechazoTexto.value = props.proof?.textos_rechazo?.[value] || ''
}

function startFix() {
  fix.value = {
    monto: props.proof?.monto || '',
    fecha: props.proof?.fecha || '',
  }
  corrigiendo.value = true
}

function openFile() {
  if (props.proof?.archivo) window.open(props.proof.archivo, '_blank')
}

async function run(method, args) {
  busy.value = true
  problema.value = ''
  try {
    const next = await proofsApi(method, { name: props.proof.name, ...args })
    emit('update:proof', next)
    return next
  } catch (e) {
    problema.value = errorText(e, 'No se pudo. Intenta otra vez.')
    return null
  } finally {
    busy.value = false
  }
}

// The rule's booking undone (doco depositos): the proof waits for a person again.
async function deshacer() {
  busy.value = true
  problema.value = ''
  try {
    const { depositosApi } = await import('@/components/dinero/depositos')
    await depositosApi('deshacer', { name: props.proof.regla.deposito })
    const next = await proofsApi('ver', { name: props.proof.name })
    deshaciendo.value = false
    emit('update:proof', next)
    emit('decidido', next)
  } catch (e) {
    problema.value = errorText(e, 'No se pudo deshacer. Intenta otra vez.')
  } finally {
    busy.value = false
  }
}

async function corregir() {
  if (await run('corregir', fix.value)) corrigiendo.value = false
}

// Another customer: what they owe is listed again.
async function pickCustomer(customer) {
  if (!customer || customer === props.proof?.cliente?.customer) {
    eligiendoCliente.value = false
    return
  }
  const next = await run('corregir', { customer })
  if (next) {
    eligiendoCliente.value = false
    elegido.value = preseleccion(next)
  }
}

async function decidir(accion) {
  const c = actual.value
  const args =
    accion === 'si'
      ? {
          accion,
          doctype: c?.doctype,
          docname: c?.name,
          como: c?.como,
          bank_account: necesitaCuenta.value ? cuenta.value : undefined,
          texto: confirmacion.value,
        }
      : accion === 'no'
        ? { accion, motivo: motivo.value, texto: rechazoTexto.value }
        : { accion }
  const next = await run('decidir', args)
  if (next) emit('decidido', next)
}
</script>
