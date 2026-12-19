<template>
  <!-- Compras › Por comprar: what Muelle proposes to buy, grouped by
       supplier, added to each supplier's draft purchase in place. -->
  <section
    v-if="queue && (queue.on || queue.can_configure)"
    class="space-y-3 px-4 pb-3 sm:px-6"
    :aria-label="__('Proposed purchases', null, 'PorComprar')"
    data-por-comprar
  >
    <!-- Off: the owner's one tile and its switch. -->
    <div
      v-if="!queue.on"
      class="flex min-h-14 items-center gap-3 rounded-7 bg-surface-gray-1 py-1 pl-4 pr-2"
      data-pc-apagado
    >
      <span class="min-w-0 flex-1 text-base font-medium text-ink-gray-9">{{
        __('Muelle proposes what to buy', null, 'PorComprar')
      }}</span>
      <AjustesSwitch
        :model-value="false"
        :disabled="busy.has('switch')"
        :label="__('Muelle proposes what to buy', null, 'PorComprar')"
        data-pc-encender
        @update:model-value="turnOn"
      />
    </div>

    <template v-else>
      <!-- Sort chips, then one island: fold or open every block, and the
           owner's settings. -->
      <div class="flex items-center gap-x-2" data-pc-orden>
        <!-- The sorts scroll on one line, as a chip row does; the island at
             the end never scrolls away with them. -->
        <div
          class="flex min-w-0 flex-1 items-center gap-x-2 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <button
            v-for="chip in sortChips"
            :key="chip.value"
            type="button"
            :class="chipClass(sort === chip.value)"
            :aria-pressed="sort === chip.value"
            :data-pc-sort="chip.value"
            @click="setSort(chip.value)"
          >
            <span :class="[chip.icon, 'size-4']" aria-hidden="true" />
            {{ chip.label }}
          </button>
        </div>
        <button
          v-if="blocks.length > 1"
          type="button"
          :class="[
            'press ml-auto flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7',
            queue.can_configure ? '' : '-mr-2',
          ]"
          :aria-label="foldAllLabel"
          :title="foldAllLabel"
          data-pc-plegar-todo
          @click="foldAll"
        >
          <span
            :class="[
              anyOpen ? 'lucide-chevrons-down-up' : 'lucide-chevrons-up-down',
              'size-5',
            ]"
            aria-hidden="true"
          />
        </button>
        <button
          v-if="queue.can_configure"
          type="button"
          :class="[
            'press -mr-2 flex size-11 flex-none items-center justify-center rounded-full text-ink-gray-7',
            blocks.length > 1 ? '' : 'ml-auto',
          ]"
          :aria-label="__('Settings', null, 'PorComprar')"
          :title="__('Settings', null, 'PorComprar')"
          data-pc-ajustes
          @click="openAjustes()"
        >
          <span class="lucide-settings size-5" aria-hidden="true" />
        </button>
      </div>

      <div
        v-if="queue.reason"
        role="alert"
        class="flex items-center gap-3 rounded-7 bg-surface-amber-1 px-4 py-3 text-base text-ink-amber-8"
        data-pc-razon
      >
        <span
          class="lucide-triangle-alert size-5 flex-none"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1">{{ queue.reason }}</span>
      </div>

      <div
        v-else-if="!blocks.length && !search"
        class="flex min-h-14 items-center gap-3 rounded-7 bg-surface-gray-1 px-4 text-base text-ink-gray-8"
        data-pc-cubierto
      >
        <span
          class="lucide-circle-check size-5 flex-none text-ink-green-6"
          aria-hidden="true"
        />
        {{ __('Everything is covered', null, 'PorComprar') }}
      </div>

      <div
        v-if="problem"
        role="alert"
        class="flex flex-wrap items-center gap-2 rounded-7 bg-surface-red-1 px-4 py-3 text-base text-ink-red-7"
        data-pc-problema
      >
        <span class="min-w-0 flex-1"
          ><strong>{{ problem.title }}.</strong> {{ problem.detail }}</span
        >
        <button
          v-if="problem.again"
          type="button"
          class="press inline-flex h-10 items-center rounded-full px-4 text-sm font-medium hover:bg-surface-red-2"
          @click="problem.again()"
        >
          {{ __('Try again', null, 'PorComprar') }}
        </button>
      </div>

      <!-- One tonal group per supplier. Its header row is the fold: the
           supplier, the total, what it holds and its delivery days, with
           «Agregar N» / «Revisar» beside the toggle, so both work folded. -->
      <section
        v-for="(block, index) in blocks"
        :key="block.key"
        class="space-y-0.5 overflow-hidden rounded-7"
        :aria-label="block.label || __('No supplier', null, 'PorComprar')"
        :data-pc-bloque="blockKey(block.supplier)"
        :data-pc-plegado="isOpen(block) ? undefined : ''"
      >
        <header
          :class="[
            'relative min-h-16 bg-surface-gray-1 py-2 pl-3 pr-2',
            wide ? 'pc-cabeza pc-cabeza-ancha' : 'pc-cabeza',
          ]"
        >
          <button
            type="button"
            class="state-layer absolute inset-0 size-full"
            :aria-expanded="isOpen(block)"
            :aria-controls="partId('lineas', index)"
            :aria-labelledby="`${partId('nombre', index)} ${partId('importe', index)}`"
            data-pc-plegar
            @click="toggle(block)"
          />
          <span
            class="pc-avatar pointer-events-none relative flex size-10 items-center justify-center rounded-full bg-surface-gray-3 text-sm font-semibold text-ink-gray-8"
            aria-hidden="true"
            >{{ block.supplier ? initials(block.label) : '?' }}</span
          >
          <span
            :id="partId('nombre', index)"
            class="pc-nombre pointer-events-none relative flex min-w-0 items-center gap-1"
            aria-hidden="true"
          >
            <span
              class="min-w-0 truncate text-base font-semibold text-ink-gray-9"
              >{{
                block.supplier
                  ? block.label
                  : __('No supplier', null, 'PorComprar')
              }}</span
            >
            <span
              :class="[
                'lucide-chevron-down size-4 flex-none text-ink-gray-6 transition-transform motion-reduce:transition-none',
                isOpen(block) ? '' : '-rotate-90',
              ]"
              aria-hidden="true"
            />
          </span>
          <!-- The options door sits beside the name's line, never at the end of
               the chip row below: a row that scrolls has no spare end to hold it. -->
          <button
            v-if="block.supplier && !wide"
            type="button"
            class="pc-opciones press pointer-events-auto relative flex size-8 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
            :aria-label="
              __('Supplier options: {0}', [block.label], 'PorComprar')
            "
            :title="__('Supplier options', null, 'PorComprar')"
            :data-pc-opciones-abrir="blockKey(block.supplier)"
            @click="optionsOpen = block.supplier"
          >
            <span class="lucide-ellipsis size-4" aria-hidden="true" />
          </button>
          <span
            v-if="block.supplier && block.amount !== null"
            :id="partId('importe', index)"
            class="pc-importe num pointer-events-none relative text-base font-semibold tabular-nums text-ink-gray-9"
            aria-hidden="true"
            data-pc-importe
            >{{ money(block.amount, block.currency) }}</span
          >
          <!-- One line of facts, never a stack: the products, the days, the
               draft, then one chip per list. Past two lists the count folds
               the rest into the options sheet, so a supplier with seven old
               lists still reads as one header row. -->
          <span
            :ref="(el) => (metaEls[block.key] = el)"
            :class="[
              'pc-meta pointer-events-none relative flex min-w-0 items-center gap-1.5 overflow-x-auto text-sm text-ink-gray-7 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
              metaRuns[block.key] ? 'pc-pista' : '',
            ]"
            @scroll.passive="markMeta(block.key)"
          >
            <span class="flex-none" data-pc-productos>{{
              productsText(block.total)
            }}</span>
            <template v-if="block.supplier">
              <span class="flex-none" aria-hidden="true">·</span>
              <DiasStepper
                v-if="leadOpen === block.supplier"
                class="pointer-events-auto flex-none"
                :model-value="leadDays(block)"
                :large="false"
                :max="365"
                :label="__('Delivery days', null, 'PorComprar')"
                data-pc-entrega-editar
                @update:model-value="setLead(block, $event)"
              />
              <button
                v-else-if="queue.can_configure"
                type="button"
                class="press pointer-events-auto -mx-2 flex min-h-8 flex-none items-center gap-1 rounded-full px-2 text-ink-gray-7 hover:bg-surface-gray-2"
                :aria-label="
                  __(
                    'Delivery days: {0}',
                    [daysText(leadDays(block))],
                    'PorComprar',
                  )
                "
                data-pc-entrega
                @click="leadOpen = block.supplier"
              >
                <span class="lucide-truck size-4" aria-hidden="true" />
                {{ daysText(leadDays(block)) }}
              </button>
              <span
                v-else
                class="flex flex-none items-center gap-1"
                data-pc-entrega
              >
                <span class="lucide-truck size-4" aria-hidden="true" />
                {{ daysText(leadDays(block)) }}
              </span>
            </template>
            <template v-if="block.draft">
              <span class="flex-none" aria-hidden="true">·</span>
              <span class="flex-none whitespace-nowrap" data-pc-borrador>{{
                __('Draft {0} of {1}', [block.added, block.total], 'PorComprar')
              }}</span>
            </template>
            <!-- What is left of the supplier's credit and how old its lists
                 are: amber when the block outgrows the one or the other aged. -->
            <template v-for="chip in headerChips(block)" :key="chip.key">
              <span class="flex-none" aria-hidden="true">·</span>
              <button
                v-if="chip.lists"
                type="button"
                :class="[
                  'press pointer-events-auto -mx-1 flex min-h-8 flex-none items-center gap-1 whitespace-nowrap rounded-full bg-surface-gray-2 px-2 hover:bg-surface-gray-3',
                  chip.warn ? 'text-ink-amber-8' : 'text-ink-gray-8',
                ]"
                :aria-label="listChipsText(chip.count) + ': ' + block.label"
                :data-pc-chip="chip.key"
                :data-pc-aviso="chip.warn ? '' : undefined"
                @click="optionsOpen = block.supplier"
              >
                <span :class="[chip.icon, 'size-4']" aria-hidden="true" />
                <template v-if="wide">{{ chip.text }}</template>
                <span v-else class="num">{{ chip.count }}</span>
              </button>
              <RouterLink
                v-else
                :to="chip.to"
                :class="[
                  'press pointer-events-auto -mx-2 flex min-h-8 flex-none items-center gap-1 whitespace-nowrap rounded-full px-2 hover:bg-surface-gray-2',
                  chip.warn ? 'text-ink-amber-8' : 'text-ink-gray-7',
                ]"
                :data-pc-chip="chip.key"
                :data-pc-aviso="chip.warn ? '' : undefined"
              >
                <span :class="[chip.icon, 'size-4']" aria-hidden="true" />
                {{ chip.text }}
              </RouterLink>
            </template>
            <!-- A desk has the room to end the chip row with the door. -->
            <button
              v-if="block.supplier && wide"
              type="button"
              class="press pointer-events-auto -mr-2 flex min-h-8 flex-none items-center rounded-full px-2 text-ink-gray-7 hover:bg-surface-gray-2"
              :aria-label="
                __('Supplier options: {0}', [block.label], 'PorComprar')
              "
              :title="__('Supplier options', null, 'PorComprar')"
              :data-pc-opciones-abrir="blockKey(block.supplier)"
              @click="optionsOpen = block.supplier"
            >
              <span class="lucide-ellipsis size-4" aria-hidden="true" />
            </button>
          </span>
          <!-- The options door sits on the name's line, never in the chip row:
               a chip row that scrolls has no room to end. -->
          <button
            v-if="block.supplier"
            type="button"
            class="pc-opciones press pointer-events-auto relative flex size-8 flex-none items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-2"
            :aria-label="
              __('Supplier options: {0}', [block.label], 'PorComprar')
            "
            :title="__('Supplier options', null, 'PorComprar')"
            :data-pc-opciones-abrir="blockKey(block.supplier)"
            @click="optionsOpen = block.supplier"
          >
            <span class="lucide-ellipsis size-4" aria-hidden="true" />
          </button>
          <button
            v-if="block.draft"
            type="button"
            :class="[
              'pc-accion press relative',
              index === 0 ? BTN.filled : BTN.tonal,
              wide ? '' : 'pc-accion-corta',
            ]"
            :aria-label="__('Review the draft', null, 'PorComprar')"
            data-pc-revisar
            @click="review(block)"
          >
            <span
              v-if="!wide"
              class="lucide-clipboard-check size-4"
              aria-hidden="true"
            />
            <span v-else>{{ __('Review', null, 'PorComprar') }}</span>
          </button>
          <button
            v-else-if="block.supplier && queue.can_add && block.open.length"
            type="button"
            :class="[
              'pc-accion press relative',
              index === 0 ? BTN.filled : BTN.tonal,
              wide ? '' : 'pc-accion-corta',
            ]"
            :disabled="busy.has(`block:${block.supplier}`)"
            :aria-label="__('Add {0}', [block.open.length], 'PorComprar')"
            data-pc-agregar
            @click="addBlock(block)"
          >
            <span
              :class="[
                busy.has(`block:${block.supplier}`)
                  ? 'lucide-loader-circle animate-spin'
                  : 'lucide-plus',
                'size-4',
              ]"
              aria-hidden="true"
            />
            <span v-if="wide">{{
              __('Add {0}', [block.open.length], 'PorComprar')
            }}</span>
            <span v-else class="num text-sm">{{ block.open.length }}</span>
          </button>
        </header>

        <!-- Folded, a block keeps no line on the page. -->
        <ExpandTransition>
          <div
            v-if="isOpen(block)"
            :id="partId('lineas', index)"
            class="space-y-0.5"
            data-pc-lineas
          >
            <div
              v-if="wide"
              class="pc-fila bg-surface-gray-1 px-4 py-1.5 text-xs font-medium text-ink-gray-6"
              aria-hidden="true"
            >
              <span>{{ __('Product', null, 'PorComprar') }}</span>
              <span>{{ __('Runs out', null, 'PorComprar') }}</span>
              <span class="text-right">{{ soldLabel }}</span>
              <span class="text-right">{{
                __('Left', null, 'PorComprar')
              }}</span>
              <span class="text-right">{{
                __('Coming', null, 'PorComprar')
              }}</span>
              <span class="text-center">{{
                __('Quantity', null, 'PorComprar')
              }}</span>
              <span />
              <span v-if="!queue.quantities_only" class="text-right">{{
                __('Price', null, 'PorComprar')
              }}</span>
              <span v-else />
            </div>

            <PorComprarLinea
              v-for="entry in block.entries"
              :key="entry.line.item"
              :entry="entry"
              :quantity="qtyOf(entry)"
              :wide="wide"
              :can-add="Boolean(queue.can_add)"
              :busy="
                busy.has(`line:${entry.line.item}`) ||
                busy.has(`hide:${entry.line.item}`) ||
                busy.has(`show:${entry.line.item}`)
              "
              :quantities-only="Boolean(queue.quantities_only)"
              :currency="queue.currency || ''"
              :cycle="Number(queue.cycle) || 14"
              :sold-label="soldLabel"
              @set-qty="setQty(entry, $event)"
              @add="addLine(entry)"
              @take-out="takeOut(entry)"
              @open-sheet="openSheet(entry)"
              @hide-for="hideFor(entry.line.struck, $event)"
              @undo="unstrike(entry.line.struck)"
            />
          </div>
        </ExpandTransition>
      </section>

      <!-- The lines past the queue's cap: the owner narrows the groups. -->
      <button
        v-if="queue.capped > 0 && queue.can_configure"
        type="button"
        class="state-layer flex min-h-14 w-full items-center gap-3 rounded-7 bg-surface-gray-1 pl-4 pr-3 text-left"
        data-pc-mas
        @click="openAjustes({ focus: 'groups' })"
      >
        <span
          class="lucide-package-plus size-5 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
          __('More products', null, 'PorComprar')
        }}</span>
        <span
          class="num w-12 flex-none text-right text-base font-semibold tabular-nums text-ink-gray-9"
          data-pc-mas-cuenta
          >+{{ queue.capped }}</span
        >
        <span
          class="lucide-chevron-right size-5 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
      </button>
      <div
        v-else-if="queue.capped > 0"
        class="flex min-h-14 items-center gap-3 rounded-7 bg-surface-gray-1 pl-4 pr-3"
        data-pc-mas
      >
        <span
          class="lucide-package-plus size-5 flex-none text-ink-gray-6"
          aria-hidden="true"
        />
        <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
          __('More products', null, 'PorComprar')
        }}</span>
        <span
          class="num w-12 flex-none text-right text-base font-semibold tabular-nums text-ink-gray-9"
          data-pc-mas-cuenta
          >+{{ queue.capped }}</span
        >
      </div>

      <!-- What was taken off the queue, back with one tap. -->
      <section
        v-if="queue.hidden"
        class="overflow-hidden rounded-7 bg-surface-gray-1"
        data-pc-ocultos
      >
        <button
          type="button"
          class="state-layer flex min-h-14 w-full items-center gap-3 px-4 text-left"
          :aria-expanded="hiddenOpen"
          data-pc-ocultos-abrir
          @click="toggleHidden"
        >
          <span
            class="lucide-eye-off size-5 text-ink-gray-6"
            aria-hidden="true"
          />
          <span class="flex-1 text-base text-ink-gray-9"
            >{{ __('Hidden', null, 'PorComprar') }}
            <span class="num ml-1 font-semibold tabular-nums">{{
              queue.hidden
            }}</span></span
          >
          <span
            :class="[
              hiddenOpen ? 'lucide-chevron-up' : 'lucide-chevron-down',
              'size-5 text-ink-gray-6',
            ]"
            aria-hidden="true"
          />
        </button>
        <ul v-if="hiddenOpen && hiddenRows" class="pb-1">
          <li
            v-for="row in hiddenRows"
            :key="row.item"
            class="flex min-h-12 items-center gap-3 pl-4 pr-2"
            :data-pc-oculto="row.item"
          >
            <span
              class="min-w-0 flex-1 break-words text-base text-ink-gray-8"
              >{{ row.item_name || row.item }}</span
            >
            <span class="flex-none text-sm text-ink-gray-6">{{
              row.always || !row.until
                ? __('Always', null, 'PorComprar')
                : __('Until {0}', [shortDay(row.until)], 'PorComprar')
            }}</span>
            <button
              v-if="queue.can_add"
              type="button"
              class="press flex size-11 items-center justify-center rounded-full text-ink-gray-8 hover:bg-surface-gray-2"
              :aria-label="
                __('Bring back {0}', [row.item_name || row.item], 'PorComprar')
              "
              :disabled="busy.has(`show:${row.item}`)"
              data-pc-traer
              @click="bringBack(row)"
            >
              <span class="lucide-undo-2 size-5" aria-hidden="true" />
            </button>
          </li>
        </ul>
      </section>
    </template>

    <ProveedorSheet
      v-model:open="sheet.open"
      :line="sheet.entry?.line || null"
      :picked="sheet.entry?.supplier || ''"
      :suppliers="queue.suppliers || []"
      :currency="queue.currency"
      :quantities-only="Boolean(queue.quantities_only)"
      :locked="Boolean(sheet.entry?.line?.in_draft) || !queue.can_add"
      @pick="pickSupplier"
    />
    <ProveedorOpciones
      :open="Boolean(optionsOpen)"
      :block="optionsBlock"
      :can-configure="Boolean(queue.can_configure)"
      @update:open="(value) => !value && (optionsOpen = '')"
      @lead="(days) => optionsBlock && setLead(optionsBlock, days)"
    />
    <PorComprarAjustes
      v-if="queue.can_configure"
      v-model:open="ajustes.open"
      :turn-on="ajustes.turnOn"
      :focus="ajustes.focus"
      @saved="settingsSaved"
    />
  </section>
