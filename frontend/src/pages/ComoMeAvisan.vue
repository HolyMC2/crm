<template>
  <!-- «Cómo me avisan» (doco entrega): this phone first (Muelle installed,
       notifications on, a test), then where a notice goes when it waits
       unread, the person's own pick when the owner lets people choose, and the
       latest notices with how each one reached them. -->
  <div
    class="relative flex min-h-0 min-w-0 flex-1 flex-col"
    data-como-me-avisan
  >
    <AppBar
      v-if="isPhone"
      back
      :back-label="__('My profile', null, 'Avisos del equipo')"
      :title="__('How I get notified', null, 'Avisos del equipo')"
      :bell="false"
    />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div class="mx-auto w-full max-w-2xl space-y-5 px-4 pb-28 pt-3 sm:px-6">
        <h1 v-if="!isPhone" class="text-2xl font-semibold text-ink-gray-9">
          {{ __('How I get notified', null, 'Avisos del equipo') }}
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
          <!-- This phone -->
          <ListGroup data-como-telefono>
            <div
              v-if="installed"
              class="flex min-h-14 items-center gap-3 px-4 py-2"
              data-como-instalada
            >
              <span
                class="lucide-circle-check size-5 flex-none text-ink-green-7"
                aria-hidden="true"
              />
              <span class="text-base text-ink-gray-9">{{
                __(
                  'Muelle is installed on this phone',
                  null,
                  'Avisos del equipo',
                )
              }}</span>
            </div>
            <div
              v-else-if="installAvailable"
              class="flex min-h-14 items-center gap-3 px-4 py-2"
            >
              <span
                class="lucide-download size-5 flex-none text-ink-gray-7"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                __('Install Muelle on this phone', null, 'Avisos del equipo')
              }}</span>
              <Button
                class="min-h-11"
                :label="__('Install', null, 'Avisos del equipo')"
                data-como-instalar
                @click="installApp"
              />
            </div>
            <ol
              v-else-if="apple"
              class="space-y-2 px-4 py-3 text-base text-ink-gray-9"
              data-como-iphone
            >
              <li class="flex items-center gap-3">
                <span
                  class="lucide-share size-5 flex-none text-ink-gray-7"
                  aria-hidden="true"
                />
                {{ __('1. In Safari, tap Share', null, 'Avisos del equipo') }}
              </li>
              <li class="flex items-center gap-3">
                <span
                  class="lucide-plus size-5 flex-none text-ink-gray-7"
                  aria-hidden="true"
                />
                {{ __('2. Add to Home Screen', null, 'Avisos del equipo') }}
              </li>
              <li class="flex items-center gap-3">
                <span
                  class="lucide-smartphone size-5 flex-none text-ink-gray-7"
                  aria-hidden="true"
                />
                {{
                  __(
                    '3. Open Muelle from its icon and come back here',
                    null,
                    'Avisos del equipo',
                  )
                }}
              </li>
            </ol>
            <div
              v-else
              class="flex min-h-14 items-center gap-3 px-4 py-2"
              data-como-menu
            >
              <span
                class="lucide-download size-5 flex-none text-ink-gray-7"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                __(
                  'Install Muelle from the browser menu: Install app or Add to Home screen',
                  null,
                  'Avisos del equipo',
                )
              }}</span>
            </div>

            <div class="px-4 py-2">
              <Switch
                :model-value="pushState === 'on'"
                :label="
                  __('Notifications on this phone', null, 'Avisos del equipo')
                "
                :disabled="pushBusy || !canPush || !page.canales.Push"
                data-como-push
                @update:model-value="togglePush"
              />
              <p
                v-if="pushProblem"
                class="pb-1 text-sm text-ink-gray-7"
                data-como-push-problema
              >
                {{ pushProblem }}
              </p>
            </div>
          </ListGroup>

          <!-- When I don't see it -->
          <ListGroup data-como-canal>
            <div class="px-4 py-3">
              <p class="text-base text-ink-gray-9" data-como-linea>
                {{ channelLine }}
              </p>
              <ChipRow
                v-if="page.cada_quien_elige"
                :label="__('My channel', null, 'Avisos del equipo')"
                :options="
                  channelOptions({
                    base: __(
                      'The one the owner set',
                      null,
                      'Avisos del equipo',
                    ),
                    linked: page.ligado,
                  })
                "
                :selected="[page.canal_propio || '']"
                testid="como-mi-canal"
                @pick="(keys) => saveMine(keys[0])"
              />
              <p
                v-if="unlinked"
                class="flex flex-wrap items-center gap-x-2 pt-1 text-sm text-ink-gray-7"
                data-como-sin-ligar
              >
                {{
                  __(
                    '{0} is not linked to your user.',
                    [unlinked],
                    'Avisos del equipo',
                  )
                }}
                <button
                  type="button"
                  class="press min-h-11 font-medium text-ink-gray-8 underline"
                  @click="askMuelle"
                >
                  {{ __('Ask Muelle', null, 'Avisos del equipo') }}
                </button>
              </p>
            </div>
          </ListGroup>

          <!-- My WhatsApp: the team's notices there when I am not in Muelle -->
          <ListGroup
            v-if="page.canales.WhatsApp && page.whatsapp"
            data-como-whatsapp
          >
            <div
              v-if="page.whatsapp.pendiente"
              class="flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2"
              data-como-wa-pendiente
            >
              <span
                class="lucide-message-circle size-5 flex-none text-ink-gray-7"
                aria-hidden="true"
              />
              <span class="min-w-40 flex-1 text-base text-ink-gray-9">{{
                linkQuestion(page.whatsapp.pendiente)
              }}</span>
              <div class="ml-auto flex flex-none gap-2">
                <Button
                  class="min-h-11"
                  variant="ghost"
                  :label="__('Not mine', null, 'Avisos del equipo')"
                  :loading="waBusy"
                  data-como-wa-no-ligar
                  @click="answerPending(false)"
                />
                <Button
                  class="min-h-11"
                  :label="__('Link', null, 'Avisos del equipo')"
                  :loading="waBusy"
                  data-como-wa-ligar
                  @click="answerPending(true)"
                />
              </div>
            </div>
            <div
              v-if="page.whatsapp.acepta"
              class="flex min-h-14 flex-wrap items-center gap-x-3 px-4 py-2"
              data-como-wa-acepta
            >
              <span
                class="lucide-circle-check size-5 flex-none text-ink-green-7"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                __('Notices on my WhatsApp', null, 'Avisos del equipo')
              }}</span>
              <Button
                class="min-h-11"
                variant="ghost"
                :label="__('Stop receiving them', null, 'Avisos del equipo')"
                :loading="waBusy"
                data-como-wa-dejar
                @click="stopWhatsApp"
              />
            </div>
            <div
              v-else-if="!page.whatsapp.pendiente"
              class="flex min-h-14 flex-wrap items-center gap-x-3 px-4 py-2"
              data-como-wa-alta
            >
              <span
                class="lucide-message-circle size-5 flex-none text-ink-gray-7"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
                __('Notices on my WhatsApp', null, 'Avisos del equipo')
              }}</span>
              <Button
                class="min-h-11"
                :label="__('Receive them', null, 'Avisos del equipo')"
                :disabled="!page.whatsapp.numero"
                :loading="waBusy"
                data-como-wa-recibir
                @click="startWhatsApp"
              />
              <p
                v-if="!page.whatsapp.numero"
                class="w-full pb-1 text-sm text-ink-gray-7"
              >
                {{
                  __(
                    'This business has no WhatsApp number connected yet.',
                    null,
                    'Avisos del equipo',
                  )
                }}
              </p>
            </div>
          </ListGroup>

          <!-- What reached me lately -->
          <ListGroup
            v-if="page.recientes.length"
            tag="ul"
            :aria-label="__('Latest notices', null, 'Avisos del equipo')"
            data-como-recientes
          >
            <li
              v-for="(row, i) in page.recientes"
              :key="i"
              class="flex min-h-14 items-center gap-3 px-4 py-2"
            >
              <span class="min-w-0 flex-1">
                <span class="block text-base text-ink-gray-9">{{
                  row.evento
                }}</span>
                <span class="block text-sm text-ink-gray-6">{{
                  stateLabel(row)
                }}</span>
              </span>
              <span class="num flex-none text-sm text-ink-gray-6">{{
                when(row.cuando)
              }}</span>
            </li>
          </ListGroup>
        </template>
      </div>
    </div>
    <BottomSheet
      v-if="waLink"
      v-model:open="waSheet"
      :title="__('Notices on my WhatsApp', null, 'Avisos del equipo')"
      @closed="waLink = null"
    >
      <div class="space-y-3 px-4 pb-4 text-center" data-como-wa-qr>
        <img
          v-if="waLink.qr"
          :src="waLink.qr"
          :alt="__('Code to scan with your phone', null, 'Avisos del equipo')"
          class="mx-auto size-56 rounded-5 bg-white p-2"
        />
        <p class="text-base text-ink-gray-9">
          {{
            __(
              'Scan it with your phone and send the message as it comes. It works for {0} minutes.',
              [waLink.minutos],
              'Avisos del equipo',
            )
          }}
        </p>
      </div>
      <template #actions>
        <Button
          variant="solid"
          class="min-h-11 w-full"
          :label="__('Open WhatsApp here', null, 'Avisos del equipo')"
          :href="waLink.url"
        />
      </template>
    </BottomSheet>
    <Fab
      v-if="page?.disponible && pushState === 'on'"
      :label="
        busy
          ? __('Sending…', null, 'Avisos del equipo')
          : __('Send me a test', null, 'Avisos del equipo')
      "
      icon="lucide-bell-ring"
      dock="extended"
      data-como-probar
      @click="tryNow"
    />
  </div>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Button, call, toast } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  EmptyState,
  Fab,
  ListGroup,
  Switch,
} from '@/components/ui'
import ChipRow from '@/components/asistente/ChipRow.vue'
import { openAssistant } from '@/components/assistant/useAssistant'
import { isMobile as isPhone } from '@/composables/breakpoint'
import {
  disablePush,
  enablePush,
  pushBusy,
  pushState,
  refreshPushState,
} from '@/composables/push'
import {
  installApp,
  installAvailable,
  watchInstallPrompt,
} from '@/composables/shellInstall'
import { errorText } from '@/utils/errorText'
import {
  channelLabel,
  channelOptions,
  isAppleMobile,
  isStandalone,
  linkQuestion,
  originLabel,
  quietLabel,
  stateLabel,
  waitLabel,
} from '@/utils/avisosEquipo'

