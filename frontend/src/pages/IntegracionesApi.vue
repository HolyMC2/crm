<template>
  <!-- Ajustes del negocio › Integraciones (/crm/negocio/integraciones): connect
       an outside assistant. Its address to copy, what it may see and what it
       may only propose, then the door to the notices other systems get.
       Server: doco.workspaces.tenant_mcp. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-integraciones-api
  >
    <AppBar
      :back="{ name: 'AjustesNegocio' }"
      :back-label="__('Business settings')"
      :context="__('Business settings')"
      :title="__('Integrations', null, 'Ajustes del negocio')"
      :bell="isPhone"
    />
    <div class="min-h-0 flex-1 overflow-y-auto pb-24 lg:pb-12">
      <EmptyState
        v-if="failure"
        v-bind="failure"
        data-integraciones-error
        @action="load"
      />
      <EmptyState
        v-else-if="!data"
        state="loading"
        :title="__('Reading your connections…', null, 'Conexiones')"
      />
      <div class="mx-auto w-full max-w-3xl space-y-6 px-4 pt-1 sm:px-6">
        <section
          v-if="data"
          aria-labelledby="integraciones-asistente"
          data-seccion-mcp
        >
          <h2
            id="integraciones-asistente"
            class="title-face text-3xl font-semibold leading-tight text-ink-gray-9 [text-wrap:balance]"
          >
            {{ __('Connect your assistant', null, 'Conexiones') }}
          </h2>
          <p
            class="mt-0.5 text-base text-[var(--muelle-on-surface-variant)]"
            data-plan-incluido
          >
            {{
              mcp.included_in_all_plans
                ? __(
                    'It sees what your account sees, at no extra cost',
                    null,
                    'Conexiones',
                  )
                : __('It sees what your account sees', null, 'Conexiones')
            }}
          </p>

          <div class="mt-4 rounded-7 bg-surface-gray-1 p-4">
            <p class="text-sm text-[var(--muelle-on-surface-variant)]">
              {{ __('Paste this address in it', null, 'Conexiones') }}
            </p>
            <p
              class="mt-1 select-all break-all text-base text-ink-gray-9"
              data-mcp-url
            >
              {{ mcp.endpoint_url }}
            </p>
            <Button
              variant="solid"
              size="lg"
              class="mt-3 min-h-11 w-full sm:w-auto"
              :label="
                copied
                  ? __('Copied', null, 'Conexiones')
                  : __('Copy the address', null, 'Conexiones')
              "
              :icon-left="copied ? 'lucide-check' : 'lucide-copy'"
              data-copiar-mcp
              @click="copy"
            />
          </div>

          <ListGroup tag="ul" class="mt-4" data-mcp-capacidades>
            <li v-for="reach in reaches" :key="reach.key">
              <button
                type="button"
                class="state-layer flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left"
                :aria-expanded="String(open === reach.key)"
                :data-alcance="reach.key"
                @click="open = open === reach.key ? '' : reach.key"
              >
                <span
                  :class="[reach.icon, 'size-6 flex-none text-ink-gray-7']"
                  aria-hidden="true"
                />
                <span class="min-w-0 flex-1">
                  <span class="block text-base font-medium text-ink-gray-9">{{
                    reach.title
                  }}</span>
                  <span
                    class="block text-sm text-[var(--muelle-on-surface-variant)]"
                    >{{ reach.line }}</span
                  >
                </span>
                <span
                  class="lucide-chevron-right size-5 flex-none text-ink-gray-7 transition-transform"
                  :class="open === reach.key ? 'rotate-90' : ''"
                  aria-hidden="true"
                />
              </button>
              <ExpandTransition>
                <ul v-if="open === reach.key" class="pb-2 pl-[3.25rem] pr-4">
                  <li
                    v-for="tool in reach.tools"
                    :key="tool.name"
                    class="py-1.5 text-base text-ink-gray-9"
                    :data-capacidad="tool.name"
                  >
                    {{ tool.label }}
                    <span
                      class="block text-sm text-[var(--muelle-on-surface-variant)]"
                      >{{ tool.summary }}</span
                    >
                  </li>
                </ul>
              </ExpandTransition>
            </li>
          </ListGroup>
        </section>

        <!-- Its own door: it opens also while the connection above cannot load. -->
        <ListGroup v-if="data || failure?.state === 'error'">
          <ListRow
            icon="lucide-webhook"
            :title="__('Notices to other systems', null, 'Conexiones')"
            :subtitle="notices"
            :subtitle-lines="2"
            to="/automatizaciones/webhooks"
            data-integraciones-webhooks
          />
        </ListGroup>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { call, toast } from 'frappe-ui'
import {
  AppBar,
  Button,
  EmptyState,
  ExpandTransition,
  ListGroup,
  ListRow,
} from '@/components/ui'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { readFailure } from '@/utils/readFailure'

const data = ref(null)
const failure = ref(null)
const open = ref('')
const copied = ref(false)

const mcp = computed(() => data.value?.mcp || {})
// What it may do, in the two kinds that matter before connecting it.
const reaches = computed(() => {
  const tools = mcp.value.tools || []
  const names = (list) => list.map((tool) => tool.label).join(', ')
  const reads = tools.filter((tool) => tool.mode !== 'draft')
  const drafts = tools.filter((tool) => tool.mode === 'draft')
  return [
    {
      key: 'read',
      icon: 'lucide-eye',
      title: __('It can look up', null, 'Conexiones'),
      line: names(reads),
      tools: reads,
    },
    {
      key: 'draft',
      icon: 'lucide-pencil',
      title: __('It can only propose', null, 'Conexiones'),
      line: __(
        'Nothing is confirmed, paid or stamped without you',
        null,
        'Conexiones',
      ),
      tools: drafts,
    },
  ].filter((reach) => reach.tools.length)
})
const notices = computed(() => {
  const rows = data.value?.webhooks
  if (!rows)
    return __('When something happens in your shop', null, 'Conexiones')
  const on = rows.filter((row) => row.enabled !== false).length
  if (on === 1) return __('1 system is told', null, 'Conexiones')
  return on
    ? __('{0} systems are told', [on], 'Conexiones')
    : __('No system is told yet', null, 'Conexiones')
})

async function copy() {
  try {
    await navigator.clipboard.writeText(mcp.value.endpoint_url)
    copied.value = true
    setTimeout(() => (copied.value = false), 2000)
  } catch {
    toast.error(
      __(
        'Your browser did not let us copy: select the address and copy it.',
        null,
        'Conexiones',
      ),
    )
  }
}

async function load() {
  failure.value = null
  try {
    data.value = await call('doco.workspaces.tenant_mcp.listar_integraciones')
  } catch (error) {
    failure.value = readFailure(error, {
      ask: __(
        'The owner or an administrator connects other systems: ask them.',
        null,
        'Conexiones',
      ),
    })
  }
}
onMounted(load)
</script>
