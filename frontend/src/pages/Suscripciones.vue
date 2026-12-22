<template>
  <!-- Gastos › Suscripciones: the payments that repeat (doco.workspaces.
       suscripciones). Each row is one subscription with its last charges and
       what is missing; a row opens it in a sheet with every charge (booked,
       in the bank, its CFDI), its two switches and «Cuadrar ahora». Below,
       the charges that repeat and are not a subscription yet, one tap away.
       Every change is the assistant's own «suscripcion» card, with «Deshacer». -->
  <div class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden">
    <AppBar
      :back="true"
      :back-label="__('Gastos', null, 'Gastos')"
      :context="__('Gastos', null, 'Gastos')"
      :title="__('Subscriptions you pay', null, 'Suscripciones')"
      @back="onBack"
    />

    <div class="min-h-0 flex-1 overflow-y-auto pb-28 sm:pb-12">
      <div class="mx-auto w-full max-w-3xl pt-2">
        <EmptyState
          v-if="guard"
          role="alert"
          state="error"
          :title="guard.title"
          :message="guard.detail"
          :action="__('Retry', null, 'Compras')"
          @action="load"
        />
        <EmptyState
          v-else-if="!loaded"
          role="status"
          state="loading"
          :title="__('Loading subscriptions…', null, 'Suscripciones')"
        />
        <template v-else>
          <EmptyState
            v-if="!rows.length && !candidates.length"
            :title="__('No subscriptions yet', null, 'Suscripciones')"
            :message="
              __(
                'A charge that repeats (an app, the internet, Meli+) becomes one from Compras › En línea or by asking the assistant.',
                null,
                'Suscripciones',
              )
            "
          />
          <ul
            v-if="rows.length"
            class="divide-y divide-outline-gray-1"
            data-testid="suscripciones"
          >
            <li v-for="row in rows" :key="row.name">
              <button
                type="button"
                class="press flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left active:bg-surface-gray-1 [@media(hover:hover)]:hover:bg-surface-gray-1"
                :data-suscripcion="row.name"
                @click="open(row.name)"
              >
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-base text-ink-gray-9">{{
                    row.titulo
                  }}</span>
                  <span class="block truncate text-sm text-ink-gray-6">{{
                    rowMeta(row)
                  }}</span>
                </span>
                <StatusChip
                  :label="rowChip(row).label"
                  :tone="rowChip(row).tone"
                />
              </button>
            </li>
          </ul>

          <section
            v-if="candidates.length"
            class="mt-4 px-4"
            aria-labelledby="suscripciones-candidatas"
          >
            <h2
              id="suscripciones-candidatas"
              class="pb-1 text-base font-semibold text-ink-gray-9"
            >
              {{ __('Charges that repeat', null, 'Suscripciones') }}
            </h2>
            <ul class="divide-y divide-outline-gray-1">
              <li
                v-for="c in candidates"
                :key="c.compra"
                class="flex min-h-14 items-center gap-3 py-2"
              >
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-base text-ink-gray-9">{{
                    c.titulo
                  }}</span>
                  <span class="block text-sm text-ink-gray-6">{{
                    __(
                      '{0} · charged {1} times · last {2}',
                      [money(c.monto), c.veces, c.ultimo],
                      'Suscripciones',
                    )
                  }}</span>
                </span>
                <button
                  v-if="boot?.can_create"
                  type="button"
                  :class="['press', BTN.tonal]"
                  @click="propose({ compra: c.compra })"
                >
                  {{ __('Make it a subscription', null, 'Suscripciones') }}
                </button>
              </li>
            </ul>
          </section>
        </template>
      </div>
    </div>

    <BottomSheet
      :open="sheet.open"
      :title="detail?.titulo || ''"
      :subtitle="
        detail ? rowMeta({ ...detail, proximo: detail.proximo_cargo }) : ''
      "
      @close="sheet.open = false"
    >
      <div v-if="detail" class="space-y-3 px-4 pb-2">
        <ul
          v-if="detail.falta?.length"
          class="space-y-1 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-9"
          role="status"
        >
          <li v-for="(line, i) in detail.falta" :key="i">{{ line }}</li>
        </ul>
        <ul class="divide-y divide-outline-gray-1">
          <li
            v-for="cargo in [...(detail.cargos || [])].reverse()"
            :key="cargo.fecha + cargo.monto"
            class="flex min-h-12 items-center gap-3 py-2"
          >
            <span class="min-w-0 flex-1">
              <span class="block text-base text-ink-gray-9"
                >{{ cargo.fecha }} · {{ money(cargo.monto) }}</span
              >
              <span class="block truncate text-sm text-ink-gray-6">{{
                [cargo.registrada_en, cargo.banco].filter(Boolean).join(' · ')
              }}</span>
            </span>
            <span
              v-for="mark in chargeMarks(cargo)"
              :key="mark.key"
              class="flex flex-none items-center gap-1 text-xs"
              :class="mark.on ? 'text-ink-green-8' : 'text-ink-gray-5'"
            >
              <span
                :class="[mark.on ? 'lucide-check' : 'lucide-minus', 'size-3.5']"
                aria-hidden="true"
              />
              {{ mark.label }}
            </span>
          </li>
        </ul>
        <div v-if="boot?.can_write" class="space-y-1">
          <div class="flex min-h-12 items-center gap-3">
            <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
              __('Books each charge by itself', null, 'Suscripciones')
            }}</span>
            <AjustesSwitch
              :model-value="detail.registra_sola"
              :label="__('Books each charge by itself', null, 'Suscripciones')"
              :disabled="sheet.busy"
              @update:model-value="
                (v) =>
                  propose(changeArgs(detail.suscripcion, { registra_sola: v }))
              "
            />
          </div>
          <div class="flex min-h-12 items-center gap-3">
            <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
              __('Active', null, 'Suscripciones')
            }}</span>
            <AjustesSwitch
              :model-value="detail.activa"
              :label="__('Active', null, 'Suscripciones')"
              :disabled="sheet.busy"
              @update:model-value="
                (v) => propose(changeArgs(detail.suscripcion, { activa: v }))
              "
            />
          </div>
        </div>
      </div>
      <template #actions>
        <button
          type="button"
          :class="['press', BTN.text]"
          @click="sheet.open = false"
        >
          {{ __('Close', null, 'Suscripciones') }}
        </button>
        <button
          v-if="boot?.can_write && detail"
          type="button"
          :class="['press', BTN.filled]"
          :disabled="sheet.busy"
          @click="propose({ suscripcion: detail.suscripcion })"
        >
          {{ __('Put it in order now', null, 'Suscripciones') }}
        </button>
      </template>
    </BottomSheet>

    <BottomSheet
      :open="card.open"
      :title="__('Confirm', null, 'Suscripciones')"
      @close="card.open = false"
    >
      <div class="space-y-2 px-4 pb-2">
        <p
          v-for="(line, i) in card.lines"
          :key="i"
          class="text-base"
          :class="line.error ? 'text-ink-red-7' : 'text-ink-gray-9'"
        >
          {{ line.error || line.label }}
        </p>
        <p v-if="card.problem" role="alert" class="text-sm text-ink-red-7">
          {{ card.problem }}
        </p>
      </div>
      <template #actions>
        <button
          type="button"
          :class="['press', BTN.text]"
          @click="card.open = false"
        >
          {{ __('Cancel', null, 'Compras') }}
        </button>
        <button
          type="button"
          :class="['press', BTN.filled]"
          :disabled="card.busy || !card.lines.some((l) => !l.error)"
          data-suscripcion-aplicar
          @click="confirm"
        >
          {{ __('Do it', null, 'Suscripciones') }}
        </button>
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { AppBar, BottomSheet, EmptyState, StatusChip } from '@/components/ui'
import AjustesSwitch from '@/components/ajustes/AjustesSwitch.vue'
import { BTN } from '@/documentos/tools'
import {
  comprasApi,
  money,
  problemOf,
  requestId,
} from '@/composables/useCompras'
import {
  API,
  changeArgs,
  chargeMarks,
  rowChip,
  rowMeta,
} from '@/utils/suscripciones'