const API = 'doco.docoutils.entrega.api.'
const page = ref(null)
const problem = ref('')
const busy = ref(false)
const installed = ref(isStandalone())
const apple = isAppleMobile()
const waBusy = ref(false)
const waLink = ref(null)
const waSheet = ref(false)
// After «Receive them» the page waits for the phone's message: the number it
// came from asks for a yes here before it is linked.
const WAIT_EVERY_MS = 5000
let waWaitUntil = 0
let waTimer = null

const canPush = computed(
  () => !['unsupported', 'unconfigured', 'denied'].includes(pushState.value),
)
const pushProblem = computed(() => {
  if (page.value?.canales && !page.value.canales.Push)
    return __(
      'The business has phone notifications off.',
      null,
      'Avisos del equipo',
    )
  if (pushState.value === 'denied')
    return __(
      'This browser blocked notifications: allow them in the site settings, then come back.',
      null,
      'Avisos del equipo',
    )
  if (pushState.value === 'unsupported')
    return apple && !installed.value
      ? __(
          'On an iPhone, install Muelle first (above) and open it from its icon.',
          null,
          'Avisos del equipo',
        )
      : __('This browser cannot show notifications.', null, 'Avisos del equipo')
  if (pushState.value === 'unconfigured')
    return __(
      'Notifications are not ready on this business yet.',
      null,
      'Avisos del equipo',
    )
  return ''
})

