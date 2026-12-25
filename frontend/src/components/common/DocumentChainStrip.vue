<template>
  <section
    v-if="visible"
    class="min-w-0 max-w-full"
    :aria-label="__('Document chain', null, CTX)"
    data-testid="document-chain-strip"
    :data-tier="resolvedTier"
  >
    <!-- Loading skeleton -->
    <div
      v-if="loading && !chain"
      role="status"
      class="flex items-center gap-2 py-1"
      data-testid="chain-loading"
    >
      <span class="sr-only">{{
        __('Loading document chain…', null, CTX)
      }}</span>
      <span class="skel block h-11 w-44 rounded-full" />
      <span class="skel hidden h-11 w-36 rounded-full sm:block" />
    </div>

    <!-- Error state with 44px touch retry -->
    <div
      v-else-if="error && !chain"
      role="alert"
      class="flex flex-wrap items-center justify-between gap-2 rounded-6 border border-outline-gray-1 bg-[var(--muelle-surface-container)] px-3 py-2 text-sm text-ink-gray-7"
      data-testid="chain-error"
    >
      <span class="min-w-0 flex-1 break-words">{{ error }}</span>
      <button
        type="button"
        class="press inline-flex min-h-11 min-w-11 flex-none items-center justify-center rounded-full bg-[var(--muelle-secondary-container)] px-4 text-sm font-medium text-[var(--muelle-on-secondary-container)]"
        data-testid="chain-retry"
        @click="reload()"
      >
        {{ __('Retry', null, CTX) }}
      </button>
    </div>

    <!-- Empezar (starter): calm 1-line fold so daily screens stay serene -->
    <div v-else-if="isStarter" class="min-w-0 max-w-full">
      <button
        type="button"
        class="press flex min-h-11 w-full items-center justify-between gap-2 rounded-6 border border-outline-gray-1 bg-[var(--muelle-surface-container)] px-3 py-2 text-left text-sm font-medium text-ink-gray-8 transition-colors hover:bg-[var(--muelle-surface-container-high)]"
        :aria-expanded="starterExpanded"
        data-testid="chain-starter-toggle"
        @click="starterExpanded = !starterExpanded"
      >
        <span class="flex min-w-0 items-center gap-2">
          <span
            class="lucide-git-branch size-4 flex-none text-ink-gray-6"
            aria-hidden="true"
          />
          <span class="truncate large-text:whitespace-normal">{{
            summaryText
          }}</span>
        </span>
        <span
          class="lucide-chevron-down size-4 flex-none text-ink-gray-5 transition-transform duration-150"
          :class="starterExpanded ? 'rotate-180' : ''"
          aria-hidden="true"
        />
      </button>
      <div
        v-if="starterExpanded"
        class="mt-2 min-w-0 max-w-full"
        data-testid="chain-starter-body"
      >
        <nav
          :aria-label="__('Connected documents', null, CTX)"
          class="flex max-w-full min-w-0 items-center gap-1.5 overflow-x-auto py-1"
          data-testid="chain-track"
        >
          <template v-for="(node, idx) in nodes" :key="nodeKey(node)">
            <span
              v-if="idx > 0"
              class="lucide-chevron-right size-4 flex-none text-ink-gray-4"
              aria-hidden="true"
            />
            <button
              type="button"
              class="press inline-flex min-h-11 min-w-11 flex-none items-center gap-2 rounded-full border px-3.5 py-1.5 text-left text-sm transition-colors large-text:max-w-full large-text:whitespace-normal"
              :class="pillClass(node)"
              :aria-current="node.current ? 'page' : undefined"
              :disabled="node.current"
              :data-testid="`chain-node-${node.doctype}-${node.name}`"
              :data-current="node.current ? 'true' : 'false'"
              :data-tone="node.status_tone"
              @click="openNode(node)"
            >
              <span
                class="size-2 flex-none rounded-full"
                :class="dotClass(node.status_tone)"
                aria-hidden="true"
              />
              <span class="flex min-w-0 flex-col leading-tight">
                <span class="font-medium">{{ node.label }}</span>
                <span class="num text-xs opacity-80">{{ nodeMeta(node) }}</span>
              </span>
            </button>
          </template>
          <button
            v-if="showLedgerPill"
            type="button"
            class="press ml-1 inline-flex min-h-11 min-w-11 flex-none items-center gap-1.5 rounded-full border border-outline-gray-2 bg-[var(--muelle-surface-container-high)] px-3.5 py-1.5 text-sm font-medium text-ink-gray-9"
            data-testid="chain-ledger-pill"
            @click="ledgerOpen = true"
          >
            <span
              class="lucide-book-open size-4 flex-none"
              aria-hidden="true"
            />
            <span>{{ ledgerPillLabel }}</span>
          </button>
        </nav>
      </div>
    </div>

    <!-- En marcha / Cadena / Modo Contador: inline horizontally scrollable tonal pills -->
    <div v-else class="min-w-0 max-w-full">
      <div class="mb-1 flex items-center justify-between gap-2">
        <h2
          class="text-xs font-semibold uppercase tracking-wide text-ink-gray-6"
        >
          {{ __('Document chain', null, CTX) }}
        </h2>
        <span class="num text-xs text-ink-gray-5">{{ summaryCount }}</span>
      </div>
      <nav
        :aria-label="__('Connected documents', null, CTX)"
        class="flex max-w-full min-w-0 items-center gap-1.5 overflow-x-auto py-1"
        data-testid="chain-track"
      >
        <template v-for="(node, idx) in nodes" :key="nodeKey(node)">
          <span
            v-if="idx > 0"
            class="lucide-chevron-right size-4 flex-none text-ink-gray-4"
            aria-hidden="true"
          />
          <button
            type="button"
            class="press inline-flex min-h-11 min-w-11 flex-none items-center gap-2 rounded-full border px-3.5 py-1.5 text-left text-sm transition-colors large-text:max-w-full large-text:whitespace-normal"
            :class="pillClass(node)"
            :aria-current="node.current ? 'page' : undefined"
            :disabled="node.current"
            :data-testid="`chain-node-${node.doctype}-${node.name}`"
            :data-current="node.current ? 'true' : 'false'"
            :data-tone="node.status_tone"
            @click="openNode(node)"
          >
            <span
              class="size-2 flex-none rounded-full"
              :class="dotClass(node.status_tone)"
              aria-hidden="true"
            />
            <span class="flex min-w-0 flex-col leading-tight">
              <span class="font-medium">{{ node.label }}</span>
              <span class="num text-xs opacity-80">{{ nodeMeta(node) }}</span>
            </span>
          </button>
        </template>
        <button
          v-if="showLedgerPill"
          type="button"
          class="press ml-1 inline-flex min-h-11 min-w-11 flex-none items-center gap-1.5 rounded-full border border-outline-gray-2 bg-[var(--muelle-surface-container-high)] px-3.5 py-1.5 text-sm font-medium text-ink-gray-9"
          data-testid="chain-ledger-pill"
          @click="ledgerOpen = true"
        >
          <span class="lucide-book-open size-4 flex-none" aria-hidden="true" />
          <span>{{ ledgerPillLabel }}</span>
        </button>
      </nav>
    </div>

    <DocumentChainLedgerSheet
      v-if="ledgerOpen && showLedgerPill"
      v-model:open="ledgerOpen"
      :ledger="chain.ledger"
      :root="chain.root"
    />
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useDocumentChain } from '@/composables/useDocumentChain'
import {
  formatCurrency,
  tenantCurrency,
  tenantLocale,
} from '@/utils/tenantFormat'