</template>

<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  useId,
  watch,
} from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { toast } from 'frappe-ui'
import { chipClass } from '@/components/ui/chipClass'
import ExpandTransition from '@/components/ui/ExpandTransition.vue'
import { initials } from '@/components/ui/host'
import AjustesSwitch from '@/components/ajustes/AjustesSwitch.vue'
import { useLiveList } from '@/composables/liveList'
import {
  LIVE_DOCTYPES,
  money,
  outcomeUnknown,
  problemOf,
  requestId,
} from '@/composables/useCompras'
import DiasStepper from './DiasStepper.vue'
import PorComprarLinea from './PorComprarLinea.vue'
import ProveedorSheet from './ProveedorSheet.vue'
import ProveedorOpciones from './ProveedorOpciones.vue'
import PorComprarAjustes from './PorComprarAjustes.vue'
import { sourceRoute } from '@/utils/shellRoutes'
import { saveSoon } from '@/utils/saveSoon'
import {
  blockKey,
  blocksOf,
  creditChip,
  daysText,
  draftsShown,
  lineQty,
  listChips,
  listChipsText,
  openBlocks,
  pcApi,
  proposedCount,
  putLines,
  searchOn,
  shortDay,
} from './porComprar'
import { readPliegue, writePliegue } from './pliegue'