const channelLine = computed(() => {
  const p = page.value
  if (!p) return ''
  if (p.canal === 'None')
    return __(
      'When you do not see a notice, it waits for you in Muelle.',
      null,
      'Avisos del equipo',
    )
  return __(
    'Unread after {0}: {1} ({2}). Quiet hours: {3}.',
    [
      waitLabel(p.espera_minutos),
      channelLabel(p.canal),
      originLabel(p.origen),
      quietLabel(p.silencio),
    ],
    'Avisos del equipo',
  )
})

const unlinked = computed(() => {
  const p = page.value
  if (!p || p.canal === 'None' || p.canal === 'Email') return ''
  return p.ligado?.[p.canal] === false ? channelLabel(p.canal) : ''
})

function when(value) {
  const at = new Date(String(value || '').replace(' ', 'T'))
  if (Number.isNaN(at.getTime())) return ''
  return at.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })
}

async function load() {
  problem.value = ''
  try {
    page.value = await call(API + 'mi_pagina')
  } catch (error) {
    problem.value = errorText(
      error,
      __('This page could not open. Try again.', null, 'Avisos del equipo'),
    )
  }
}

onMounted(() => {
  watchInstallPrompt()
  refreshPushState()
  load()
  document.addEventListener('visibilitychange', onVisible)
})

