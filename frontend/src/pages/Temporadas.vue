<template>
  <!-- Ventas › Temporadas: the shop's sales seasons in the order of the year,
       and how many days ahead the composer suggests one. A row opens its sheet
       (name, emoji, the days it starts and ends, hashtags, what its pictures
       carry, on/off); the page's one action adds a season. A season posts used
       is switched off instead of deleted. The lead time is the owner's
       (Marketing Settings); the seasons are a marketing manager's too. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-temporadas
  >
    <AppBar
      :title="__('Seasons', null, CTX)"
      :count="page ? page.seasons.length : undefined"
      :loading="loading && !!page"
    />

    <div class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-10">
      <div class="mx-auto w-full max-w-3xl space-y-4 pt-2">
        <EmptyState
          v-if="guard"
          role="alert"
          state="error"
          :title="guard.title"
          :message="guard.detail"
          :action="guard.retry ? __('Retry', null, CTX) : ''"
          @action="load"
        />
        <EmptyState
          v-else-if="!page"
          role="status"
          state="loading"
          :title="__('Loading the seasons…', null, CTX)"
        />
        <template v-else>
          <ListGroup class="mx-4" data-temporadas-anticipacion>
            <div class="px-4 py-2">
              <ChipRow
                :label="__('Suggest them ahead', null, CTX)"
                :options="leadChips"
                :selected="[page.lead_days]"
                testid="temporadas-anticipacion"
                @pick="(keys) => saveLead(keys[0])"
              />
              <p
                v-if="!page.can_set_lead"
                class="pb-1 text-sm text-ink-gray-6"
                data-temporadas-anticipacion-dueno
              >
                {{ __('Only the owner changes how far ahead.', null, CTX) }}
              </p>
            </div>
          </ListGroup>

          <EmptyState
            v-if="!page.seasons.length"
            :title="__('No seasons yet', null, CTX)"
            :message="__('Add the ones your shop celebrates.', null, CTX)"
            :action="page.can_create ? __('Add season', null, CTX) : ''"
            @action="openNew"
          />
          <ul
            v-else
            class="divide-y divide-outline-gray-1"
            data-testid="temporadas-lista"
          >
            <li
              v-for="row in page.seasons"
              :key="row.name"
              :data-temporada="row.name"
            >
              <ListRow
                :title="rowTitle(row)"
                :subtitle="rowSubtitle(row)"
                @click="openRow(row)"
              >
                <template v-if="!row.enabled" #trailing>
                  <StatusChip :label="__('Off', null, CTX)" tone="neutral" />
                </template>
              </ListRow>
            </li>
          </ul>
        </template>
      </div>
    </div>

    <Fab
      v-if="page?.can_create"
      :label="__('Add season', null, CTX)"
      icon="lucide-plus"
      extended
      data-temporada-nueva
      @click="openNew"
    />

    <BottomSheet
      :open="form.open"
      :title="form.name ? form.season_name : __('New season', null, CTX)"
      :dismissible="!form.busy"
      @update:open="(open) => !open && closeForm()"
    >
      <form
        id="temporada-form"
        class="space-y-3 px-4 pb-2"
        @submit.prevent="runSave"
      >
        <div class="flex gap-2">
          <Field
            v-model="form.season_name"
            class="min-w-0 flex-1"
            :label="__('Name', null, CTX)"
            :disabled="!canEdit"
            data-temporada-nombre
          />
          <Field
            v-model="form.emoji"
            class="w-24 flex-none"
            :label="__('Emoji', null, CTX)"
            :disabled="!canEdit"
            maxlength="16"
          />
        </div>
        <div class="grid grid-cols-3 gap-2">
          <Field
            v-model="form.startMonth"
            type="select"
            :label="__('Starts', null, CTX)"
            class="col-span-2"
            :options="months"
            :disabled="!canEdit"
            data-temporada-inicia-mes
            @update:model-value="
              (m) => (form.startDay = fitDay(m, form.startDay))
            "
          />
          <Field
            v-model="form.startDay"
            type="select"
            :label="__('Day', null, CTX)"
            :options="dayOptions(form.startMonth)"
            :disabled="!canEdit"
            data-temporada-inicia-dia
          />
          <Field
            v-model="form.endMonth"
            type="select"
            :label="__('Ends', null, CTX)"
            class="col-span-2"
            :options="months"
            :disabled="!canEdit"
            data-temporada-termina-mes
            @update:model-value="(m) => (form.endDay = fitDay(m, form.endDay))"
          />
          <Field
            v-model="form.endDay"
            type="select"
            :label="__('Day', null, CTX)"
            :options="dayOptions(form.endMonth)"
            :disabled="!canEdit"
            data-temporada-termina-dia
          />
        </div>
        <Field
          v-model="form.hashtags"
          :label="__('Hashtags', null, CTX)"
          :disabled="!canEdit"
          placeholder="#"
          data-temporada-hashtags
        />
        <Field
          v-model="form.visual_hints"
          type="textarea"
          :rows="2"
          :label="__('What its pictures carry', null, CTX)"
          :disabled="!canEdit"
        />
        <Switch
          v-model="form.enabled"
          :label="__('Active', null, CTX)"
          :disabled="!canEdit"
          data-temporada-activa
        />
        <p
          v-if="form.problem"
          role="alert"
          class="text-sm text-ink-red-7"
          data-temporada-problema
        >
          {{ form.problem }}
        </p>
        <p v-else-if="!canEdit" class="text-sm text-ink-gray-6">
          {{ __('Only a marketing manager changes the seasons.', null, CTX) }}
        </p>
        <div
          v-if="form.name && page?.can_delete"
          class="flex items-center justify-end"
        >
          <button
            v-if="!form.confirmDelete"
            type="button"
            class="press flex size-12 items-center justify-center rounded-full text-ink-gray-7 [@media(hover:hover)]:hover:bg-surface-gray-2"
            :aria-label="__('Delete season', null, CTX)"
            :title="__('Delete season', null, CTX)"
            :disabled="form.busy"
            @click="form.confirmDelete = true"
          >
            <span class="lucide-trash-2 size-5" aria-hidden="true" />
          </button>
          <button
            v-else
            type="button"
            :class="['press', BTN.text, 'text-ink-red-7']"
            :disabled="form.busy"
            data-temporada-borrar
            @click="runDelete"
          >
            {{ __('Delete', null, CTX) }}
          </button>
        </div>
      </form>
      <template #actions>
        <button
          v-if="!form.name"
          type="button"
          :class="['press', BTN.text]"
          @click="closeForm"
        >
          {{ __('Cancel', null, CTX) }}
        </button>
        <button
          v-if="canEdit"
          type="submit"
          form="temporada-form"
          :class="['press', BTN.filled]"
          :disabled="form.busy"
          data-temporada-guardar
        >
          {{ __('Save', null, CTX) }}
        </button>
      </template>
    </BottomSheet>
  </div>
