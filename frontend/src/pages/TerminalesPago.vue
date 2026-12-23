<template>
  <!-- Ajustes del negocio › Terminales de pago (/crm/negocio/terminales): can I
       charge cards? With readers paired, whether they are ready and what the
       one that is not needs; with none, which one the shop has; on a shop
       without the app, how it gets it. A code scanned here is a reader's
       serial. Server: crm.api.terminales and payment_terminals.api.pairing. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-terminales-pago
  >
    <AppBar
      :back="{ name: 'AjustesNegocio' }"
      :back-label="__('Business settings')"
      :context="__('Business settings')"
      :title="__('Payment terminals', null, 'Ajustes del negocio')"
      :bell="isPhone"
    />
    <div class="min-h-0 flex-1 overflow-y-auto pb-28">
      <EmptyState
        v-if="failure"
        v-bind="failure"
        data-terminales-error
        @action="load"
      />
      <EmptyState
        v-else-if="!page"
        state="loading"
        :title="__('Looking for your terminals…', null, 'Conexiones')"
      />
      <EmptyState
        v-else-if="setup"
        :title="
          __('Your shop has no payment terminals yet', null, 'Conexiones')
        "
        :message="setup.message"
        :data-terminales-falta="page.setup"
      >
        <Button
          v-if="setup.action"
          variant="solid"
          class="min-h-11"
          :label="setup.action"
          data-terminales-siguiente
          @click="setup.go"
        />
      </EmptyState>
      <div v-else class="mx-auto w-full max-w-3xl px-4 pt-1 sm:px-6">
        <h2
          class="title-face pb-4 text-3xl font-semibold leading-tight [text-wrap:balance]"
          :class="TONE[verdict.tone]"
          data-terminales-respuesta
        >
          {{ verdict.title }}
        </h2>

        <ListGroup
          v-if="!terms.length"
          :aria-label="__('Which one do you have?', null, 'Conexiones')"
          role="group"
          data-terminales-proveedores
        >
          <button
            v-for="maker in makers"
            :key="maker.key"
            type="button"
            class="state-layer flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left"
            :data-proveedor-emparejar="maker.key"
            @click="pair({ provider: maker.key })"
          >
            <span
              class="size-6 flex-none text-ink-gray-7"
              :class="
                isBankOwn(maker) ? 'lucide-landmark' : 'lucide-credit-card'
              "
              aria-hidden="true"
            />
            <span class="min-w-0 flex-1">
              <span class="block text-base font-medium text-ink-gray-9">{{
                makerLabel(maker)
              }}</span>
              <span
                class="block text-sm text-[var(--muelle-on-surface-variant)]"
                >{{
                  isBankOwn(maker)
                    ? __(
                        'You charge on it and type its approval at the register',
                        null,
                        'Conexiones',
                      )
                    : __('The register sends it the amount', null, 'Conexiones')
                }}</span
              >
            </span>
            <span
              class="lucide-chevron-right size-5 flex-none text-ink-gray-7"
              aria-hidden="true"
            />
          </button>
        </ListGroup>

        <ListGroup v-else tag="ul" data-terminales-lista>
          <li
            v-for="term in terms"
            :key="term.name"
            class="px-4 py-3"
            :data-terminal-row="term.name"
          >
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="press -mx-2 min-w-0 flex-1 rounded-4 px-2 py-1 text-left"
                :data-terminal-editar="term.name"
                @click="edit(term)"
              >
                <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span
                    class="min-w-0 break-words text-base font-medium text-ink-gray-9"
                    >{{ term.label }}</span
                  >
                  <StatusChip
                    :label="readerState(term).label"
                    :tone="readerState(term).tone"
                    :data-terminal-estado="term.name"
                  />
                </span>
                <span
                  class="mt-0.5 block break-words text-sm text-[var(--muelle-on-surface-variant)]"
                  >{{ readerLine(term) }}</span
                >
              </button>
              <Button
                v-if="!readerState(term).account"
                class="min-h-11 flex-none"
                :label="__('Test', null, 'Conexiones')"
                :loading="testing.has(term.name)"
                :data-terminal-probar="term.name"
                @click="test(term)"
              />
            </div>
            <div
              v-if="readerState(term).account"
              class="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-base text-ink-amber-8"
              :data-terminal-cuenta="term.name"
            >
              <span class="min-w-0 flex-1 basis-56">{{
                __(
                  'Your {0} account is not connected to Muelle yet: we connect it with you.',
                  [makerLabel(term)],
                  'Conexiones',
                )
              }}</span>
              <Button
                class="min-h-11"
                :label="__('Ask for help', null, 'Conexiones')"
                @click="openHelpSheet"
              />
            </div>
            <p
              v-else-if="results[term.name]"
              role="status"
              class="mt-2 text-base"
              :class="
                results[term.name].ok ? 'text-ink-green-8' : 'text-ink-amber-8'
              "
              :data-terminal-guia="term.name"
            >
              {{ results[term.name].words }}
            </p>
          </li>
        </ListGroup>
      </div>
    </div>

    <Fab
      v-if="terms.length"
      :label="__('Pair a terminal', null, 'Conexiones')"
      data-terminales-abrir-emparejar
      @click="pair()"
    />
    <TerminalSheet
      v-if="mounted"
      v-model:open="open"
      :page="page"
      :term="editing"
      :start="start"
      @saved="onSaved"
      @scan="scanSerial"
    />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  Button,
  EmptyState,
  Fab,
  ListGroup,
  StatusChip,
} from '@/components/ui'
import { claimScans, openScan } from '@/components/escaneo/scanDoor'
import {
  isBankOwn,
  makerLabel,
  readerLine,
  readerState,
  readersAnswer,
} from '@/components/negocio/terminales'
import { openHelpSheet } from '@/components/shell/helpDoor'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { errorText } from '@/utils/errorText'
import { readFailure } from '@/utils/readFailure'

