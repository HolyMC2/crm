<template>
  <!-- «Puestos al día» from Equipo's list (owner only): shows each puesto behind
       the shop's current definition, what each already-hired person would gain,
       and completes it with one tap. Nobody changes without the tap. -->
  <BottomSheet
    :open="open"
    :title="__('Update positions', null, 'Equipo')"
    :dismissible="!saving"
    @update:open="(value) => emit('update:open', value)"
  >
    <div class="flex flex-col gap-4 pb-2" data-testid="puestos-al-dia-hoja">
      <ChipGroup
        v-if="options.length > 1"
        :model-value="selected"
        :options="options"
        :clear-value="selected"
        testid="puestos-al-dia-chip"
        @update:model-value="pick"
      />

      <p
        v-if="doneMessage"
        role="status"
        class="rounded-6 bg-surface-green-1 p-3 text-sm text-ink-green-8"
        data-testid="puestos-al-dia-hecho"
      >
        {{ doneMessage }}
      </p>

      <template v-if="active">
        <div
          v-if="puestoGains || active.landing"
          class="rounded-6 bg-surface-gray-1 p-3.5"
          data-testid="puestos-al-dia-resumen"
        >
          <p class="text-sm text-[var(--muelle-on-surface-variant)]">
            {{ __('The position gains', null, 'Equipo') }}
          </p>
          <p
            v-if="puestoGains"
            class="mt-0.5 break-words text-base text-ink-gray-9"
          >
            {{ puestoGains }}
          </p>
          <p v-if="active.landing" class="mt-1 text-sm text-ink-gray-7">
            {{ __('Opens Muelle on {0}.', [active.landing], 'Equipo') }}
          </p>
        </div>

        <section v-if="active.people?.length" class="flex flex-col gap-2">
          <h3 class="text-sm font-medium text-ink-gray-7">
            {{ __('What each person gains', null, 'Equipo') }}
          </h3>
          <ListGroup data-testid="puestos-al-dia-personas">
            <div
              v-for="person in active.people"
              :key="person.user"
              class="flex flex-col gap-1 px-4 py-3"
              :data-persona="person.user"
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
                v-else-if="
                  !gainLines(person).workshop && !gainLines(person).landing
                "
                class="break-words text-sm text-ink-gray-6"
              >
                {{
                  __(
                    'Already has these permissions; only the position updates.',
                    null,
                    'Equipo',
                  )
                }}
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
        </section>

        <p v-else class="text-sm text-ink-gray-6">
          {{
            __(
              'Nobody has this position yet; new people will get it.',
              null,
              'Equipo',
            )
          }}
        </p>
      </template>

      <p
        v-if="problem"
        role="alert"
        class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        data-testid="puestos-al-dia-problema"
      >
        {{ problem }}
      </p>
    </div>

    <template #actions>
      <div class="flex w-full gap-2">
        <button
          type="button"
          :class="['press flex-none', BTN.tonal]"
          :disabled="saving"
          data-testid="puestos-al-dia-cancelar"
          @click="emit('update:open', false)"
        >
          {{ __('Cancel', null, 'Equipo') }}
        </button>
        <button
          v-if="active"
          type="button"
          :class="['press flex-1', BTN.filled]"
          :disabled="saving"
          data-testid="puestos-al-dia-aplicar"
          @click="apply"
        >
          <span
            v-if="saving"
            class="lucide-loader-circle size-5 animate-spin"
            aria-hidden="true"
          />
          {{
            failed
              ? __('Try again', null, 'Equipo')
              : __('Update {0}', [__(active.puesto)], 'Equipo')
          }}
        </button>
      </div>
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
  PUESTO_PERFIL,
  puestoGainsText,
} from '@/composables/useEquipo'

const props = defineProps({
  open: { type: Boolean, default: false },
  puestos: { type: Array, default: () => [] },
})
const emit = defineEmits(['update:open', 'updated'])

const selected = ref('')
const saving = ref(false)
const failed = ref(false)
const problem = ref('')
const doneMessage = ref('')

const items = computed(() => behindPuestos(props.puestos))
const options = computed(() =>
  items.value.map((item) => ({
    value: item.puesto,
    label: __(item.puesto),
  })),
)
const active = computed(
  () =>
    items.value.find((item) => item.puesto === selected.value) ||
    items.value[0] ||
    null,
)
const puestoGains = computed(() =>
  active.value
    ? puestoGainsText(active.value.gains, active.value.gains_more)
    : '',
)

function gainLines(person) {
  return personGainLines(person)
}

function pick(puesto) {
  selected.value = puesto
  problem.value = ''
  failed.value = false
}

watch(
  [() => props.open, items],
  ([isOpen, list]) => {
    if (!isOpen) return
    if (!list.some((item) => item.puesto === selected.value)) {
      selected.value = list[0]?.puesto || ''
    }
    if (isOpen && !saving.value) {
      problem.value = ''
      failed.value = false
    }
  },
  { immediate: true },
)

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) doneMessage.value = ''
  },
)

async function apply() {
  const target = active.value
  if (!target || saving.value) return
  saving.value = true
  failed.value = false
  problem.value = ''
  try {
    const answer = await equipoApi(`${PUESTO_PERFIL}.apply_upgrade`, {
      puesto: target.puesto,
      token: target.token,
    })
    emit('updated', answer)
    const remaining = behindPuestos(answer?.remaining)
    if (!remaining.length) {
      emit('update:open', false)
    } else {
      doneMessage.value = answer?.message || ''
      selected.value = remaining[0].puesto
    }
  } catch (error) {
    failed.value = true
    problem.value = problemOf(error).detail
  } finally {
    saving.value = false
  }
}
</script>