const router = useRouter()
const boot = ref(null)
const rows = ref([])
const candidates = ref([])
const loaded = ref(false)
const guard = ref(null)
const detail = ref(null)
const sheet = reactive({ open: false, busy: false })
const card = reactive({
  open: false,
  busy: false,
  lines: [],
  args: null,
  rid: '',
  problem: '',
})

function onBack(event) {
  event?.preventDefault?.()
  router.push({ name: 'Gastos' })
}

async function load() {
  guard.value = null
  try {
    boot.value = await comprasApi(API + 'bootstrap')
    if (!boot.value?.available || !boot.value?.can_read) {
      guard.value = {
        title: __(
          'Subscriptions are not available here',
          null,
          'Suscripciones',
        ),
        detail: '',
      }
      return
    }
    rows.value = await comprasApi(API + 'lista')
    candidates.value = boot.value.candidatas || []
  } catch (error) {
    guard.value = problemOf(error)
  } finally {
    loaded.value = true
  }
}

async function open(name) {
  sheet.busy = true
  try {
    detail.value = await comprasApi(API + 'detalle', { name })
    sheet.open = true
  } catch (error) {
    toast.error(problemOf(error).detail)
  } finally {
    sheet.busy = false
  }
}

async function propose(args) {
  Object.assign(card, {
    open: true,
    busy: true,
    lines: [],
    args,
    rid: requestId(),
    problem: '',
  })
  try {
    const got = await comprasApi(API + 'preview', { peticion: args })
    card.lines = got.lines || []
  } catch (error) {
    card.problem = problemOf(error).detail
  } finally {
    card.busy = false
  }
}

async function confirm() {
  card.busy = true
  try {
    const got = await comprasApi(API + 'apply', {
      peticion: card.args,
      request_id: card.rid,
    })
    card.open = false
    const action = got.action
    toast.success(String(got.receipt || '').split('\n')[0], {
      action: action
        ? {
            label: __('Undo', null, 'Suscripciones'),
            onClick: () => undo(action),
          }
        : undefined,
      duration: 8000,
    })
    await load()
    if (sheet.open && detail.value) await open(detail.value.suscripcion)
  } catch (error) {
    card.problem = problemOf(error).detail
  } finally {
    card.busy = false
  }
}

async function undo(action) {
  try {
    const got = await comprasApi(API + 'undo', { action })
    toast.success(String(got.receipt || ''))
    await load()
  } catch (error) {
    toast.error(problemOf(error).detail)
  }
}

onMounted(load)
</script>