onBeforeUnmount(() => {
  stopWaiting()
  document.removeEventListener('visibilitychange', onVisible)
})

async function togglePush(on) {
  if (on) await enablePush()
  else await disablePush()
  load()
}

async function saveMine(channel) {
  const before = page.value
  try {
    page.value = await call(API + 'guardar_mio', { canal: channel })
  } catch (error) {
    page.value = before
    toast.error(
      errorText(
        error,
        __('It was not saved. Try again.', null, 'Avisos del equipo'),
      ),
    )
  }
}

async function tryNow() {
  if (busy.value) return
  busy.value = true
  try {
    const answer = await call(API + 'probar')
    if (answer?.ok)
      toast.success(
        __('Sent: it arrives in a few seconds.', null, 'Avisos del equipo'),
      )
    else
      toast.error(
        answer?.razon ||
          __('It could not be sent. Try again.', null, 'Avisos del equipo'),
      )
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('It could not be sent. Try again.', null, 'Avisos del equipo'),
      ),
    )
  } finally {
    busy.value = false
  }
}

// On the phone the link opens WhatsApp with the message written; on a
// computer the same link shows as a QR for the phone to scan.
async function startWhatsApp() {
  if (waBusy.value) return
  waBusy.value = true
  try {
    const link = await call(API + 'whatsapp_enlace', {
      via: isPhone.value ? 'Enlace' : 'QR',
    })
    waitForPhone(link.minutos)
    if (isPhone.value) {
      window.location.href = link.url
    } else {
      waLink.value = link
      waSheet.value = true
    }
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('The link could not be made. Try again.', null, 'Avisos del equipo'),
      ),
    )
  } finally {
    waBusy.value = false
  }
}

function waitForPhone(minutes) {
  stopWaiting()
  waWaitUntil = Date.now() + (Number(minutes) || 30) * 60000
  waTimer = setInterval(checkPhone, WAIT_EVERY_MS)
}

function stopWaiting() {
  if (waTimer) clearInterval(waTimer)
  waTimer = null
}

async function checkPhone() {
  if (Date.now() > waWaitUntil) return stopWaiting()
  if (document.visibilityState !== 'visible') return
  try {
    const pending = await call(API + 'whatsapp_pendiente')
    if (!pending) return
    stopWaiting()
    waSheet.value = false
    await load()
  } catch {
    stopWaiting()
  }
}

async function answerPending(yes) {
  const pending = page.value?.whatsapp?.pendiente
  if (waBusy.value || !pending) return
  waBusy.value = true
  try {
    page.value = await call(
      API + (yes ? 'whatsapp_ligar' : 'whatsapp_no_ligar'),
      {
        pid: pending.id,
      },
    )
    if (yes) toast.success(__('Number linked.', null, 'Avisos del equipo'))
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('It was not saved. Try again.', null, 'Avisos del equipo'),
      ),
    )
    await load()
  } finally {
    waBusy.value = false
  }
}

function onVisible() {
  if (document.visibilityState === 'visible' && waTimer) checkPhone()
}

async function stopWhatsApp() {
  if (waBusy.value) return
  waBusy.value = true
  try {
    page.value = await call(API + 'whatsapp_dejar')
  } catch (error) {
    toast.error(
      errorText(
        error,
        __('It was not saved. Try again.', null, 'Avisos del equipo'),
      ),
    )
  } finally {
    waBusy.value = false
  }
}

function askMuelle() {
  openAssistant({
    text: __(
      'I want to link my {0} to get the team notices',
      [unlinked.value],
      'Avisos del equipo',
    ),
  })
}
</script>