</template>
<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  EmptyState,
  Fab,
  Field,
  ListGroup,
  ListRow,
  StatusChip,
  Switch,
} from '@/components/ui'
import ChipRow from '@/components/asistente/ChipRow.vue'
import { BTN } from '@/documentos/tools'
import { problemOf } from '@/composables/useCompras'
import {
  CTX,
  blankForm,
  dayOptions,
  fitDay,
  formFor,
  formProblem,
  leadOptions,
  monthOptions,
  rowSubtitle,
  rowTitle,
  seasonPayload,
  temporadasApi,
} from '@/composables/useTemporadas'

const page = ref(null)
const loading = ref(false)
const guard = ref(null)
const form = reactive(blankForm())
const months = monthOptions()
let ticket = 0

const leadChips = computed(() =>
  leadOptions(page.value).map((chip) => ({
    ...chip,
    disabled: !page.value?.can_set_lead,
  })),
)
const canEdit = computed(() =>
  Boolean(form.name ? page.value?.can_write : page.value?.can_create),
)

async function load() {
  const mine = ++ticket
  loading.value = true
  guard.value = null
  try {
    const result = await temporadasApi('get_page')
    if (mine === ticket) page.value = result
  } catch (error) {
    if (mine !== ticket) return
    const p = problemOf(error)
    guard.value = {
      title:
        p.kind === 'permission'
          ? __('You cannot see the seasons', null, CTX)
          : __('The seasons could not open', null, CTX),
      detail: p.detail,
      retry: p.kind !== 'permission',
    }
  } finally {
    if (mine === ticket) loading.value = false
  }
}

async function saveLead(days) {
  if (!page.value?.can_set_lead || days === page.value.lead_days) return
  const before = page.value.lead_days
  page.value.lead_days = days
  try {
    page.value = await temporadasApi('set_lead_days', { days })
  } catch (error) {
    page.value.lead_days = before
    toast.error(problemOf(error).detail)
  }
}

function openNew() {
  Object.assign(form, formFor(null))
}
function openRow(row) {
  Object.assign(form, formFor(row))
}
function closeForm() {
  if (!form.busy) form.open = false
}

async function runSave() {
  if (form.busy || !canEdit.value) return
  form.problem = formProblem(form)
  if (form.problem) return
  form.busy = true
  try {
    page.value = await temporadasApi('save_season', {
      season: seasonPayload(form),
      name: form.name || undefined,
    })
    toast.success(__('Season saved', null, CTX))
    form.open = false
  } catch (error) {
    form.problem = problemOf(error).detail
  } finally {
    form.busy = false
  }
}

async function runDelete() {
  if (form.busy) return
  form.busy = true
  try {
    const out = await temporadasApi('delete_season', { name: form.name })
    page.value = out
    toast.success(
      out.deleted
        ? __('Season deleted', null, CTX)
        : __('Posts used it, so it was switched off.', null, CTX),
    )
    form.open = false
  } catch (error) {
    form.problem = problemOf(error).detail
    form.confirmDelete = false
  } finally {
    form.busy = false
  }
}

onMounted(load)
</script>
