<template>
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-cobros-ajustes
  >
    <AppBar
      :back="{ name: 'AjustesNegocio' }"
      :back-label="__('Business settings')"
      :context="__('Business settings')"
      :title="__('Collections', null, 'Ajustes del negocio')"
      :bell="isPhone"
    />
    <div class="min-h-0 flex-1 overflow-y-auto pb-16">
      <EmptyState
        v-if="failure"
        v-bind="failure"
        data-cobros-error
        @action="load"
      />
      <EmptyState
        v-else-if="!page"
        state="loading"
        :title="__('Loading collection settings…', null, CTX)"
      />
      <div v-else class="mx-auto w-full max-w-3xl space-y-6 px-4 pt-3 sm:px-6">
        <p
          v-if="problem"
          role="alert"
          class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          data-cobros-problema
        >
          {{ problem }}
        </p>

        <section aria-labelledby="cobros-avisos-titulo" data-cobros-avisos>
          <div
            class="flex flex-wrap items-center justify-between gap-3 rounded-7 border border-outline-gray-2 bg-surface-gray-1 px-4 py-3"
          >
            <div class="min-w-0 flex-1">
              <h2
                id="cobros-avisos-titulo"
                class="text-base font-semibold text-ink-gray-9"
              >
                {{ __('Bank notices', null, CTX) }}
              </h2>
              <p class="mt-0.5 text-sm text-ink-gray-6">
                {{ bankNoticeLine }}
              </p>
            </div>
            <RouterLink
              to="/bancos/avisos"
              class="press inline-flex min-h-11 items-center gap-1 rounded-6 px-3 text-sm font-medium text-ink-gray-8"
              data-cobros-ir-avisos
            >
              {{ __('View bank notices', null, CTX) }}
              <span class="lucide-chevron-right size-4" aria-hidden="true" />
            </RouterLink>
          </div>
        </section>

        <section aria-labelledby="cobros-rieles-titulo" data-cobros-rieles>
          <div class="mb-2 flex items-baseline justify-between gap-2">
            <h2
              id="cobros-rieles-titulo"
              class="text-sm font-semibold text-ink-gray-7"
            >
              {{ __('Remote references by gateway', null, CTX) }}
            </h2>
            <span class="text-sm text-ink-gray-6" data-cobros-activos>
              {{
                activeCount
                  ? __('{0} active', [activeCount], CTX)
                  : __('All off', null, CTX)
              }}
            </span>
          </div>
          <p class="mb-3 text-sm text-ink-gray-6">
            {{
              __(
                'Turn on only the methods your account supports. All start off.',
                null,
                CTX,
              )
            }}
          </p>

          <div class="space-y-3">
            <article
              v-for="rail in rails"
              :key="rail.clave"
              class="rounded-7 border border-outline-gray-2 bg-surface-base"
              :data-cobros-riel="rail.clave"
            >
              <header
                class="flex items-center justify-between gap-3 border-b border-outline-gray-1 px-4 py-3"
              >
                <div class="min-w-0 flex-1">
                  <h3 class="text-base font-semibold text-ink-gray-9">
                    {{ rail.etiqueta }}
                  </h3>
                  <p
                    v-if="rail.motivo"
                    class="mt-0.5 text-sm text-ink-gray-6"
                    :data-cobros-riel-motivo="rail.clave"
                  >
                    {{ rail.motivo }}
                  </p>
                </div>
                <StatusChip
                  :label="railBadgeLabel(rail)"
                  :tone="railStatus(rail).tone"
                  :data-cobros-riel-estado="rail.clave"
                />
              </header>

              <ul class="divide-y divide-outline-gray-1">
                <li
                  v-for="method in rail.metodos || []"
                  :key="`${rail.clave}:${method.clave}`"
                  class="flex min-h-14 items-center gap-3 px-4 py-3"
                  :data-cobros-metodo="`${rail.clave}:${method.clave}`"
                >
                  <label
                    :for="`cobro-${rail.clave}-${method.clave}`"
                    class="flex min-w-0 flex-1 flex-col"
                  >
                    <span class="text-base text-ink-gray-9">{{
                      method.etiqueta
                    }}</span>
                    <span class="text-sm text-ink-gray-6">{{
                      method.motivo || method.detalle
                    }}</span>
                  </label>
                  <AjustesSwitch
                    :id="`cobro-${rail.clave}-${method.clave}`"
                    :model-value="Boolean(method.activo)"
                    :label="`${method.etiqueta} (${rail.etiqueta})`"
                    :disabled="methodDisabled(rail, method, busyKey)"
                    @update:model-value="
                      (val) => toggleMethod(rail, method, val)
                    "
                  />
                </li>
              </ul>
            </article>
          </div>
        </section>

        <section
          aria-labelledby="cobros-reglas-titulo"
          class="rounded-7 border border-outline-gray-2 bg-surface-base p-4"
          data-cobros-reglas
        >
          <h2
            id="cobros-reglas-titulo"
            class="text-sm font-semibold text-ink-gray-7"
          >
            {{ __('When a payment arrives after expiring', null, CTX) }}
          </h2>
          <Segmented
            class="mt-2"
            :label="__('Late payment policy', null, CTX)"
            :model-value="page.pago_tardio"
            :options="latePolicyOptions"
            @update:model-value="saveLatePolicy"
          />
          <p class="mt-2 text-sm text-ink-gray-6">
            {{
              page.pago_tardio === 'Aplicar si sigue abierto'
                ? __(
                    'If the document still has that balance open, the payment is booked automatically.',
                    null,
                    CTX,
                  )
                : __(
                    'The payment stays for review so nobody books a closed charge by mistake.',
                    null,
                    CTX,
                  )
            }}
          </p>
        </section>

        <section aria-labelledby="cobros-tarjetas-titulo" data-cobros-tarjetas>
          <h2
            id="cobros-tarjetas-titulo"
            class="text-sm font-semibold text-ink-gray-7"
          >
            {{ __('Accounts and cards that receive transfers', null, CTX) }}
          </h2>
          <p class="mt-0.5 text-sm text-ink-gray-6">
            {{
              __(
                'Add the debit cards customers transfer to so Muelle checks those deposits too.',
                null,
                CTX,
              )
            }}
          </p>

          <ul
            v-if="accounts.length"
            class="mt-2 divide-y divide-outline-gray-1 rounded-7 border border-outline-gray-2 bg-surface-base"
          >
            <li
              v-for="cuenta in accounts"
              :key="cuenta.bank_account"
              class="px-4 py-3"
              :data-cobros-cuenta="cuenta.bank_account"
            >
              <div class="flex min-h-10 items-center gap-3">
                <span
                  class="lucide-landmark size-5 flex-none text-ink-gray-7"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1">
                  <span class="block break-words text-base text-ink-gray-9">{{
                    cuenta.nombre
                  }}</span>
                  <span class="block text-sm text-ink-gray-6">
                    {{ bancoCorto(cuenta.banco) }} · CLABE {{ cuenta.ultimos }}
                  </span>
                </span>
              </div>

              <div class="mt-2 flex flex-wrap items-center gap-2 pl-8">
                <span
                  v-for="(t, i) in cuenta.tarjetas || []"
                  :key="t"
                  class="num inline-flex min-h-9 items-center gap-1 rounded-4 bg-surface-gray-2 pl-3 text-sm text-ink-gray-8"
                  :data-cobros-tarjeta="t"
                >
                  {{ __('Card {0}', [t], CTX) }}
                  <button
                    v-if="removing !== `${cuenta.bank_account}:${i}`"
                    type="button"
                    class="press grid size-9 place-items-center rounded-full text-ink-gray-6"
                    :aria-label="__('Remove card {0}', [t], CTX)"
                    :title="__('Remove card {0}', [t], CTX)"
                    @click="removing = `${cuenta.bank_account}:${i}`"
                  >
                    <span class="lucide-x size-4" aria-hidden="true" />
                  </button>
                  <button
                    v-else
                    type="button"
                    class="press min-h-9 rounded-full px-3 text-sm font-medium text-ink-red-7"
                    data-cobros-quitar-tarjeta
                    @click="removeCard(cuenta, i)"
                  >
                    {{ __('Remove', null, CTX) }}
                  </button>
                </span>
                <button
                  v-if="cardFor !== cuenta.bank_account"
                  type="button"
                  class="press inline-flex min-h-9 items-center gap-1 rounded-full px-2 text-sm font-medium text-ink-gray-8"
                  :data-cobros-nueva-tarjeta="cuenta.bank_account"
                  @click="startCard(cuenta.bank_account)"
                >
                  <span class="lucide-plus size-4" aria-hidden="true" />
                  {{ __('Card', null, CTX) }}
                </button>
              </div>

              <form
                v-if="cardFor === cuenta.bank_account"
                class="mt-2 space-y-2 pl-8"
                @submit.prevent="addCard(cuenta)"
              >
                <input
                  v-model="cardText"
                  inputmode="numeric"
                  autocomplete="off"
                  class="num min-h-12 w-full rounded-6 border border-outline-gray-2 bg-surface-base px-3 text-base tracking-wide text-ink-gray-9"
                  :placeholder="__('16 digits', null, CTX)"
                  :aria-label="__('Card number', null, CTX)"
                  data-cobros-tarjeta-input
                />
                <p v-if="cardHint" class="text-sm" :class="cardHint.tone">
                  {{ cardHint.text }}
                </p>
                <div class="flex gap-2">
                  <Button
                    class="min-h-11 flex-1"
                    :label="__('Cancel', null, CTX)"
                    @click="cardFor = ''"
                  />
                  <Button
                    class="min-h-11 flex-1"
                    variant="solid"
                    :label="__('Save card', null, CTX)"
                    :disabled="!cardOk"
                    :loading="savingCards"
                    data-cobros-guardar-tarjeta
                    @click="addCard(cuenta)"
                  />
                </div>
              </form>
            </li>
          </ul>
          <p
            v-else
            class="mt-2 text-sm text-ink-gray-6"
            data-cobros-sin-cuentas
          >
            {{
              __(
                'No receiving bank account has a CLABE yet. Add one in Banks › Transfers.',
                null,
                CTX,
              )
            }}
          </p>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { Button } from 'frappe-ui'