const props = defineProps({
  search: { type: String, default: '' },
  wide: { type: Boolean, default: false },
})

/** The header's chips: the supplier's credit (its page) and its lists. One list is its own chip;
 * past that a single chip says how many old ones there are and opens the sheet that lists them
 * all, so seven stale lists never push a block's header to seven lines. */
function headerChips(block) {
  const out = []
  const credit = creditChip(block)
  if (credit)
    out.push({
      key: 'credito',
      icon: 'lucide-wallet',
      to: sourceRoute('Supplier', block.supplier),
      ...credit,
    })
  const lists = listChips(block)
  if (lists.length <= 2) {
    for (const [index, list] of lists.entries())
      out.push({
        key: `lista-${index}`,
        icon: 'lucide-file-spreadsheet',
        to: { name: 'CompraLista', params: { name: list.name } },
        title: list.title,
        ...list,
      })
  } else if (lists.length) {
    out.push({
      key: 'listas',
      icon: 'lucide-file-spreadsheet',
      text: listChipsText(lists.length),
      count: lists.length,
      warn: lists.some((list) => list.stale),
      lists: true,
    })
  }
  return out
}
const emit = defineEmits(['drafts', 'count', 'on'])

const route = useRoute()
const router = useRouter()
const BTN = Object.freeze({
  filled:
    'ml-auto inline-flex h-10 flex-none items-center gap-1.5 rounded-full bg-surface-gray-10 px-4 text-sm font-medium text-ink-base hover:bg-surface-gray-9 disabled:opacity-50',
  tonal:
    'ml-auto inline-flex h-10 flex-none items-center gap-1.5 rounded-full bg-[var(--muelle-secondary-container)] px-4 text-sm font-medium text-[var(--muelle-on-secondary-container)] disabled:opacity-50',
})
const SAVE_AFTER_MS = 600
// A live save this soon after one of this screen's own writes is that write:
// the screen already read the queue again after it.
const OWN_WRITE_MS = 1500