const TerminalSheet = defineAsyncComponent(
  () => import('@/components/negocio/TerminalSheet.vue'),
)
const API = 'payment_terminals.api.pairing.'
const TONE = {
  neutral: 'text-ink-gray-9',
  warning: 'text-ink-amber-8',
  danger: 'text-ink-red-7',
}

const router = useRouter()
const page = ref(null)
const failure = ref(null)
const mounted = ref(false)
const open = ref(false)
const editing = ref(null)
const start = ref({})
const testing = reactive(new Set())
// what the last test of each reader said: { ok, words }
const results = reactive({})

const terms = computed(() => page.value?.terminals || [])
const makers = computed(() =>
  (page.value?.providers || []).filter((row) => row.available !== false),
)
// The app is missing: the one step that brings it, by who can take it.
const setup = computed(
  () =>
    ({
      me: {
        message: __(
          'Turn on the «Payment terminals» app and pair your reader here.',
          null,
          'Conexiones',
        ),
        action: __('Open Apps', null, 'Conexiones'),
        go: () => router.push({ name: 'Cuenta', query: { tab: 'tienda' } }),
      },
      owner: {
        message: __(
          'Ask whoever manages the Muelle account to turn on the «Payment terminals» app.',
          null,
          'Conexiones',
        ),
      },
      muelle: {
        message: __(
          'We turn them on with you, and you pair your reader here.',
          null,
          'Conexiones',
        ),
        action: __('Ask for help', null, 'Conexiones'),
        go: openHelpSheet,
      },
    })[page.value?.setup],
)
const verdict = computed(() =>
  terms.value.length
    ? readersAnswer(terms.value)
    : {
        tone: 'neutral',
        title: __('Which terminal do you have?', null, 'Conexiones'),
      },
)

function show(term, from) {
  editing.value = term
  start.value = from
  mounted.value = true
  open.value = true
}
const pair = (from = {}) => show(null, from)
const edit = (term) => show(term, {})

// One sheet at a time: the pairing steps aside for the camera and comes back
// with the serial it read.
let scanningFor = ''
async function scanSerial(provider) {
  scanningFor = provider
  open.value = false
  await openScan()
  if (!open.value && scanningFor) pair({ provider: scanningFor })
  scanningFor = ''
}
claimScans((code) => {
  if (setup.value) return
  const provider = scanningFor || start.value.provider
  scanningFor = ''
  pair({ provider, serial: String(code).trim() })
})

async function load() {
  failure.value = null
  try {
    page.value = await call('crm.api.terminales.page')
  } catch (error) {
    if (!page.value)
      failure.value = readFailure(error, {
        // the server would list role names here
        ask: __(
          'Terminals are paired by an administrator or whoever manages the registers: ask them, or the owner.',
          null,
          'Conexiones',
        ),
      })
  }
}

/** Puts a reader's fresh state in the list, or adds it. */
function place(term) {
  if (!term?.name || !page.value) return
  const list = page.value.terminals
  const at = list.findIndex((row) => row.name === term.name)
  if (at < 0) list.push(term)
  else list[at] = term
}

async function test(term) {
  testing.add(term.name)
  try {
    const answer = await call(`${API}probar_terminal`, {
      terminal_name: term.name,
    })
    results[term.name] = { ok: Boolean(answer?.ok), words: answer?.guidance }
    place(answer?.terminal)
  } catch (error) {
    results[term.name] = {
      ok: false,
      words: errorText(
        error,
        __('It could not be tested. Try again.', null, 'Conexiones'),
      ),
    }
  } finally {
    testing.delete(term.name)
  }
}

// A reader just paired is tested right away: the test charges nothing and it is
// the next thing anyone does.
function onSaved(term, isNew) {
  place(term)
  if (isNew && term && !readerState(term).account) test(term)
  else load()
}
onMounted(load)
</script>
