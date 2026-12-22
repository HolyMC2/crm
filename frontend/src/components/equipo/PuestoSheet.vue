<template>
  <!-- A person's puesto, changed on their page: pick one, read what they gain
       and lose, and confirm. The server's preview travels back with the
       change, so what is confirmed is what was read. -->
  <BottomSheet
    :open="open"
    :title="__('Position of {0}', [who], 'Equipo')"
    :dismissible="!saving"
    @update:open="(value) => emit('update:open', value)"
  >
    <div class="flex flex-col gap-4 pb-2" data-testid="puesto-hoja">
      <ChipGroup
        :model-value="picked"
        :options="options"
        :clear-value="picked"
        testid="puesto"
        @update:model-value="pick"
      />
      <p v-if="loading" role="status" class="text-base text-ink-gray-6">
        {{ __('Reading what changes…', null, 'Equipo') }}
      </p>
      <ListGroup v-else-if="plan" data-testid="puesto-cambios">
        <div v-for="row in changes" :key="row.key" class="flex gap-3 px-4 py-3">
          <span
            :class="[row.icon, 'mt-0.5 size-5 flex-none text-ink-gray-7']"
            aria-hidden="true"
          />
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="text-sm text-[var(--muelle-on-surface-variant)]">{{
              row.label
            }}</span>
            <span class="break-words text-base text-ink-gray-9">{{
              row.text
            }}</span>
          </span>
        </div>
      </ListGroup>
      <p
        v-if="problem"
        role="alert"
        class="text-base text-ink-red-7"
        data-testid="puesto-problema"
      >
        {{ problem }}
      </p>
    </div>
    <template #actions>
      <button
        type="button"
        :class="['press', BTN.tonal]"
        :disabled="saving"
        @click="emit('update:open', false)"
      >
        {{ __('Cancel', null, 'Equipo') }}
      </button>
      <button
        type="button"
        :class="['press', BTN.filled]"
        :disabled="!plan || loading || saving"
        data-testid="puesto-guardar"
        @click="save"
      >
        <span
          v-if="saving"
          class="lucide-loader-circle size-5 animate-spin"
          aria-hidden="true"
        />
        {{ __('Change position', null, 'Equipo') }}
      </button>
    </template>
  </BottomSheet>
</template>
<script setup>
import { computed, ref, watch } from 'vue'
import { BottomSheet, ChipGroup, ListGroup } from '@/components/ui'
import { BTN } from '@/documentos/tools'
import { equipoApi, problemOf, PUESTO } from '@/composables/useEquipo'

const props = defineProps({
  open: { type: Boolean, default: false },
  user: { type: String, required: true },
  who: { type: String, default: '' },
  current: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'saved'])

const options = ref([])
const picked = ref('')
const plan = ref(null)
const loading = ref(false)
const saving = ref(false)
const problem = ref('')
let asked = 0

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    picked.value = props.current
    plan.value = null
    problem.value = ''
    if (options.value.length) return
    try {
      const team = await equipoApi(`${PUESTO}.list_team`)
      // Only an owner names another owner (doco puesto._refusal).
      options.value = (team?.puestos || [])
        .filter((p) => team.authority !== 'encargado' || p.puesto !== 'Dueño')
        .map((p) => ({ value: p.puesto, label: __(p.puesto) }))
    } catch (error) {
      problem.value = problemOf(error).detail
    }
  },
  { immediate: true },
)

async function pick(puesto) {
  const ticket = ++asked
  picked.value = puesto
  plan.value = null
  problem.value = ''
  if (puesto === props.current) return
  loading.value = true
  try {
    const answer = await equipoApi(`${PUESTO}.preview_change`, {
      user: props.user,
      puesto,
    })
    if (ticket === asked) plan.value = answer
  } catch (error) {
    if (ticket === asked) problem.value = problemOf(error).detail
  } finally {
    if (ticket === asked) loading.value = false
  }
}

// Roles without plain words arrive as «rol «Nombre»»: counted, never named.
function abilities(list) {
  const words = (list || []).filter((text) => !/«.*»$/.test(text))
  const rest = (list || []).length - words.length
  if (rest)
    words.push(
      rest === 1
        ? __('1 more permission', null, 'Equipo')
        : __('{0} more permissions', [rest], 'Equipo'),
    )
  return words.join(', ')
}
const changes = computed(() => {
  const p = plan.value
  if (!p) return []
  const { before, after } = p
  return [
    p.gains?.length && {
      key: 'gains',
      icon: 'lucide-plus',
      label: __('Will be able to', null, 'Equipo'),
      text: abilities(p.gains),
    },
    p.losses?.length && {
      key: 'losses',
      icon: 'lucide-x',
      label: __('Will no longer be able to', null, 'Equipo'),
      text: abilities(p.losses),
    },
    p.keeps?.length && {
      key: 'keeps',
      icon: 'lucide-check',
      label: __('Keeps', null, 'Equipo'),
      text: abilities(p.keeps),
    },
    before?.landing !== after?.landing && {
      key: 'landing',
      icon: 'lucide-log-in',
      label: __('Opens Muelle on', null, 'Equipo'),
      text: after?.landing,
    },
    ...(p.warnings || []).map((text, i) => ({
      key: `warning-${i}`,
      icon: 'lucide-triangle-alert',
      label: __('Note', null, 'Equipo'),
      text,
    })),
  ].filter(Boolean)
})

async function save() {
  saving.value = true
  problem.value = ''
  try {
    await equipoApi(`${PUESTO}.set_puesto`, {
      user: props.user,
      puesto: picked.value,
      token: plan.value.token,
    })
    emit('saved')
    emit('update:open', false)
  } catch (error) {
    problem.value = problemOf(error).detail
    plan.value = null
  } finally {
    saving.value = false
  }
}
</script>