import { AppBar, EmptyState, Segmented, StatusChip } from '@/components/ui'
import AjustesSwitch from '@/components/ajustes/AjustesSwitch.vue'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { errorText } from '@/utils/errorText'
import { readFailure } from '@/utils/readFailure'
import {
  activeMethodsCount,
  cobrosApi,
  methodDisabled,
  nextCardsWith,
  nextCardsWithout,
  railStatus,
} from '@/components/dinero/cobrosAjustes'
import {
  bancoCorto,
  tarjetaEnGrupos,
  tarjetaValida,
  transferenciasApi,
} from '@/components/dinero/transferencias'

const CTX = 'Cobros'

const page = ref(null)
const failure = ref(null)
const problem = ref('')
const busyKey = ref('')
const savingCards = ref(false)
const cardFor = ref('')
const cardText = ref('')
const removing = ref('')

const rails = computed(() => page.value?.rieles || [])
const activeCount = computed(() => activeMethodsCount(rails.value))
const accounts = computed(() => page.value?.transferencias?.cuentas || [])

const bankNoticeLine = computed(() => {
  const notices = page.value?.avisos_banco || {}
  if (notices.cuentas_con_avisos) {
    return __(
      'Reading notices on {0} account(s) with {1} card(s) registered.',
      [notices.cuentas_con_avisos, notices.tarjetas || 0],
      CTX,
    )
  }
  if (notices.cuentas) {
    return __(
      '{0} receiving account(s) ready; turn on bank notices to match deposits as they arrive.',
      [notices.cuentas],
      CTX,
    )
  }
  return __(
    'Connect a receiving account and bank notices so deposits match automatically.',
    null,
    CTX,
  )
})

