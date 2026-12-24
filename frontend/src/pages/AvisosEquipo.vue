<template>
  <!-- «Avisos del equipo» (doco entrega): how a mention, a pendiente or an
       approval reaches each person. On screen when they are in Muelle; on
       their phone right away otherwise; still unread after the wait, by their
       channel; room chatter in a summary; nothing during quiet hours. The
       owner picks the channels, the default, each puesto's and each person's;
       every choice is also the owner bot's («Ajustes del negocio»). A tap
       saves; a refusal puts it back. -->
  <div class="relative flex min-h-0 min-w-0 flex-1 flex-col" data-avisos-equipo>
    <AppBar
      v-if="isPhone"
      back
      :back-label="__('Business settings', null, 'Avisos del equipo')"
      :title="__('Team notices', null, 'Avisos del equipo')"
      :bell="false"
    />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-3xl space-y-5 px-4 pb-28 pt-3 lg:px-6">
        <h1 v-if="!isPhone" class="text-2xl font-semibold text-ink-gray-9">
          {{ __('Team notices', null, 'Avisos del equipo') }}
        </h1>
        <p
          v-if="problem"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
        >
          {{ problem }}
          <Button
            v-if="!page"
            class="ml-2 min-h-11"
            :label="__('Retry', null, 'Avisos del equipo')"
            @click="load"
          />
        </p>
        <div v-if="!page && !problem" role="status" class="space-y-3">
          <div class="h-16 animate-pulse rounded-7 bg-surface-gray-2" />
          <div class="h-28 animate-pulse rounded-7 bg-surface-gray-2" />
        </div>
        <EmptyState
          v-else-if="page && !page.disponible"
          state="empty"
          :title="
            __(
              'This business does not have team notices yet.',
              null,
              'Avisos del equipo',
            )
          "
        />

        <template v-else-if="page">
          <p
            v-if="!page.puede_cambiar"
            class="text-sm text-ink-gray-7"
            data-avisos-solo-lectura
          >
            {{
              __(
                'Only who manages the business settings changes this.',
                null,
                'Avisos del equipo',
              )
            }}
          </p>

          <!-- The channels this business uses -->
          <ListGroup data-avisos-canales>
            <div
              v-for="channel in switchable"
              :key="channel.key"
              class="px-4 py-2"
            >
              <Switch
                :model-value="page.canales[channel.key]"
                :label="channel.label"
                :disabled="
                  !page.puede_cambiar ||
                  busy.has(channel.field) ||
                  (channel.key === 'Telegram' &&
                    !page.telegram_conectado &&
                    !page.canales.Telegram)
                "
                :data-avisos-canal="channel.key"
                @update:model-value="
                  (v) => save({ [channel.field]: v ? 1 : 0 }, channel.field)
                "
              />
              <p
                v-if="
                  channel.key === 'Telegram' &&
                  !page.telegram_conectado &&
                  !page.canales.Telegram
                "
                class="flex flex-wrap items-center gap-x-2 pb-1 text-sm text-ink-gray-6"
              >
                {{
                  __(
                    'Telegram is not connected to this business.',
                    null,
                    'Avisos del equipo',
                  )
                }}
                <button
                  type="button"
                  class="press min-h-11 font-medium text-ink-gray-8 underline"
                  @click="
                    askMuelle(
                      __(
                        'I want to connect Telegram to notify the team',
                        null,
                        'Avisos del equipo',
                      ),
                    )
                  "
                >
                  {{ __('Ask Muelle', null, 'Avisos del equipo') }}
                </button>
              </p>
              <p
                v-if="
                  channel.key === 'ntfy' &&
                  page.canales.ntfy &&
                  page.ntfy &&
                  !page.ntfy.listo
                "
                class="pb-1 text-sm text-ink-gray-7"
                data-avisos-ntfy-razon
              >
                {{ page.ntfy.razon }}
              </p>
              <p
                v-else-if="channel.key === 'ntfy' && page.canales.ntfy"
                class="flex flex-wrap items-center gap-x-2 pb-1 text-sm text-ink-gray-7"
                data-avisos-ntfy-gente
              >
                {{
                  __(
                    '{0} of {1} have it on their phone.',
                    [ntfyCount, page.personas.length],
                    'Avisos del equipo',
                  )
                }}
                <button
                  type="button"
                  class="press min-h-11 font-medium text-ink-gray-8 underline"
                  @click="
                    askMuelle(
                      __(
                        'Send the team the way to get notices in the ntfy app',
                        null,
                        'Avisos del equipo',
                      ),
                    )
                  "
                >
                  {{ __('Ask Muelle', null, 'Avisos del equipo') }}
                </button>
              </p>
              <p
                v-if="
                  channel.key === 'Email' && page.canales.Email && page.correo
                "
                class="flex flex-wrap items-center gap-x-2 pb-1 text-sm text-ink-gray-7"
                data-avisos-correo
              >
                {{ mailState(page.correo).line }}
                <button
                  v-if="mailState(page.correo).ask"
                  type="button"
                  class="press min-h-11 font-medium text-ink-gray-8 underline"
                  @click="
                    askMuelle(
                      __(
                        'I want the team to answer the notices by email',
                        null,
                        'Avisos del equipo',
                      ),
                    )
                  "
                >
                  {{ __('Ask Muelle', null, 'Avisos del equipo') }}
                </button>
              </p>
            </div>
          </ListGroup>

          <!-- What a customer sent and no phone showed: the switch, by where it
               leaves, its minutes and its hours -->
          <ListGroup v-if="page.clientes" data-avisos-clientes>
            <div class="px-4 py-2">
              <Switch
                :model-value="page.clientes.activo"
                :label="
                  __('Unseen customers’ messages', null, 'Avisos del equipo')
                "
                :disabled="!page.puede_cambiar || busy.has('clientes')"
                data-avisos-clientes-activo
                @update:model-value="
                  (v) => save({ clientes_sin_ver: v ? 1 : 0 }, 'clientes')
                "
              />
              <p class="pb-1 text-sm text-ink-gray-7" data-avisos-clientes-por>
                {{ way.line }}
              </p>
            </div>
            <template v-if="page.clientes.activo">
              <div
                v-if="way.whatsapp"
                class="flex min-h-14 flex-wrap items-center gap-x-3 px-4 py-2"
                data-avisos-clientes-plantilla
              >
                <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                  __(
                    'Unseen customers’ messages template',
                    null,
                    'Avisos del equipo',
                  )
                }}</span>
                <StatusChip
                  :label="templateLabel(page.clientes.plantilla)"
                  :tone="templateTone(page.clientes.plantilla)"
                />
                <p
                  v-if="templateTrouble(page.clientes.plantilla)"
                  class="w-full pb-1 text-sm text-ink-gray-7"
                >
                  {{ templateTrouble(page.clientes.plantilla) }}
                </p>
              </div>
              <div class="px-4 py-3">
                <ChipRow
                  :label="__('Unseen after', null, 'Avisos del equipo')"
                  :options="
                    locked(
                      page.esperas.map((n) => ({
                        value: n,
                        label: waitLabel(n),
                      })),
                    )
                  "
                  :selected="[page.clientes.espera_minutos]"
                  testid="avisos-clientes-espera"
                  @pick="
                    (keys) =>
                      save({ clientes_espera_minutos: keys[0] }, 'clientes')
                  "
                />
                <ChipRow
                  :label="
                    __(
                      'During each person’s shift. Without one:',
                      null,
                      'Avisos del equipo',
                    )
                  "
                  :options="
                    locked(
                      page.clientes.opciones_horas.map((h) => ({
                        value: h,
                        label: hoursLabel(h),
                      })),
                    )
                  "
                  :selected="[page.clientes.horas]"
                  testid="avisos-clientes-horas"
                  @pick="
                    (keys) => save({ clientes_horas: keys[0] }, 'clientes')
                  "
                />
                <p
                  class="pt-1 text-sm text-ink-gray-7"
                  data-avisos-clientes-gente
                >
                  {{
                    __(
                      '{0} of {1} get it.',
                      [customersCount, page.personas.length],
                      'Avisos del equipo',
                    )
                  }}
                </p>
              </div>
            </template>
          </ListGroup>

          <!-- WhatsApp for the team: this month against the cap, the template
               Muelle supplies, which notices may open a closed conversation -->
          <ListGroup
            v-if="page.canales.WhatsApp && page.whatsapp"
            data-avisos-whatsapp
          >
            <div class="flex min-h-14 items-center gap-3 px-4 py-2">
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                __('WhatsApp this month', null, 'Avisos del equipo')
              }}</span>
              <span
                class="num text-base text-ink-gray-9"
                data-avisos-wa-usados
                >{{
                  __(
                    '{0} of {1}',
                    [page.whatsapp.usados, page.whatsapp.tope],
                    'Avisos del equipo',
                  )
                }}</span
              >
            </div>
            <div
              class="flex min-h-14 flex-wrap items-center gap-x-3 px-4 py-2"
              data-avisos-wa-plantilla
            >
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                __('Pending message template', null, 'Avisos del equipo')
              }}</span>
              <StatusChip
                :label="templateLabel(page.whatsapp.plantilla)"
                :tone="templateTone(page.whatsapp.plantilla)"
              />
              <p
                v-if="templateTrouble(page.whatsapp.plantilla)"
                class="flex w-full flex-wrap items-center gap-x-2 pb-1 text-sm text-ink-gray-7"
              >
                {{ templateTrouble(page.whatsapp.plantilla) }}
                <button
                  type="button"
                  class="press min-h-11 font-medium text-ink-gray-8 underline"
                  @click="
                    askMuelle(
                      __(
                        'The WhatsApp pending message template for the team is not approved',
                        null,
                        'Avisos del equipo',
                      ),
                    )
                  "
                >
                  {{ __('Ask Muelle', null, 'Avisos del equipo') }}
                </button>
              </p>
            </div>
            <div class="px-4 py-3">
              <ChipRow
                :label="__('Monthly cap', null, 'Avisos del equipo')"
                :options="locked(capOptions(page))"
                :selected="[page.wa_tope_mensual]"
                testid="avisos-wa-tope"
                @pick="(keys) => save({ wa_tope_mensual: keys[0] }, 'wa_tope')"
              />
              <p
                v-if="page.whatsapp.tope_plan"
                class="pb-1 text-sm text-ink-gray-6"
                data-avisos-wa-tope-plan
              >
                {{
                  __(
                    'Your plan allows up to {0} a month.',
                    [page.whatsapp.tope_plan],
                    'Avisos del equipo',
                  )
                }}
              </p>
              <ChipRow
                :label="
                  __('Opens a closed conversation', null, 'Avisos del equipo')
                "
                :options="locked(templateEventOptions())"
                :selected="page.wa_eventos"
                multiple
                allow-empty
                testid="avisos-wa-eventos"
                @pick="(keys) => save(eventChanges(keys), 'wa_eventos')"
              />
              <ChipRow
                v-if="page.whatsapp.idiomas?.length"
                :label="
                  __('Language of the messages', null, 'Avisos del equipo')
                "
                :options="locked(page.whatsapp.idiomas)"
                :selected="[page.whatsapp.idioma]"
                testid="avisos-wa-idioma"
                @pick="(keys) => save({ wa_idioma: keys[0] }, 'wa_idioma')"
              />
            </div>
          </ListGroup>

          <!-- When a mention, task or approval waits unread -->
          <ListGroup data-avisos-espera>
            <div class="px-4 py-3">
              <ChipRow
                :label="__('Unread after', null, 'Avisos del equipo')"
                :options="
                  locked(
                    page.esperas.map((n) => ({
                      value: n,
                      label: waitLabel(n),
                    })),
                  )
                "
                :selected="[page.espera_minutos]"
                testid="avisos-espera"
                @pick="(keys) => save({ espera_minutos: keys[0] }, 'espera')"
              />
              <ChipRow
                :label="__('It goes by', null, 'Avisos del equipo')"
                :options="locked(channelOptions())"
                :selected="[page.canal_por_defecto]"
                testid="avisos-defecto"
                @pick="
                  (keys) => save({ canal_por_defecto: keys[0] }, 'defecto')
                "
              />
              <p
                v-if="fallbackChannel(page)"
                class="pb-1 text-sm text-ink-gray-6"
                data-avisos-defecto-apagado
              >
                {{
                  fallbackChannel(page) === 'None'
                    ? __(
                        '{0} is off and no other channel is on: a waiting notice stays in Muelle.',
                        [channelLabel(page.canal_por_defecto)],
                        'Avisos del equipo',
                      )
                    : __(
                        '{0} is off: a waiting notice goes by {1}.',
                        [
                          channelLabel(page.canal_por_defecto),
                          channelLabel(fallbackChannel(page)),
                        ],
                        'Avisos del equipo',
                      )
                }}
              </p>
              <ChipRow
                :label="__('Quiet hours', null, 'Avisos del equipo')"
                :options="
                  locked(
                    page.silencios.map((q) => ({
                      value: q,
                      label: quietLabel(q),
                    })),
                  )
                "
                :selected="[page.silencio]"
                testid="avisos-silencio"
                @pick="(keys) => save({ silencio: keys[0] }, 'silencio')"
              />
              <ChipRow
                :label="
                  __('Room messages, in a summary', null, 'Avisos del equipo')
                "
                :options="
                  locked(
                    page.resumenes.map((r) => ({
                      value: r,
                      label: digestLabel(r),
                    })),
                  )
                "
                :selected="[page.resumen]"
                testid="avisos-resumen"
                @pick="(keys) => save({ resumen: keys[0] }, 'resumen')"
              />
            </div>
            <div class="px-4 py-2">
              <Switch
                :model-value="page.cada_quien_elige"
                :label="
                  __(
                    'Each person chooses their own channel',
                    null,
                    'Avisos del equipo',
                  )
                "
                :disabled="!page.puede_cambiar || busy.has('elige')"
                data-avisos-elige
                @update:model-value="
                  (v) => save({ cada_quien_elige: v ? 1 : 0 }, 'elige')
                "
              />
            </div>
          </ListGroup>

          <!-- Each puesto's channel -->
          <ListGroup
            tag="ul"
            :aria-label="__('By puesto', null, 'Avisos del equipo')"
            data-avisos-puestos
          >
            <li
              v-for="puesto in page.puestos"
              :key="puesto"
              class="px-4 py-2"
              :data-avisos-puesto="puesto"
            >
              <ChipRow
                :label="puesto"
                :options="
                  locked(
                    channelOptions({
                      base: __(
                        'Like the business ({0})',
                        [channelLabel(page.canal_por_defecto)],
                        'Avisos del equipo',
                      ),
                    }),
                  )
                "
                :selected="[page.por_puesto[puesto] || '']"
                :testid="`avisos-puesto-${puesto}`"
                @pick="
                  (keys) => save({ por_puesto: { [puesto]: keys[0] } }, puesto)
                "
              />
            </li>
          </ListGroup>

          <!-- Each person: their channel, and what they turned on -->
          <ListGroup
            v-if="page.personas.length"
            tag="ul"
            :aria-label="__('People', null, 'Avisos del equipo')"
            data-avisos-personas
          >
            <li v-for="row in page.personas" :key="row.user">
              <ListRow
                :title="row.nombre"
                :subtitle="personLine(row)"
                :data-avisos-persona="row.user"
                @click="openPerson(row)"
              >
                <template #trailing>
                  <span class="flex items-center gap-1 text-ink-gray-6">
                    <span
                      v-if="row.telefono"
                      class="lucide-smartphone size-4"
                      :aria-label="
                        __(
                          'Notifications on their phone',
                          null,
                          'Avisos del equipo',
                        )
                      "
                      :title="
                        __(
                          'Notifications on their phone',
                          null,
                          'Avisos del equipo',
                        )
                      "
                    />
                    <span
                      v-if="row.ntfy"
                      class="lucide-bell-ring size-4"
                      :aria-label="
                        __('ntfy app set up', null, 'Avisos del equipo')
                      "
                      :title="__('ntfy app set up', null, 'Avisos del equipo')"
                    />
                    <span
                      v-if="row.whatsapp"
                      class="lucide-message-circle size-4"
                      :aria-label="
                        __('WhatsApp linked', null, 'Avisos del equipo')
                      "
                      :title="__('WhatsApp linked', null, 'Avisos del equipo')"
                    />
                    <span
                      v-if="row.telegram"
                      class="lucide-send size-4"
                      :aria-label="
                        __('Telegram linked', null, 'Avisos del equipo')
                      "
                      :title="__('Telegram linked', null, 'Avisos del equipo')"
                    />
                  </span>
                </template>
              </ListRow>
            </li>
          </ListGroup>
        </template>
      </div>
    </div>

    <BottomSheet
      v-if="person"
      v-model:open="sheetOpen"
      :title="person.nombre"
      @closed="person = null"
    >
      <div class="space-y-2 px-4 pb-4" data-avisos-persona-sheet>
        <ChipRow
          :label="__('Channel', null, 'Avisos del equipo')"
          :options="
            locked(
              channelOptions({
                base: person.puesto
                  ? __(
                      'Like their puesto ({0})',
                      [person.puesto],
                      'Avisos del equipo',
                    )
                  : __(
                      'Like the business ({0})',
                      [channelLabel(page.canal_por_defecto)],
                      'Avisos del equipo',
                    ),
                linked: {
                  WhatsApp: person.whatsapp,
                  Telegram: person.telegram,
                  Email: true,
                },
                pickUnlinked: true,
              }),
            )
          "
          :selected="[person.canal || '']"
          testid="avisos-persona-canal"
          @pick="(keys) => savePerson(person, keys[0])"
        />
        <p
          v-if="page.cada_quien_elige && person.canal_propio"
          class="text-sm text-ink-gray-7"
        >
          {{
            __(
              '{0} chose {1}; their choice goes first.',
              [person.nombre, channelLabel(person.canal_propio)],
              'Avisos del equipo',
            )
          }}
        </p>
        <div
          v-if="page.canales.WhatsApp"
          class="flex min-h-11 flex-wrap items-center gap-x-2 text-sm text-ink-gray-7"
          data-avisos-wa-acepta
        >
          <span class="min-w-0 flex-1">{{ consentLine(person) }}</span>
          <button
            v-if="person.whatsapp_acepta && page.puede_cambiar"
            type="button"
            class="press min-h-11 font-medium text-ink-gray-8 underline"
            data-avisos-wa-quitar
            @click="stopWhatsApp(person)"
          >
            {{ __('Stop sending', null, 'Avisos del equipo') }}
          </button>
        </div>
        <p
          v-if="page.clientes?.activo"
          class="text-sm text-ink-gray-7"
          data-avisos-persona-clientes
        >
          {{ customersLine(person, page) }}
        </p>
        <p
          v-if="!person.telefono"
          class="text-sm text-ink-gray-7"
          data-avisos-sin-telefono
        >
          {{
            __(
              'Notifications are not on in any of their phones: they turn them on in My profile, How I get notified.',
              null,
              'Avisos del equipo',
            )
          }}
        </p>
      </div>
    </BottomSheet>
  </div>