const queue = ref(null)
const problem = ref(null)
const sort = ref('alcanza')
const picks = reactive({})
const typed = reactive({})
const struck = ref([])
const busy = reactive(new Set())
const leadOpen = ref('')
// the supplier whose options sheet is open
const optionsOpen = ref('')
const leadTyped = reactive({})
const hiddenOpen = ref(false)
const hiddenRows = ref(null)
const sheet = reactive({ open: false, entry: null })
const ajustes = reactive({ open: false, turnOn: false, focus: '' })
// What this device remembers for the queue's company (pliegue.js), and the
// taps made while a search is typed, which last only for that search.
const company = ref(null)
const remembered = ref({ open: {}, sort: '', hiddenOpen: false })
const searchToggles = reactive({})
const uid = useId()
// One request id per pending write: asking again after a lost answer reuses it.
const pending = {}
// A typed quantity or lead time saves once the taps stop, or at once when the
// queue leaves the screen; from then on only a toast can say a save failed.
const saves = saveSoon(SAVE_AFTER_MS)
let gone = false

const soldLabel = computed(() =>
  __('Sold {0} wk', [queue.value?.weeks || 8], 'PorComprar'),
)
const sortChips = computed(() => [
  {
    value: 'alcanza',
    label: __('Runs out', null, 'PorComprar'),
    icon: 'lucide-hourglass',
  },
  { value: 'vendido', label: soldLabel.value, icon: 'lucide-shopping-bag' },
  {
    value: 'quedan',
    label: __('Left', null, 'PorComprar'),
    icon: 'lucide-package',
  },
])
const blocks = computed(() =>
  blocksOf(queue.value, {
    picks,
    typed,
    struck: struck.value,
    sort: sort.value,
    search: props.search,
  }),
)

