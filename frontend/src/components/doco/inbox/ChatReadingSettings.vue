<!-- «Comprobantes por chat»: per customer line, whether the pictures and
     documents customers send are read and whether the customer hears «lo
     estamos verificando» at once; who reviews the proofs, who hears first and
     the limits. One place for every tenant (doco Ajustes de Lectura de
     Chats): the inbox's settings and Bancos > Transferencias show this same
     block. Each change saves itself. -->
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
          <Switch
            :model-value="l.leer"
            label="Leer comprobantes"
            :disabled="!data.puede_cambiar || busy"
            data-chat-reading-leer
            @update:model-value="(v) => saveLine(l, { leer: v })"
          />
          <Switch
            v-if="l.leer"
            :model-value="l.acuse_al_instante"
            label="Avisar al cliente al instante"
            :disabled="!data.puede_cambiar || busy"
            data-chat-reading-acuse
            @update:model-value="(v) => saveLine(l, { acuse_al_instante: v })"
          />
        </li>
      </ul>
      <p v-else class="text-sm text-ink-gray-7">
        Conecta una línea de WhatsApp o una página para leer comprobantes.
      </p>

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
  }[l.provider]
}

function errorText(e) {
  return (
    String(e?.messages?.[0] || e?.message || '').replace(/<[^>]+>/g, '') ||
    'No se pudo guardar. Intenta otra vez.'
  )
}

async function load() {
  loading.value = true
  try {
    data.value = await proofsApi('ajustes_lectura')
    problema.value = ''
  } catch (e) {
    problema.value = errorText(e)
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
    problema.value = errorText(e)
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
