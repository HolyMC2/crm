<template>
  <!-- Ajustes del negocio › Módulos por giro (/crm/negocio/modulos): what the
       shop does. Each trade is one switch that answers at the tap; one that is
       on unfolds the documents it brings, each with its «nuevo». A trade whose
       app is off leads to where apps are switched on. Someone who may not
       change it reads who can. Server: doco.workspaces.perfiles_giro. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-perfiles-giro
  >
    <AppBar
      :back="{ name: 'AjustesNegocio' }"
      :back-label="__('Business settings')"
      :context="__('Business settings')"
      :title="__('Modules by industry')"
      :bell="isPhone"
    />
    <div class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <EmptyState
        v-if="failure"
        v-bind="failure"
        data-perfiles-error
        @action="load"
      />
      <EmptyState
        v-else-if="!page"
        state="loading"
        :title="__('Reading what your shop does…', null, 'Conexiones')"
      />
      <div v-else class="mx-auto w-full max-w-3xl px-4 pt-1 sm:px-6">
        <h2
          class="title-face pb-4 text-3xl font-semibold leading-tight text-ink-gray-9 [text-wrap:balance]"
          data-perfiles-respuesta
        >
          {{ headline }}
        </h2>
        <p
          v-if="!page.puede_cambiar"
          class="-mt-2 mb-4 flex items-center gap-2 text-base text-[var(--muelle-on-surface-variant)]"
          data-perfiles-solo-lectura
        >
          <span class="lucide-lock size-5 flex-none" aria-hidden="true" />
          {{
            __(
              'The owner or an administrator changes this: ask them.',
              null,
              'Conexiones',
            )
          }}
        </p>

        <ListGroup
          tag="ul"
          :aria-label="__('What the shop does', null, 'Conexiones')"
          data-perfiles-lista
        >
          <li
            v-for="trade in ready"
            :key="trade.key"
            :data-perfil-card="trade.key"
          >
            <div class="flex min-h-16 items-center gap-3 py-2 pl-4 pr-3">
              <span
                :class="[trade.icon, 'size-6 flex-none text-ink-gray-7']"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block text-base font-medium text-ink-gray-9">{{
                  trade.label
                }}</span>
                <span
                  class="block text-sm text-[var(--muelle-on-surface-variant)]"
                  >{{ trade.brings }}</span
                >
              </span>
              <Switch
                v-if="page.puede_cambiar"
                :model-value="trade.on"
                :aria-label="trade.label"
                :data-perfil-switch="trade.key"
                @update:model-value="(value) => set(trade, value)"
              />
              <StatusChip
                v-else-if="trade.on"
                :label="__('On', null, 'Conexiones')"
                tone="success"
                :data-perfil-estado="trade.key"
              />
            </div>
            <ExpandTransition>
              <div v-if="trade.on && trade.documents.length">
                <div
                  v-for="doc in trade.documents"
                  :key="doc.doctype"
                  class="flex items-center gap-1 border-t border-outline-gray-1 pr-2"
                  :data-doctype-row="doc.doctype"
                >
                  <ListRow
                    class="min-w-0 flex-1"
                    :icon="iconOf(doc.icon, 'lucide-file-text')"
                    :title="doc.label"
                    :to="{ path: inApp(doc.route, floor(doc)) }"
                    :data-doctype-link="doc.doctype"
                  />
                  <RouterLink
                    v-if="doc.quick_create?.route"
                    :to="{
                      path: inApp(
                        doc.quick_create.route,
                        `${inApp(doc.route, floor(doc))}/nuevo`,
                      ),
                    }"
                    class="press flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-8"
                    :aria-label="doc.quick_create.label || __('New')"
                    :title="doc.quick_create.label || __('New')"
                    :data-doctype-nuevo="doc.doctype"
                  >
                    <span class="lucide-plus size-5" aria-hidden="true" />
                  </RouterLink>
                </div>
              </div>
            </ExpandTransition>
          </li>
        </ListGroup>

        <template v-if="waiting.length">
          <p
            class="mb-2 mt-6 text-base text-[var(--muelle-on-surface-variant)]"
          >
            {{ __('These need their app first', null, 'Conexiones') }}
          </p>
          <ListGroup tag="ul" data-perfiles-sin-app>
            <li
              v-for="trade in waiting"
              :key="trade.key"
              class="flex min-h-16 items-center gap-3 py-2 pl-4 pr-3"
              :data-perfil-card="trade.key"
            >
              <span
                :class="[trade.icon, 'size-6 flex-none text-ink-gray-7']"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block text-base font-medium text-ink-gray-9">{{
                  trade.label
                }}</span>
                <span
                  class="block text-sm text-[var(--muelle-on-surface-variant)]"
                  >{{ trade.brings }}</span
                >
              </span>
              <Button
                v-if="page.puede_cambiar"
                class="min-h-11"
                :label="__('See the app', null, 'Conexiones')"
                :data-perfil-app="trade.key"
                @click="
                  router.push({ name: 'Cuenta', query: { tab: 'tienda' } })
                "
              />
            </li>
          </ListGroup>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { call, toast } from 'frappe-ui'