const opened = computed(() =>
  openBlocks(blocks.value, {
    remembered: remembered.value.open,
    search: props.search,
    toggles: searchToggles,
  }),
)
const optionsBlock = computed(
  () =>
    blocks.value.find((block) => block.supplier === optionsOpen.value) || null,
)
const anyOpen = computed(() => opened.value.size > 0)
const foldAllLabel = computed(() =>
  anyOpen.value
    ? __('Fold all', null, 'PorComprar')
    : __('Open all', null, 'PorComprar'),
)
function isOpen(block) {
  return opened.value.has(blockKey(block.supplier))
}
/** An id for the parts of a block header: a supplier's name may hold spaces. */
function partId(part, index) {
  return `${uid}-pc-${part}-${index}`
}

function productsText(n) {
  return n === 1
    ? __('1 product', null, 'PorComprar')
    : __('{0} products', [n], 'PorComprar')
}
function qtyOf(entry) {
  return lineQty(entry.line, typed)
}
function leadDays(block) {
  return leadTyped[block.supplier] ?? block.lead
}

/** The queue's company decides which memory the screen reads. */
function adopt(name) {
  const key = name || ''
  if (company.value === key) return
  company.value = key
  remembered.value = readPliegue(key)
  sort.value = remembered.value.sort || 'alcanza'
  hiddenOpen.value = remembered.value.hiddenOpen
}
function remember(change) {
  remembered.value = writePliegue(company.value || '', change)
}
function setSort(value) {
  sort.value = value
  remember({ sort: value })
}
function setOpen(keys, value) {
  if (searchOn(props.search)) {
    for (const key of keys) searchToggles[key] = value
    return
  }
  remember({ open: Object.fromEntries(keys.map((key) => [key, value])) })
}
function toggle(block) {
  setOpen([blockKey(block.supplier)], !isOpen(block))
}
function foldAll() {
  setOpen(
    blocks.value.map((block) => blockKey(block.supplier)),
    !anyOpen.value,
  )
}
watch(
  () => props.search,
  () => {
    for (const key of Object.keys(searchToggles)) delete searchToggles[key]
  },
)