const latePolicyOptions = computed(() => [
  { value: 'Revisar siempre', label: __('Always review', null, CTX) },
  {
    value: 'Aplicar si sigue abierto',
    label: __('Book if still open', null, CTX),
  },
])

function railBadgeLabel(rail) {
  const state = railStatus(rail).key
  if (state === 'not_installed') return __('Not installed', null, CTX)
  if (state === 'disconnected') return __('Not connected', null, CTX)
  if (state === 'active') return __('Active', null, CTX)
  return __('Off', null, CTX)
}

const cardDigits = computed(() => cardText.value.replace(/\D/g, ''))
const cardOk = computed(() => tarjetaValida(cardDigits.value))
const cardHint = computed(() => {
  const n = cardDigits.value.length
  if (!n) return null
  if (n < 16)
    return {
      text: __(
        '{0} · {1} digits left',
        [tarjetaEnGrupos(cardDigits.value), 16 - n],
        CTX,
      ),
      tone: 'text-ink-gray-6',
    }
  if (n > 16)
    return {
      text: __('A card has 16 digits.', null, CTX),
      tone: 'text-ink-red-7',
    }
  return cardOk.value
    ? {
        text: __('{0} · valid', [tarjetaEnGrupos(cardDigits.value)], CTX),
        tone: 'text-ink-green-7',
      }
    : {
        text: __(
          'The last digit does not match: check the card number.',
          null,
          CTX,
        ),
        tone: 'text-ink-red-7',
      }
})