const DocumentChainLedgerSheet = defineAsyncComponent(
  () => import('./DocumentChainLedgerSheet.vue'),
)

const CTX = 'Cadena'

// Lazily resolve muelleShell so test suites that partially mock shell contracts
// never fail on static module evaluation while production keeps full reactivity.
const shellState = ref(null)
import('@/composables/muelleShell')
  .then((mod) => {
    shellState.value = mod
  })
  .catch(() => {})

const props = defineProps({
  doctype: { type: String, required: true },
  name: { type: String, required: true },
  /** Optional tier override (`starter | growing | multi_branch | controller`). */
  tier: { type: String, default: '' },
  /** Optional accountant mode override. */
  accountant: { type: Boolean, default: null },
  /** Optional custom fetcher for unit tests. */
  fetcher: { type: Function, default: undefined },
})

const emit = defineEmits(['navigate'])
const router = useRouter()

const starterExpanded = ref(false)
const ledgerOpen = ref(false)

const { chain, loading, error, reload } = useDocumentChain(
  () => props.doctype,
  () => props.name,
  props.fetcher ? { fetcher: props.fetcher } : {},
)

const resolvedTier = computed(
  () => props.tier || shellState.value?.operationTier?.value || 'growing',
)
const isStarter = computed(() => resolvedTier.value === 'starter')
const isAccountantMode = computed(() =>
  props.accountant !== null
    ? props.accountant
    : resolvedTier.value === 'controller' ||
      Boolean(shellState.value?.accountantLens?.value),
)