let reading = 0
async function load() {
  const ticket = ++reading
  try {
    const data = await pcApi('queue')
    if (ticket !== reading) return
    if (data?.on) adopt(data.company)
    queue.value = data
    // what the server now holds needs no typed number of its own
    for (const line of data?.lines || [])
      if (
        line.in_draft &&
        !saves.has(line.item) &&
        Number(line.in_draft.qty) === typed[line.item]
      )
        delete typed[line.item]
    if (hiddenOpen.value && data?.hidden) loadHidden()
  } catch (error) {
    if (ticket !== reading) return
    problem.value = { ...problemOf(error), again: retryRead }
  }
}
function retryRead() {
  problem.value = null
  load()
}
let hiddenSeq = 0
async function loadHidden() {
  const mine = ++hiddenSeq
  try {
    const rows = (await pcApi('hidden'))?.rows || []
    if (mine === hiddenSeq) hiddenRows.value = rows
  } catch (error) {
    if (mine === hiddenSeq)
      problem.value = { ...problemOf(error), again: loadHidden }
  }
}
// Reads nobody waits on (the tab shown again, a save elsewhere) share one
// read in flight, and one more after it when another arrived meanwhile.
let passive = null
let rerun = false
function reload() {
  if (passive) {
    rerun = true
    return passive
  }
  passive = (async () => {
    do {
      rerun = false
      await load()
    } while (rerun)
  })().finally(() => (passive = null))
  return passive
}
function onVisible() {
  if (document.visibilityState === 'visible') reload()
}
// A purchase, request, receipt or bill saved elsewhere changes what the queue
// proposes: a teammate, or the assistant and another tab under the same login.
let wroteAt = 0
useLiveList(
  LIVE_DOCTYPES,
  () => {
    if (!queue.value?.on || Date.now() - wroteAt < OWN_WRITE_MS) return
    return reload()
  },
  { ownSaves: true },
)

watch(
  queue,
  (data) => {
    emit('on', Boolean(data?.on))
    emit('count', proposedCount(data))
    emit('drafts', draftsShown(data))
  },
  { immediate: true },
)

const supplierTails = new Map()
function enqueueSupplier(supplier, task) {
  const key = supplier || '__none'
  const prev = supplierTails.get(key) || Promise.resolve()
  const run = prev.then(task, task)
  supplierTails.set(
    key,
    run.catch(() => {}),
  )
  return run
}