</template>
<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { Button, call, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  EmptyState,
  ListGroup,
  ListRow,
  StatusChip,
  Switch,
} from '@/components/ui'
import ChipRow from '@/components/asistente/ChipRow.vue'
import { openAssistant } from '@/components/assistant/useAssistant'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { errorText } from '@/utils/errorText'
import {
  capOptions,
  channelLabel,
  channelOptions,
  consentLine,
  customersLine,
  customersWay,
  digestLabel,
  eventChanges,
  fallbackChannel,
  hoursLabel,
  mailState,
  personLine,
  quietLabel,
  templateEventOptions,
  templateLabel,
  templateTone,
  templateTrouble,
  waitLabel,
} from '@/utils/avisosEquipo'

const API = 'doco.docoutils.entrega.api.'
const page = ref(null)
const problem = ref('')
const busy = reactive(new Set())
const person = ref(null)
const sheetOpen = ref(false)

const switchable = computed(() => [
  {
    key: 'Push',
    field: 'canal_push',
    label: __('Notifications on their phones', null, 'Avisos del equipo'),
  },
  {
    key: 'ntfy',
    field: 'canal_ntfy',
    label: __('The ntfy app', null, 'Avisos del equipo'),
  },
  { key: 'WhatsApp', field: 'canal_whatsapp', label: 'WhatsApp' },
  { key: 'Telegram', field: 'canal_telegram', label: 'Telegram' },
  {
    key: 'Email',
    field: 'canal_correo',
    label: __('Email', null, 'Avisos del equipo'),
  },
])