import {
  AppBar,
  Button,
  EmptyState,
  ExpandTransition,
  ListGroup,
  ListRow,
  StatusChip,
  Switch,
} from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { errorText } from '@/utils/errorText'
import { readFailure } from '@/utils/readFailure'

const API = 'doco.workspaces.perfiles_giro.'
const router = useRouter()
const page = ref(null)
const failure = ref(null)
// key → what the last tap asked for, until the server says the same
const wanted = reactive(new Map())

// The server names icons the shell does not ship; each has one it does. The
// names go without their prefix: the build ships every icon class it reads here.
const ICONS = {
  'badge-dollar-sign': 'lucide-hand-coins',
  'check-square': 'lucide-square-check-big',
  'clipboard-plus': 'lucide-clipboard-list',
  cog: 'lucide-settings',
  cpu: 'lucide-wrench',
  'file-signature': 'lucide-file-text',
}
const iconOf = (name, other) =>
  ICONS[String(name || '').replace('lucide-', '')] || name || other
const floor = (doc) =>
  `/documentos/tipo/${encodeURIComponent(doc.doctype || '')}`
/** The server names addresses from the site's root; the router's start at /crm. */
function inApp(route, fallback) {
  const path = String(route || '').trim()
  if (!path) return fallback
  return path.replace(/^\/crm(?=\/|$)/, '') || '/'
}

const trades = computed(() => {
  // A document two trades share shows under the first one that is on.
  const placed = new Set()
  const documents = page.value?.doctypes_activos || []
  return (page.value?.perfiles || []).map((row) => {
    const on = wanted.get(row.key) ?? Boolean(row.activo)
    const own = on
      ? documents.filter(
          (doc) =>
            !placed.has(doc.doctype) &&
            (!doc.profiles || doc.profiles.includes(row.key)),
        )
      : []
    for (const doc of own) placed.add(doc.doctype)
    return {
      key: row.key,
      label: row.label,
      icon: iconOf(row.icon, 'lucide-layers'),
      brings: row.highlights?.length
        ? row.highlights.join(', ')
        : row.description,
      available: row.disponible,
      on,
      documents: own,
    }
  })
})
const ready = computed(() =>
  trades.value.filter((trade) => trade.available || trade.on),
)
const waiting = computed(() =>
  trades.value.filter((trade) => !trade.available && !trade.on),
)
const headline = computed(() => {
  const names = trades.value.filter((row) => row.on).map((row) => row.label)
  if (!names.length)
    return page.value.puede_cambiar
      ? __('Say what your shop does', null, 'Conexiones')
      : __('Nobody has said what the shop does', null, 'Conexiones')
  return names.length > 2
    ? __('Your shop does {0} things', [names.length], 'Conexiones')
    : names.length === 2
      ? __('Your shop: {0} and {1}', names, 'Conexiones')
      : __('Your shop: {0}', names, 'Conexiones')
})

async function load() {
  failure.value = null
  try {
    page.value = await call(`${API}listar_perfiles_giro`)
  } catch (error) {
    failure.value = readFailure(error, {
      ask: __(
        'The owner or an administrator opens it: ask them for access.',
        null,
        'Conexiones',
      ),
    })
  }
}

// The switch moves at the tap; the writes go one behind the other, each with
// the state the last tap left, and a refusal puts that switch back.
let tail = Promise.resolve()
function set(trade, value) {
  const { key, label } = trade
  const next = Boolean(value)
  wanted.set(key, next)
  tail = tail.then(async () => {
    try {
      page.value = await call(`${API}activar_perfil_giro`, {
        perfil: key,
        activo: next ? 1 : 0,
      })
    } catch (error) {
      toast.error(
        errorText(
          error,
          __('{0} could not be changed. Try again.', [label], 'Conexiones'),
        ),
      )
    }
    if (wanted.get(key) === next) wanted.delete(key)
  })
  return tail
}
onMounted(load)
</script>