async function write(key, run, again) {
  if (busy.has(key)) return null
  pending[key] ||= requestId()
  busy.add(key)
  problem.value = null
  try {
    const result = await run(pending[key])
    delete pending[key]
    return result ?? true
  } catch (error) {
    if (!outcomeUnknown(error)) delete pending[key]
    problem.value = { ...problemOf(error), again }
    return null
  } finally {
    busy.delete(key)
    wroteAt = Date.now()
  }
}

function put(key, supplier, lines, again) {
  return enqueueSupplier(supplier, () =>
    write(
      key,
      (request_id) => putLines({ request_id, supplier, lines }),
      again,
    ),
  )
}

async function addLine(entry) {
  const { line, supplier } = entry
  saves.drop(line.item)
  const done = await put(
    `line:${line.item}`,
    supplier,
    [{ item: line.item, qty: qtyOf(entry) }],
    () => addLine(entry),
  )
  if (!done) return
  delete picks[line.item]
  await load()
}

async function addBlock(block) {
  for (const e of block.open) {
    saves.drop(e.line.item)
  }
  const lines = block.open.map((e) => ({ item: e.line.item, qty: qtyOf(e) }))
  const done = await put(`block:${block.supplier}`, block.supplier, lines, () =>
    addBlock(block),
  )
  if (!done) return
  for (const e of block.open) delete picks[e.line.item]
  await load()
}

async function takeOut(entry) {
  const { line, supplier } = entry
  saves.drop(line.item)
  const done = await put(
    `line:${line.item}`,
    supplier,
    [{ item: line.item, qty: 0 }],
    () => takeOut(entry),
  )
  if (!done) return
  delete typed[line.item]
  await load()
}

function setQty(entry, value) {
  const n = Math.max(0, Math.round(Number(value) || 0))
  const { line } = entry
  if (!n) return strike(entry)
  typed[line.item] = n
  if (!line.in_draft) return
  // an added line saves its new quantity once the taps stop
  saves.later(line.item, async () => {
    const done = await put(
      `line:${line.item}`,
      entry.supplier,
      [{ item: line.item, qty: typed[line.item] }],
      () => setQty(entry, typed[line.item]),
    )
    if (gone && !done && problem.value)
      toast.error(
        __('The quantity of {0} was not saved: {1}', [
          line.item_name,
          problem.value.detail,
        ]),
      )
    if (done && !gone) await load()
  })
}

/** Stepped to 0: off the queue for «Pedido cada» days, in place, with undo. */
async function strike(entry) {
  const { line, rank, supplier } = entry
  if (!queue.value?.can_add) return
  const was = {
    inDraft: Boolean(line.in_draft),
    qty: qtyOf(entry),
    supplier,
  }
  if (was.inDraft) {
    const out = await put(
      `line:${line.item}`,
      supplier,
      [{ item: line.item, qty: 0 }],
      () => strike(entry),
    )
    if (!out) return
  }
  const hidden = await write(
    `hide:${line.item}`,
    () => pcApi('hide', { item: line.item }),
    () => strike(entry),
  )
  if (!hidden) return
  delete typed[line.item]
  saves.drop(line.item)
  struck.value = [
    ...struck.value.filter((s) => s.line.item !== line.item),
    {
      line: { ...line, in_draft: null },
      rank,
      always: Boolean(hidden.always),
      until: hidden.until || null,
      was,
    },
  ]
  await load()
}

async function hideFor(gone, always) {
  if (gone.always === always) return
  const hidden = await write(
    `hide:${gone.line.item}`,
    () => pcApi('hide', { item: gone.line.item, always: always ? 1 : 0 }),
    () => hideFor(gone, always),
  )
  if (!hidden) return
  struck.value = struck.value.map((s) =>
    s.line.item === gone.line.item
      ? { ...s, always: Boolean(hidden.always), until: hidden.until || null }
      : s,
  )
}

async function unstrike(gone) {
  const item = gone.line.item
  const shown = await write(
    `show:${item}`,
    () => pcApi('show', { item }),
    () => unstrike(gone),
  )
  if (!shown) return
  struck.value = struck.value.filter((s) => s.line.item !== item)
  if (gone.was.inDraft && gone.was.supplier)
    await put(`line:${item}`, gone.was.supplier, [{ item, qty: gone.was.qty }])
  await load()
}

async function bringBack(row) {
  const shown = await write(
    `show:${row.item}`,
    () => pcApi('show', { item: row.item }),
    () => bringBack(row),
  )
  if (!shown) return
  struck.value = struck.value.filter((s) => s.line.item !== row.item)
  await load()
  await loadHidden()
}

function toggleHidden() {
  hiddenOpen.value = !hiddenOpen.value
  remember({ hiddenOpen: hiddenOpen.value })
  if (hiddenOpen.value) loadHidden()
}

