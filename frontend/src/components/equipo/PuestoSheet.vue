<template>
  <!-- A person's puesto, changed on their page: pick one, read what they gain
       and lose, and confirm. Warnings («Ojo») stay at the top so a phone never
       hides them below the fold. When their current puesto is behind today's
       definition (owner only), the same sheet shows what each hired person
       would gain and brings it up to date in one tap. -->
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
        <div
          v-for="row in changes"
          :key="row.key"
          class="flex gap-3 px-4 py-3"
          :class="row.warning ? '!bg-surface-amber-1' : ''"
          :data-testid="row.warning ? 'puesto-aviso' : undefined"
        >
          <span
            :class="[
              row.icon,
              'mt-0.5 size-5 flex-none',
              row.warning ? 'text-ink-amber-8' : 'text-ink-gray-7',
            ]"
            aria-hidden="true"
          />
          <span class="flex min-w-0 flex-1 flex-col">
            <span
              class="text-sm"
              :class="
                row.warning
                  ? 'font-medium text-ink-amber-8'
                  : 'text-[var(--muelle-on-surface-variant)]'
              "
              >{{ row.label }}</span
            >
            <span class="break-words text-base text-ink-gray-9">{{
              row.text
            }}</span>
          </span>
        </div>
      </ListGroup>
      <div
        v-else-if="currentBehind"
        class="flex flex-col gap-3"
        data-testid="puesto-al-dia"
      >
        <div
          role="status"
          class="flex gap-3 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-8"
        >
          <span
            class="lucide-sparkles mt-0.5 size-5 flex-none"
            aria-hidden="true"
          />
          <div class="min-w-0 flex-1 space-y-1">
            <p class="font-medium">
              {{
                __(
                  '{0} has new permissions available',
                  [__(currentBehind.puesto)],
                  'Equipo',
                )
              }}
            </p>
            <p v-if="behindGains" class="break-words text-ink-gray-9">
              {{ behindGains }}
            </p>
            <p v-if="currentBehind.landing" class="text-ink-gray-8">
              {{
                __('Opens Muelle on {0}.', [currentBehind.landing], 'Equipo')
              }}
            </p>
          </div>
        </div>
        <ListGroup
          v-if="currentBehind.people?.length"
          data-testid="puesto-al-dia-personas"
        >
          <div
            v-for="person in currentBehind.people"
            :key="person.user"
            class="flex flex-col gap-1 px-4 py-3"
          >
            <span class="break-words text-base font-medium text-ink-gray-9">
              {{ person.full_name || __('No name', null, 'Equipo') }}
            </span>
            <span
              v-if="gainLines(person).abilities"
              class="break-words text-sm text-ink-gray-8"
            >
              {{ gainLines(person).abilities }}
            </span>
            <span
              v-if="gainLines(person).workshop"
              class="break-words text-sm"
              :class="
                gainLines(person).placesInLab
                  ? 'text-ink-gray-7'
                  : 'text-ink-amber-8'
              "
            >
              {{ gainLines(person).workshop }}
            </span>
            <span
              v-if="gainLines(person).landing"
              class="break-words text-sm text-ink-gray-7"
            >
              {{ gainLines(person).landing }}
            </span>
          </div>
        </ListGroup>
      </div>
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
        v-if="currentBehind && !plan"
        type="button"
        :class="['press', BTN.filled]"
        :disabled="loading || saving"
        data-testid="puesto-actualizar"
        @click="upgrade"
      >
        <span
          v-if="saving"
          class="lucide-loader-circle size-5 animate-spin"
          aria-hidden="true"
        />
        {{ __('Bring up to date', null, 'Equipo') }}
      </button>
      <button
        v-else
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
import {
  behindPuestos,
  equipoApi,
  personGainLines,
  problemOf,
  PUESTO,
  PUESTO_PERFIL,
  puestoGainsText,
} from '@/composables/useEquipo'

const props = defineProps({
  open: { type: Boolean, default: false },
  user: { type: String, required: true },
  who: { type: String, default: '' },
  current: { type: String, default: '' },
})
const emit = defineEmits(['update:open', 'saved'])

const options = ref([])
const behind = ref([])
const picked = ref('')
const plan = ref(null)
const loading = ref(false)
const saving = ref(false)
const problem = ref('')
let asked = 0

const currentBehind = computed(() =>
  picked.value && picked.value === props.current
    ? behind.value.find((item) => item.puesto === props.current) || null
    : null,
)
const behindGains = computed(() =>
  currentBehind.value
    ? puestoGainsText(currentBehind.value.gains, currentBehind.value.gains_more)
    : '',
)

function gainLines(person) {
  return personGainLines(person)
}

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    picked.value = props.current
    plan.value = null
    problem.value = ''
    try {
      const team = await equipoApi(`${PUESTO}.list_team`)
      // Only an owner names another owner (doco puesto._refusal).
      options.value = (team?.puestos || [])
        .filter((p) => team.authority !== 'encargado' || p.puesto !== 'Dueño')
        .map((p) => ({ value: p.puesto, label: __(p.puesto) }))
      behind.value = behindPuestos(team?.behind)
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
  return puestoGainsText(list)
}
const changes = computed(() => {
  const p = plan.value
  if (!p) return []
  const { before, after } = p
  return [
    // Warnings («Ojo») come first so a 412px phone shows them above the fold.
    ...(p.warnings || []).map((text, i) => ({
      key: `warning-${i}`,
      icon: 'lucide-triangle-alert',
      label: __('Note', null, 'Equipo'),
      text,
      warning: true,
    })),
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
    before?.landing !== after?.landing && {
      key: 'landing',
      icon: 'lucide-log-in',
      label: __('Opens Muelle on', null, 'Equipo'),
      text: after?.landing,
    },
    p.keeps?.length && {
      key: 'keeps',
      icon: 'lucide-check',
      label: __('Keeps', null, 'Equipo'),
      text: abilities(p.keeps),
    },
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

async function upgrade() {
  const target = currentBehind.value
  if (!target || saving.value) return
  saving.value = true
  problem.value = ''
  try {
    const answer = await equipoApi(`${PUESTO_PERFIL}.apply_upgrade`, {
      puesto: target.puesto,
      token: target.token,
    })
    behind.value = behindPuestos(answer?.remaining)
    emit('saved', answer)
    emit('update:open', false)
  } catch (error) {
    problem.value = problemOf(error).detail
  } finally {
    saving.value = false
  }
}
</script>