const nodes = computed(() => chain.value?.nodes || [])

const showLedgerPill = computed(() => {
  if (!isAccountantMode.value) return false
  const meta = chain.value?.meta || {}
  if (meta.cost_hidden || meta.money_hidden) return false
  const ledger = chain.value?.ledger
  return Boolean(ledger && (ledger.gl_count > 0 || ledger.sle_count > 0))
})

const visible = computed(() => {
  if (loading.value && !chain.value) return true
  if (error.value && !chain.value) return true
  return nodes.value.length > 1 || showLedgerPill.value
})

const summaryText = computed(() =>
  nodes.value.length === 1
    ? __('Chain: 1 document', null, CTX)
    : __('Chain: {0} documents', [nodes.value.length], CTX),
)

const summaryCount = computed(() =>
  nodes.value.length === 1
    ? __('1 document', null, CTX)
    : __('{0} documents', [nodes.value.length], CTX),
)

const ledgerPillLabel = computed(() => {
  const ledger = chain.value?.ledger
  const total = (ledger?.gl_count || 0) + (ledger?.sle_count || 0)
  return __('Accounting · {0}', [total], CTX)
})

const TONE_CLASSES = {
  neutral:
    'border-outline-gray-1 bg-[var(--muelle-surface-container)] text-ink-gray-9 hover:bg-[var(--muelle-surface-container-high)]',
  info: 'border-transparent bg-[var(--muelle-status-blue-bg)] text-[var(--muelle-status-blue-ink)]',
  success:
    'border-transparent bg-[var(--muelle-status-green-bg)] text-[var(--muelle-status-green-ink)]',
  warning:
    'border-transparent bg-[var(--muelle-status-orange-bg)] text-[var(--muelle-status-orange-ink)]',
  danger:
    'border-transparent bg-[var(--muelle-status-red-bg)] text-[var(--muelle-status-red-ink)]',
}

const DOT_CLASSES = {
  neutral: 'bg-ink-gray-5',
  info: 'bg-[var(--muelle-status-blue-ink)]',
  success: 'bg-[var(--muelle-status-green-ink)]',
  warning: 'bg-[var(--muelle-status-orange-ink)]',
  danger: 'bg-[var(--muelle-status-red-ink)]',
}

function pillClass(node) {
  if (node.current) {
    return 'cursor-default border-[var(--muelle-on-secondary-container)]/30 bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
  }
  return TONE_CLASSES[node.status_tone] || TONE_CLASSES.neutral
}

function dotClass(tone) {
  return DOT_CLASSES[tone] || DOT_CLASSES.neutral
}

function nodeKey(node) {
  return `${node.doctype}:${node.name}`
}

function shortDate(iso) {
  if (!iso) return ''
  const parts = String(iso).slice(0, 10).split('-').map(Number)
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return ''
  const date = new Date(parts[0], parts[1] - 1, parts[2])
  try {
    return new Intl.DateTimeFormat(tenantLocale(), {
      day: 'numeric',
      month: 'short',
    }).format(date)
  } catch {
    return String(iso).slice(0, 10)
  }
}

function nodeMeta(node) {
  const parts = []
  if (node.amount !== null && node.amount !== undefined) {
    const formatted = formatCurrency(
      node.amount,
      node.currency || tenantCurrency(),
    )
    if (formatted) parts.push(formatted)
  }
  if (node.status) parts.push(node.status)
  if (!parts.length && node.date) parts.push(shortDate(node.date))
  if (!parts.length) parts.push(node.title || node.name)
  return parts.join(' · ')
}

function openNode(node) {
  if (!node || node.current || !node.route) return
  emit('navigate', node)
  const route = String(node.route)
  if (route.startsWith('/crm/')) {
    const target = route.slice(4)
    if (router) {
      router.push(target)
      return
    }
  }
  if (route.startsWith('/taller/') || route.startsWith('/crm/')) {
    window.location.assign(route)
  }
}
</script>