function setLead(block, days) {
  const supplier = block.supplier
  leadTyped[supplier] = Math.max(0, Math.min(365, days))
  saves.later(`lead:${supplier}`, async () => {
    const sent = leadTyped[supplier]
    // after the supplier's save in flight, never dropped by its busy key
    const done = await enqueueSupplier(supplier, () =>
      write(
        `lead:${supplier}`,
        () => pcApi('lead', { supplier, days: sent }),
        () => setLead(block, sent),
      ),
    )
    if (gone && !done && problem.value)
      toast.error(
        __('The delivery days of {0} were not saved: {1}', [
          block.label,
          problem.value.detail,
        ]),
      )
    if (gone || !done) return
    await load()
    if (!saves.has(`lead:${supplier}`) && leadTyped[supplier] === sent)
      delete leadTyped[supplier]
  })
}

function openSheet(entry) {
  sheet.entry = entry
  sheet.open = true
}
function pickSupplier(supplier) {
  const line = sheet.entry?.line
  sheet.open = false
  if (!line || line.in_draft) return
  if (supplier === line.supplier) delete picks[line.item]
  else picks[line.item] = supplier
  // the line shows in the block it moved to
  const key = blockKey(supplier)
  if (!opened.value.has(key)) setOpen([key], true)
}

function review(block) {
  router.push({
    name: 'CompraOrden',
    params: { name: block.draft.order },
    query: { list: route.fullPath },
  })
}

function openAjustes({ turnOn = false, focus = '' } = {}) {
  Object.assign(ajustes, { open: true, turnOn, focus })
}
async function turnOn() {
  if (queue.value?.needs_receive_at) return openAjustes({ turnOn: true })
  const done = await write(
    'switch',
    () => pcApi('save_settings', { on: 1 }),
    turnOn,
  )
  if (done) await load()
}
async function settingsSaved() {
  ajustes.open = false
  await load()
}

onMounted(() => {
  load()
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisible)
  gone = true
  saves.now()
  for (const watcher of metaWatchers) watcher.disconnect()
})

// A block's fact line fades at its end only while it has more to scroll to: a
// word the line cuts then reads as «swipe me», and a line that fits shows no
// mask at all.
const metaEls = {}
const metaRuns = reactive({})
let metaWatchers = []
function markMeta(key) {
  const el = metaEls[key]
  if (el) metaRuns[key] = el.scrollLeft + el.clientWidth < el.scrollWidth - 4
}
watch(
  blocks,
  async () => {
    for (const watcher of metaWatchers) watcher.disconnect()
    metaWatchers = []
    await nextTick()
    for (const key of Object.keys(metaEls)) markMeta(key)
    if (typeof ResizeObserver === 'undefined') return
    for (const [key, el] of Object.entries(metaEls)) {
      if (!el) continue
      const observer = new ResizeObserver(() => markMeta(key))
      observer.observe(el)
      metaWatchers.push(observer)
    }
  },
  { flush: 'post' },
)

defineExpose({ load })
</script>

<style scoped>
/* A block's header row. Phone: the name and the total, then what it holds
   with «Agregar N» under the total. Wide: the button spans both lines. The
   toggle covers the row under its parts; only the delivery days and the
   button take the pointer themselves. */
.pc-cabeza {
  display: grid;
  grid-template-columns: 2.5rem minmax(0, 1fr) auto auto;
  grid-template-areas:
    'avatar nombre opciones importe'
    'avatar meta meta accion';
  column-gap: 0.75rem;
  row-gap: 0.125rem;
  align-items: center;
}
.pc-cabeza-ancha {
  grid-template-columns: 2.5rem minmax(0, 1fr) auto auto;
  grid-template-areas:
    'avatar nombre importe accion'
    'avatar meta meta accion';
}
.pc-opciones {
  grid-area: opciones;
  justify-self: end;
}
/* A chip line that runs past its box fades at the end, so a cut word reads as
   «swipe me» and never as a broken chip. */
.pc-pista {
  mask-image: linear-gradient(to right, #000 calc(100% - 1.5rem), transparent);
}
.pc-avatar {
  grid-area: avatar;
}
.pc-nombre {
  grid-area: nombre;
}
.pc-importe {
  grid-area: importe;
  justify-self: end;
}
.pc-meta {
  grid-area: meta;
}
.pc-accion {
  grid-area: accion;
  justify-self: end;
}
/* A phone's block action is the icon and its count, one 40 px disc: the chips
   beside it keep the line. */
.pc-accion-corta {
  width: 2.5rem;
  padding-left: 0;
  padding-right: 0;
  justify-content: center;
}

/* The desktop table of a block: product, lasts, sold, left, coming,
   quantity, add, price. Scoped: keeps the global sheet in budget. */
.pc-fila {
  display: grid;
  grid-template-columns:
    minmax(0, 2.4fr) 6.5rem 5.5rem 4.5rem 4.5rem 7.5rem 3rem
    minmax(9rem, 1.2fr);
  column-gap: 0.75rem;
  align-items: center;
}
</style>
