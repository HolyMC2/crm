<!-- «Lectura por línea»: per customer line (WhatsApp, the pages and the shop's
     web chat, which also says whether visitors may send photos and PDF), whether the payment proofs
     customers send are read and whether the customer hears «lo estamos
     verificando» at once, and whether every other photo, document and video
     says what it is; what the shop's apps may propose with each kind of file
     (evidence for an order, a customer's fiscal data); the WhatsApp line whose QR the register
     shows; the bank accounts customers pay into; who reviews the proofs, who
     hears first and the limits. One place for every tenant (doco Ajustes de
     Lectura de Chats): the inbox's settings and Bancos > Transferencias show
     this same block. Each change saves itself. -->
<template>
  <section class="flex flex-col gap-3" data-chat-reading>
    <p v-if="loading && !data" class="text-sm text-ink-gray-6" aria-busy="true">
      Cargando…
    </p>
    <p
      v-else-if="problema && !data"
      role="alert"
      class="text-sm text-ink-red-7"
    >
      {{ problema }}
    </p>
    <template v-else-if="data">
      <h3 v-if="title" class="text-base font-medium text-ink-gray-9">
        {{ title }}
      </h3>
      <p
        v-if="!data.vision"
        class="rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-7"
        data-chat-reading-sin-vision
      >
        Este sistema todavía no lee imágenes. Muelle lo activa por ti.
      </p>
      <ul
        v-if="data.lineas.length"
        class="divide-y divide-outline-gray-1 overflow-hidden rounded-6 bg-surface-gray-1"
        data-chat-reading-lineas
      >
        <li
          v-for="l in data.lineas"
          :key="`${l.provider}|${l.linea}`"
          class="flex flex-col gap-1 px-3 py-2"
          :data-chat-reading-linea="l.linea"
          :data-provider="l.provider"
        >
          <span class="truncate text-base text-ink-gray-9">
            {{ l.nombre }}
            <span class="text-sm text-[var(--muelle-on-surface-variant)]">
              {{ canal(l) }}
            </span>
          </span>
          <!-- The web chat takes photos and PDF only when the shop lets it. -->
          <Switch
            v-if="l.provider === 'Webchat' && l.adjuntos !== undefined"
            :model-value="l.adjuntos"
            label="Clientes pueden mandar fotos y PDF"
            :disabled="!data.puede_cambiar || busy"
            data-chat-reading-adjuntos
            @update:model-value="(v) => saveLine(l, { adjuntos: v })"
          />
          <Switch
            :model-value="l.leer"
            label="Leer comprobantes"
            :disabled="!data.puede_cambiar || busy"
            data-chat-reading-leer
            @update:model-value="(v) => saveLine(l, { leer: v })"
          />
          <!-- Only a line that tells the customer by itself (doco's `avisa`). -->
          <Switch
            v-if="l.leer && l.avisa !== false"
            :model-value="l.acuse_al_instante"
            label="Avisar al cliente al instante"
            :disabled="!data.puede_cambiar || busy"
            data-chat-reading-acuse
            @update:model-value="(v) => saveLine(l, { acuse_al_instante: v })"
          />
          <Switch
            :model-value="l.leer_medios"
            label="Leer fotos y archivos"
            :disabled="!data.puede_cambiar || busy"
            data-chat-reading-medios
            @update:model-value="(v) => saveLine(l, { leer_medios: v })"
          />
        </li>
      </ul>

      <!-- What the shop's apps may do with each kind of file a line reads. -->
      <ul
        v-if="(data.medios || []).length"
        class="divide-y divide-outline-gray-1 overflow-hidden rounded-6 bg-surface-gray-1"
        data-chat-reading-tipos
      >
        <li
          v-for="m in data.medios"
          :key="m.tipo"
          class="px-3 py-1"
          :data-chat-reading-tipo="m.tipo"
        >
          <Switch
            :model-value="m.activo"
            :label="m.etiqueta"
            :description="m.que_hace"
            :disabled="!data.puede_cambiar || busy"
            @update:model-value="(v) => save({ medios: { [m.tipo]: v } })"
          />
        </li>
      </ul>
      <!-- The language each file is described in, for the team and the bot. -->
      <Field
        v-if="(data.idiomas || []).length > 1"
        :model-value="data.idioma || ''"
        type="select"
        label="Idioma de las descripciones"
        :options="data.idiomas"
        :disabled="!data.puede_cambiar || busy"
        data-chat-reading-idioma
        @update:model-value="(v) => save({ idioma: v })"
      />
      <p v-if="!data.lineas.length" class="text-sm text-ink-gray-7">
        Conecta una línea de WhatsApp, una página o el chat de tu tienda en
        línea para leer comprobantes.
      </p>

      <!-- The register's «mándanos tu comprobante» QR: which WhatsApp line. -->
      <Field
        v-if="cajaOpciones.length > 2"
        :model-value="data.linea_caja || ''"
        type="select"
        label="Línea que muestra la caja"
        :options="cajaOpciones"
        :disabled="!data.puede_cambiar || busy"
        data-chat-reading-caja
        @update:model-value="(v) => save({ linea_caja: v })"
      />

      <!-- Where customers' transfers land: what a proof's money reached and
           which sales were charged by transfer. A CLABE already says so. -->
      <div
        v-if="(data.cuentas || []).length"
        class="flex flex-col gap-1.5"
        data-chat-reading-cuentas
      >
        <span class="text-sm text-[var(--muelle-on-surface-variant)]"
          >Cuentas donde te pagan</span
        >
        <ul
          class="divide-y divide-outline-gray-1 overflow-hidden rounded-6 bg-surface-gray-1"
        >
          <li
            v-for="c in data.cuentas"
            :key="c.bank_account"
            class="px-3 py-1"
            :data-chat-reading-cuenta="c.bank_account"
          >
            <Switch
              :model-value="c.recibe"
              :label="c.nombre"
              :description="c.clabe ? 'Recibe por su CLABE' : c.banco"
              :disabled="!data.puede_cambiar || busy || c.clabe"
              data-chat-reading-recibe
              @update:model-value="
                (v) =>
                  save({
                    cuentas: [{ bank_account: c.bank_account, recibe: v }],
                  })
              "
            />
          </li>
        </ul>
      </div>

      <div class="flex flex-col gap-1.5" data-chat-reading-revisan>
        <span class="text-sm text-[var(--muelle-on-surface-variant)]"
          >Quién revisa</span
        >
        <div class="flex flex-wrap gap-2">
          <button
            v-for="role in rolesShown"
            :key="role"
            type="button"
            :class="chipClass(isReviewer(role))"
            :aria-pressed="isReviewer(role)"
            :disabled="
              !data.puede_cambiar || busy || data.siempre.includes(role)
            "
            :data-chat-reading-rol="role"
            @click="toggleRole(role)"
          >
            {{ role }}
          </button>
          <button
            v-if="!showAllRoles && moreRoles"
            type="button"
            :class="chipClass(false)"
            @click="showAllRoles = true"
          >
            +{{ moreRoles }}
          </button>
        </div>
      </div>
      <Segmented
        :model-value="data.aviso_a"
        label="A quién se avisa primero"
        :options="AVISO_A"
        :disabled="!data.puede_cambiar || busy"
        data-chat-reading-aviso
        @update:model-value="(v) => save({ aviso_a: v })"
      />
      <div class="grid grid-cols-2 gap-2">
        <Field
          :model-value="data.limite_diario"
          type="number"
          label="Lecturas al día"
          :disabled="!data.puede_cambiar || busy"
          data-chat-reading-limite
          @change="(e) => save({ limite_diario: Number(e.target.value) })"
        />
        <Field
          :model-value="data.minutos_para_persona"
          type="number"
          label="Minutos para pasar a una persona"
          :disabled="!data.puede_cambiar || busy"
          data-chat-reading-minutos
          @change="
            (e) => save({ minutos_para_persona: Number(e.target.value) })
          "
        />
      </div>
      <p v-if="!data.puede_cambiar" class="text-sm text-ink-gray-7">
        Solo el dueño cambia estos ajustes.
      </p>
      <p v-if="problema" role="alert" class="text-sm text-ink-red-7">
        {{ problema }}
      </p>
    </template>
  </section>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { Field, Segmented, Switch, chipClass } from '@/components/ui'
import { errorText } from '@/utils/errorText'
import { proofsApi } from './proofs'

defineProps({ title: { type: String, default: '' } })

const AVISO_A = [
  { value: 'conversacion', label: 'Quien atiende' },
  { value: 'revisores', label: 'Quien revisa' },
]
const data = ref(null)
const loading = ref(false)
const busy = ref(false)
const problema = ref('')
const showAllRoles = ref(false)

// «Automática» first, then each WhatsApp line that reads proofs.
const cajaOpciones = computed(() => [
  { value: '', label: 'Automática' },
  ...(data.value?.lineas || [])
    .filter((l) => l.provider === 'WhatsApp' && l.leer)
    .map((l) => ({
      value: l.linea,
      label: l.numero ? `${l.nombre} (${l.numero})` : l.nombre,
    })),
])

const reviewers = computed(
  () =>
    new Set([...(data.value?.revisan || []), ...(data.value?.siempre || [])]),
)
const rolesShown = computed(() => {
  const all = data.value?.roles || []
  if (showAllRoles.value) return all
  const picked = all.filter((r) => reviewers.value.has(r))
  return [...picked, ...all.filter((r) => !reviewers.value.has(r)).slice(0, 4)]
})
const moreRoles = computed(
  () => (data.value?.roles || []).length - rolesShown.value.length,
)

function isReviewer(role) {
  return reviewers.value.has(role)
}

function canal(l) {
  return {
    WhatsApp: 'WhatsApp',
    Messenger: 'Facebook',
    Instagram: 'Instagram',
    Webchat: 'Chat de la página',
  }[l.provider]
}

async function load() {
  loading.value = true
  try {
    data.value = await proofsApi('ajustes_lectura')
    problema.value = ''
  } catch (e) {
    problema.value = errorText(e, 'No se pudo guardar. Intenta otra vez.')
  } finally {
    loading.value = false
  }
}

async function save(cambios) {
  busy.value = true
  problema.value = ''
  try {
    data.value = await proofsApi('guardar_ajustes_lectura', { cambios })
  } catch (e) {
    problema.value = errorText(e, 'No se pudo guardar. Intenta otra vez.')
  } finally {
    busy.value = false
  }
}

function saveLine(line, change) {
  return save({
    lineas: [{ provider: line.provider, linea: line.linea, ...change }],
  })
}

function toggleRole(role) {
  const now = new Set(data.value?.revisan || [])
  if (now.has(role)) now.delete(role)
  else now.add(role)
  return save({ revisan: [...now] })
}

onMounted(load)
defineExpose({ reload: load })
</script>