const ntfyCount = computed(
  () => (page.value?.personas || []).filter((p) => p.ntfy).length,
)

const way = computed(() => customersWay(page.value))
const customersCount = computed(
  () =>
    Object.values(page.value?.clientes?.personas || {}).filter(Boolean).length,
)

async function load() {
  problem.value = ''
  try {
    page.value = await call(API + 'pagina')
  } catch (error) {
    problem.value = errorText(
      error,
      __('Team notices could not open. Try again.', null, 'Avisos del equipo'),
    )
  }
}
onMounted(load)

let writeTail = Promise.resolve()
function enqueueWrite(task) {
  const run = writeTail.then(task, task)
  writeTail = run.catch(() => {})
  return run
}

function save(changes, key) {
  if (!page.value?.puede_cambiar) return
  busy.add(key)
  return enqueueWrite(async () => {
    const before = JSON.parse(JSON.stringify(page.value))
    try {
      page.value = await call(API + 'guardar', { cambios: changes })
    } catch (error) {
      page.value = before
      toast.error(
        errorText(
          error,
          __('It was not saved. Try again.', null, 'Avisos del equipo'),
        ),
      )
    } finally {
      busy.delete(key)
    }
  })
}

// Who may not change these sees every choice, each chip disabled (the line above says why).
function locked(options) {
  return page.value?.puede_cambiar
    ? options
    : options.map((option) => ({ ...option, disabled: true }))
}

function openPerson(row) {
  person.value = { ...row }
  sheetOpen.value = true
}

async function savePerson(row, channel) {
  if (!page.value?.puede_cambiar) return
  person.value = { ...row, canal: channel }
  await save({ por_persona: { [row.user]: channel } }, row.user)
  const fresh = page.value?.personas?.find((p) => p.user === row.user)
  if (fresh && person.value?.user === row.user) person.value = { ...fresh }
}

function stopWhatsApp(row) {
  if (busy.has(row.user)) return
  busy.add(row.user)
  return enqueueWrite(async () => {
    try {
      page.value = await call(API + 'whatsapp_quitar', { user: row.user })
      const fresh = page.value?.personas?.find((p) => p.user === row.user)
      if (fresh && person.value?.user === row.user) person.value = { ...fresh }
    } catch (error) {
      toast.error(
        errorText(
          error,
          __('It was not saved. Try again.', null, 'Avisos del equipo'),
        ),
      )
    } finally {
      busy.delete(row.user)
    }
  })
}

function askMuelle(text) {
  openAssistant({ text })
}
</script>