async function load() {
  failure.value = null
  problem.value = ''
  try {
    page.value = await cobrosApi('ajustes_cobros')
  } catch (error) {
    if (!page.value) {
      failure.value = readFailure(error, {
        ask: __('Only the owner can open collection settings.', null, CTX),
      })
    } else {
      problem.value = errorText(
        error,
        __('Collection settings could not be loaded. Try again.', null, CTX),
      )
    }
  }
}

async function toggleMethod(rail, method, value) {
  const key = `${rail.clave}:${method.clave}`
  busyKey.value = key
  problem.value = ''
  try {
    page.value = await cobrosApi('guardar_metodo_cobro', {
      riel: rail.clave,
      metodo: method.clave,
      activo: value ? 1 : 0,
    })
  } catch (error) {
    problem.value = errorText(
      error,
      __('That collection method could not be updated. Try again.', null, CTX),
    )
  } finally {
    busyKey.value = ''
  }
}

async function saveLatePolicy(value) {
  if (!value || value === page.value?.pago_tardio) return
  problem.value = ''
  try {
    page.value = await cobrosApi('guardar_reglas_cobro', {
      pago_tardio: value,
    })
  } catch (error) {
    problem.value = errorText(
      error,
      __('That rule could not be saved. Try again.', null, CTX),
    )
  }
}

function startCard(bankAccount) {
  removing.value = ''
  cardFor.value = bankAccount
  cardText.value = ''
}

async function saveCards(cuenta, numeros) {
  savingCards.value = true
  problem.value = ''
  try {
    const updated = await transferenciasApi('guardar_tarjetas', {
      bank_account: cuenta.bank_account,
      numeros,
    })
    if (page.value) {
      page.value = {
        ...page.value,
        transferencias: updated,
      }
    }
    return true
  } catch (error) {
    problem.value = errorText(
      error,
      __('The card could not be saved. Try again.', null, CTX),
    )
    return false
  } finally {
    savingCards.value = false
  }
}

async function addCard(cuenta) {
  if (!cardOk.value) return
  const next = nextCardsWith(cuenta.tarjetas_completas || [], cardDigits.value)
  if (await saveCards(cuenta, next)) {
    cardFor.value = ''
    cardText.value = ''
  }
}

async function removeCard(cuenta, index) {
  const next = nextCardsWithout(cuenta.tarjetas_completas || [], index)
  await saveCards(cuenta, next)
  removing.value = ''
}

onMounted(load)
</script>
