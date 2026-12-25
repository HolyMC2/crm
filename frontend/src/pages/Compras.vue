<template>
  <ModuleLayout
    title="Compras"
    :entries="entries"
    :active-key="state.segment"
    :aside="false"
    @select="selectSegment"
  >
    <section
      v-if="guard"
      role="alert"
      class="mx-auto w-full max-w-xl space-y-4 p-6"
    >
      <h1 class="text-xl font-semibold">
        {{ __('Compras is not available') }}
      </h1>
      <p class="text-base text-ink-gray-7">{{ guard }}</p>
      <div class="flex flex-wrap gap-2">
        <Button :label="__('Retry permissions')" @click="retryBoot" />
        <Button :label="__('Copy access request')" @click="copyRequest" />
        <Button :label="__('Back', null, 'Compras')" @click="router.back()" />
      </div>
      <p v-if="copied" role="status" class="text-sm text-ink-gray-6">
        {{ copied }}
      </p>
    </section>
    <!-- relative: the phone's «Nueva compra» FAB sits at its bottom end. -->
    <div v-else class="relative flex min-h-0 flex-1 flex-col">
      <div
        :ref="(el) => (list.scroller.value = el)"
        class="flex min-h-0 flex-1 flex-col overflow-y-auto"
        data-compras-scroller
        @scroll.passive="list.rememberScroll"
      >
        <PowerAppBar
          v-if="list.phone.value"
          v-model:search="list.search.value"
          v-model:search-open="list.searchOpen.value"
          :title="segmentLabel(state.segment)"
          :count="countLabel(state.segment)"
          :loading="list.loading.value && rows.length > 0"
          :entries="phoneEntries"
          :active="state.segment"
          :search-label="__('Search supplier or document')"
          :selectable="rows.length > 0 && canSelect"
          :select-label="facturas ? __('Select bills') : __('Select purchases')"
          :selecting="list.selecting.value"
          :selected-count="list.selected.value.size"
          @select="selectSegment"
          @start-select="list.selecting.value = true"
          @select-all="list.selectAll"
          @clear-selection="list.clearSelection"
        >
          <!-- Search, select and the bell only (Marco 2026-10-28): capture and
               «Surtir» are shortcuts in the search panel. -->
          <template #search-panel>
            <FilterChips
              v-if="facturas"
              inline
              data-compras-chips
              :model-value="state.chip"
              :chips="chipOptions"
              :label="__('Filter bills')"
              @update:model-value="selectChip"
            />
            <section :aria-label="__('Shortcuts')">
              <p class="mb-1.5 text-xs font-medium text-ink-gray-6">
                {{ __('Shortcuts') }}
              </p>
              <div class="flex flex-wrap gap-1.5">
                <CapturarDocumentoButton
                  variant="chip"
                  :targets="['Purchase Order', 'Purchase Invoice']"
                  return-label="Compras"
                />
                <button
                  type="button"
                  :class="chipClass(false)"
                  data-compras-hoy
                  @click="router.push({ name: 'CompraHoy' })"
                >
                  <span
                    class="lucide-layout-dashboard size-3.5"
                    aria-hidden="true"
                  />
                  {{ __('Today', null, 'ComprasHoy') }}
                </button>
                <RouterLink
                  v-if="caps.suppliers"
                  :class="chipClass(false)"
                  data-compras-proveedores
                  :to="{ name: 'ComprasProveedores' }"
                >
                  <span
                    class="lucide-messages-square size-3.5"
                    aria-hidden="true"
                  />
                  {{ __('Suppliers', null, 'Proveedores') }}
                </RouterLink>
                <button
                  type="button"
                  :class="chipClass(false)"
                  data-compras-surtido
                  @click="router.push({ name: 'CompraSurtido' })"
                >
                  <LucideLayers class="size-3.5" aria-hidden="true" />
                  {{ __('Restock from a list', null, 'Surtido') }}
                </button>
                <RouterLink
                  :class="chipClass(false)"
                  data-compras-en-linea
                  :to="{ name: 'CompraEnLinea' }"
                >
                  <span
                    class="lucide-shopping-bag size-3.5"
                    aria-hidden="true"
                  />
                  {{ __('Online purchases', null, 'EnLinea') }}
                </RouterLink>
                <RouterLink
                  v-if="caps.discounts"
                  :class="chipClass(false)"
                  data-compras-descuentos
                  :to="{ name: 'CompraDescuentos' }"
                >
                  <span
                    class="lucide-badge-percent size-3.5"
                    aria-hidden="true"
                  />
                  {{ __('Supplier discounts') }}
                </RouterLink>
                <RouterLink
                  v-if="caps.shipping_rules"
                  :class="chipClass(false)"
                  data-compras-envios
                  :to="{ name: 'CompraEnvios' }"
                >
                  <span class="lucide-truck size-3.5" aria-hidden="true" />
                  {{ __('Shipping rules') }}
                </RouterLink>
                <button
                  type="button"
                  :class="chipClass(false)"
                  data-compras-niveles
                  @click="router.push({ name: 'CompraNiveles' })"
                >
                  <span
                    class="lucide-sliders-horizontal size-3.5"
                    aria-hidden="true"
                  />
                  {{ __('Stock levels', null, 'Niveles') }}
                </button>
                <button
                  type="button"
                  :class="chipClass(false)"
                  data-testid="compras-open-hoja"
                  @click="listToHoja.openInHoja()"
                >
                  <span class="lucide-sheet size-3.5" aria-hidden="true" />
                  {{ __('Open in Sheet', null, 'ListasAHojas') }}
                </button>
                <button
                  type="button"
                  :class="chipClass(false)"
                  data-testid="compras-pin-tablero"
                  @click="listToHoja.openPinSheet()"
                >
                  <span
                    class="lucide-layout-dashboard size-3.5"
                    aria-hidden="true"
                  />
                  {{ __('Pin to Board', null, 'ListasAHojas') }}
                </button>
              </div>
            </section>
            <RecentPicks
              v-if="!list.search.value"
              :picks="recentPurchases.picks.value"
              @pick="openRecent"
              @clear="recentPurchases.clear()"
            />
          </template>
          <template v-if="counts" #summary>
            <span
              >{{ __('To receive', null, CTX) }}
              <strong class="tabular-nums">{{
                countLabel('por-recibir')
              }}</strong></span
            >
            <span
              >{{ __('Bills', null, CTX) }}
              <strong class="tabular-nums">{{
                countLabel('por-facturar')
              }}</strong></span
            >
          </template>
          <template v-if="facturas" #active>
            <FilterChips
              summary
              :model-value="state.chip"
              :chips="chipOptions"
              @update:model-value="selectChip"
            />
          </template>
        </PowerAppBar>
        <!-- Desktop: no section column; the queues are the tab row beside the
             search, so the list keeps the width. One filled button (Nueva
             compra), Surtir tonal, the rest as icons on one island. -->
        <header v-else class="px-4 pb-3 pt-5 sm:px-6" data-compras-encabezado>
          <div class="yields flex flex-wrap items-center gap-x-4 gap-y-3">
            <div class="min-w-0 flex-1 basis-56">
              <h1
                class="title-face truncate text-3xl font-semibold leading-tight text-ink-gray-9"
              >
                {{ __('Compras', null, 'Compras') }}
              </h1>
              <p class="truncate text-sm text-ink-gray-6" :title="subtitle">
                {{ subtitle }}
              </p>
            </div>
            <div class="flex flex-none items-center gap-2">
              <div
                class="flex items-center gap-0.5 rounded-full bg-surface-gray-2 p-0.5"
                data-compras-isla
              >
                <CapturarDocumentoButton
                  variant="island"
                  :targets="['Purchase Order', 'Purchase Invoice']"
                  return-label="Compras"
                />
                <!-- The purchasing manager's rules share one menu; a worker
                     with one of them gets its own icon. -->
                <Dropdown
                  v-if="caps.discounts && caps.shipping_rules"
                  :options="rulesMenu"
                  align="end"
                >
                  <button
                    type="button"
                    :class="ISLAND_ICON"
                    :aria-label="__('Discounts and shipping')"
                    :title="__('Discounts and shipping')"
                    data-compras-reglas
                  >
                    <span
                      class="lucide-badge-percent size-5"
                      aria-hidden="true"
                    />
                  </button>
                </Dropdown>
                <button
                  v-else-if="caps.discounts"
                  type="button"
                  :class="ISLAND_ICON"
                  :aria-label="__('Supplier discounts')"
                  :title="__('Supplier discounts')"
                  data-compras-descuentos
                  @click="router.push({ name: 'CompraDescuentos' })"
                >
                  <span
                    class="lucide-badge-percent size-5"
                    aria-hidden="true"
                  />
                </button>
                <button
                  v-else-if="caps.shipping_rules"
                  type="button"
                  :class="ISLAND_ICON"
                  :aria-label="__('Shipping rules')"
                  :title="__('Shipping rules')"
                  data-compras-envios
                  @click="router.push({ name: 'CompraEnvios' })"
                >
                  <span class="lucide-truck size-5" aria-hidden="true" />
                </button>
                <button
                  v-if="caps.suppliers"
                  type="button"
                  :class="ISLAND_ICON"
                  :aria-label="__('Suppliers', null, 'Proveedores')"
                  :title="__('Suppliers', null, 'Proveedores')"
                  data-compras-proveedores
                  @click="router.push({ name: 'ComprasProveedores' })"
                >
                  <span
                    class="lucide-messages-square size-5"
                    aria-hidden="true"
                  />
                </button>
                <button
                  type="button"
                  :class="ISLAND_ICON"
                  :aria-label="__('Online purchases', null, 'EnLinea')"
                  :title="__('Online purchases', null, 'EnLinea')"
                  data-compras-en-linea
                  @click="router.push({ name: 'CompraEnLinea' })"
                >
                  <span class="lucide-shopping-bag size-5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  :class="ISLAND_ICON"
                  :aria-label="__('Keyboard shortcuts')"
                  :title="`${__('Keyboard shortcuts')} (?)`"
                  :aria-keyshortcuts="'Alt+H'"
                  @click="openShortcutSheet()"
                >
                  <span class="lucide-keyboard size-5" aria-hidden="true" />
                </button>
                <Dropdown :options="listToHoja.dropdownItems.value" align="end">
                  <button
                    type="button"
                    :class="ISLAND_ICON"
                    :aria-label="__('More actions', null, 'ListasAHojas')"
                    :title="__('More actions', null, 'ListasAHojas')"
                    data-testid="compras-list-actions"
                  >
                    <span
                      class="lucide-ellipsis-vertical size-5"
                      aria-hidden="true"
                    />
                  </button>
                </Dropdown>
              </div>
              <button
                type="button"
                :class="['press', BTN_SM.tonal]"
                data-compras-surtido
                @click="router.push({ name: 'CompraSurtido' })"
              >
                <LucideLayers class="size-4" aria-hidden="true" />
                {{ __('Restock from a list', null, 'Surtido') }}
              </button>
              <button
                v-if="boot?.capabilities?.create"
                type="button"
                :class="['press', BTN_SM.filled]"
                data-compras-nueva
                @click="newPurchase"
              >
                <LucidePlus class="size-4" aria-hidden="true" />
                {{ __('New purchase') }}
              </button>
            </div>
          </div>
          <div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
            <div class="w-fit max-w-full">
              <Segmented
                :model-value="state.segment"
                :options="tabs"
                :label="__('Purchases', null, 'Compras')"
                fit="content"
                data-compras-colas
                @update:model-value="selectSegment"
              />
            </div>
            <label
              class="ml-auto flex h-10 min-w-0 flex-1 items-center gap-2 rounded-full bg-surface-gray-2 px-3.5 focus-within:ring-2 focus-within:ring-outline-gray-4 sm:max-w-xs"
            >
              <span
                :class="[
                  list.loading.value && list.search.value
                    ? 'lucide-loader-circle animate-spin'
                    : 'lucide-search',
                  'size-4 flex-none text-ink-gray-5',
                ]"
                aria-hidden="true"
              />
              <input
                v-model="list.search.value"
                type="search"
                enterkeyhint="search"
                class="min-w-0 flex-1 border-0 bg-transparent p-0 text-sm text-ink-gray-9 placeholder:text-ink-gray-5 focus:ring-0"
                :placeholder="__('Search supplier or document')"
                :aria-label="__('Search supplier or document')"
                :aria-keyshortcuts="'/'"
                data-power-search
              />
            </label>
          </div>
          <!-- Facturas: one chip row per step («Todas» first). -->
          <FilterChips
            v-if="facturas"
            class="yields pt-3"
            data-compras-chips
            :model-value="state.chip"
            :chips="chipOptions"
            :label="__('Filter bills')"
            @update:model-value="selectChip"
          />
        </header>
        <!-- Bill captures are rows of Facturas; orders captured here wait above. -->
        <CapturasPendientes
          :targets="['Purchase Order']"
          return-label="Compras"
        />
        <PorComprarCola
          v-if="state.segment === 'por-comprar'"
          :search="state.q"
          :wide="wide"
          @on="queueOn = $event"
          @drafts="queueDrafts = $event"
        />
        <div
          v-if="notice"
          role="status"
          class="mx-4 my-3 flex flex-wrap items-center gap-2 rounded-6 bg-surface-green-1 p-3 text-sm text-ink-green-8 sm:mx-6"
        >
          <span class="min-w-0 flex-1">{{ notice.text }}</span>
          <RouterLink
            v-if="notice.to"
            class="min-h-11 py-2 text-ink-blue-link underline sm:min-h-0 sm:py-0"
            :to="notice.to"
            >{{ notice.label }}</RouterLink
          >
        </div>
        <div
          v-if="problem"
          role="alert"
          class="mx-4 mb-3 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7 sm:mx-6"
        >
          <strong>{{ problem.title }}.</strong> {{ problem.detail }}
          <Button
            v-if="problem.row"
            class="ml-2"
            :label="__('Open purchase')"
            @click="list.openRow(problem.row)"
          />
          <Button
            class="ml-2"
            :label="__('Retry', null, 'Compras')"
            @click="retry"
          />
        </div>
        <div class="flex-1 pb-6">
          <div
            v-if="list.loading.value && !rows.length"
            role="status"
            class="px-6 py-8 text-sm text-ink-gray-6"
          >
            {{ __('Loading purchases…') }}
          </div>
          <div
            v-else-if="!rows.length && !queueShown"
            class="mx-auto max-w-md px-6 py-10 text-center text-ink-gray-7"
          >
            <p class="text-lg font-semibold">{{ emptyTitle }}</p>
            <p class="mt-1 text-sm">{{ emptyBody }}</p>
            <Button
              v-if="
                state.segment === 'por-comprar' && boot?.capabilities?.create
              "
              class="mt-4"
              :label="__('New purchase')"
              @click="newPurchase"
            />
          </div>
          <!-- Where the list has room every queue uses the Facturas grid: one
               header, a column per fact, fitted to the scroller's width. -->
          <div
            v-if="wide && rows.length"
            class="flex items-center border-b border-outline-gray-1 text-sm text-ink-gray-6"
            aria-hidden="true"
            data-compras-columnas
          >
            <span v-if="canSelect" class="w-10 flex-none" />
            <span
              class="compras-fila min-w-0 flex-1 px-4 py-2 sm:px-6"
              :class="canSelect ? 'sm:pl-2' : ''"
              :style="{ gridTemplateColumns: gridColumns }"
            >
              <span>{{ __('Supplier', null, 'Compras') }}</span>
              <span>{{ __('Step', null, 'Compras') }}</span>
              <span v-if="facturas && showCol('due')">{{
                __('Due', null, 'Compras')
              }}</span>
              <span v-else-if="!facturas && showCol('delivery')">{{
                __('Delivery', null, 'Compras')
              }}</span>
              <span v-if="facturas && showCol('balance')" class="text-right">{{
                __('Balance', null, 'Compras')
              }}</span>
              <span v-else-if="!facturas && showCol('progress')">{{
                __('Progress', null, 'Compras')
              }}</span>
              <span class="text-right">{{ __('Total', null, 'Compras') }}</span>
            </span>
          </div>
          <ul
            v-if="rows.length"
            :ref="(el) => (list.listbox.value = el)"
            tabindex="0"
            class="divide-y divide-outline-gray-1 text-base focus:outline-none"
            :class="
              queueShown
                ? 'mx-4 overflow-hidden rounded-7 bg-surface-gray-1 sm:mx-6'
                : ''
            "
            role="listbox"
            :aria-label="segmentLabel(state.segment)"
            :aria-multiselectable="true"
            :aria-activedescendant="
              list.focusKey.value ? list.domId(list.focusKey.value) : undefined
            "
          >
            <li
              v-for="row in rows"
              :id="list.domId(rowKey(row))"
              :key="rowKey(row)"
              role="option"
              :aria-selected="list.selected.value.has(rowKey(row))"
              :data-row-key="rowKey(row)"
              class="group relative"
              :class="[
                list.focusKey.value === rowKey(row) ? 'bg-surface-gray-2' : '',
                list.selected.value.has(rowKey(row))
                  ? 'bg-[var(--muelle-secondary-container)] text-[var(--muelle-on-secondary-container)]'
                  : '',
              ]"
            >
              <div class="flex items-start">
                <label
                  v-if="
                    canSelect && (!list.phone.value || list.selecting.value)
                  "
                  class="flex w-10 shrink-0 cursor-pointer items-center justify-end"
                  :class="wide ? 'min-h-12' : 'min-h-14'"
                  :aria-label="__('Select {0}', [row.name])"
                >
                  <input
                    type="checkbox"
                    class="h-5 w-5 rounded-4"
                    :checked="list.selected.value.has(rowKey(row))"
                    @change="list.toggleRow(row)"
                  />
                </label>
                <div
                  v-if="wide"
                  class="compras-fila min-h-12 min-w-0 flex-1 cursor-pointer px-4 py-2 hover:bg-surface-gray-1 sm:px-6"
                  :class="canSelect ? 'sm:pl-2' : ''"
                  :style="{ gridTemplateColumns: gridColumns }"
                  :title="row.name"
                  data-compras-fila
                  @click="onRowOpen($event, row)"
                >
                  <span class="min-w-0">
                    <a
                      :href="recordHref(row)"
                      class="block truncate text-base font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link"
                      :class="row.party ? 'text-ink-gray-9' : 'text-ink-gray-7'"
                      :title="partyOf(row)"
                      @click.stop="onRowOpen($event, row)"
                      >{{ partyOf(row) }}</a
                    >
                    <span
                      v-if="desktopMeta(row)"
                      class="num block truncate text-sm text-ink-gray-6"
                      >{{ desktopMeta(row) }}</span
                    >
                  </span>
                  <span
                    class="min-w-0 text-sm"
                    :class="
                      refusalOf(row) &&
                      registrationHere(row)?.state !== 'failed'
                        ? 'break-words text-ink-red-7'
                        : 'text-ink-gray-8'
                    "
                    data-compras-paso
                  >
                    <template
                      v-if="
                        refusalOf(row) &&
                        registrationHere(row)?.state !== 'failed'
                      "
                      >{{ refusalOf(row) }}</template
                    >
                    <button
                      v-else-if="pillOf(row)"
                      type="button"
                      class="press relative inline-flex min-h-8 max-w-full items-center whitespace-nowrap rounded-full bg-surface-gray-2 px-3 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-3 disabled:opacity-50"
                      :aria-label="`${pillOf(row).label}: ${partyOf(row)}`"
                      :title="pillOf(row).label"
                      :disabled="
                        pillOf(row).busy ||
                        busyRow === `${pillOf(row).verb}:${row.name}`
                      "
                      data-compras-paso-pill
                      @click.stop="runPill(row)"
                    >
                      <span
                        class="truncate"
                        :class="{ invisible: pillOf(row).busy }"
                        >{{ pillOf(row).short || pillOf(row).label }}</span
                      ><span
                        v-if="pillOf(row).busy"
                        class="lucide-loader-circle absolute inset-0 m-auto size-4 animate-spin"
                        aria-hidden="true"
                      />
                    </button>
                    <span
                      v-else-if="statusLabel(row)"
                      class="break-words text-ink-gray-6"
                      >{{ statusLabel(row) }}</span
                    >
                    <span
                      v-if="
                        registrationHere(row)?.state === 'failed' &&
                        refusalOf(row)
                      "
                      class="mt-0.5 block break-words text-xs text-ink-red-7"
                      data-compras-registro
                      >{{ refusalOf(row) }}</span
                    >
                  </span>
                  <span
                    v-if="facturas && showCol('due')"
                    class="whitespace-nowrap text-sm"
                    :class="
                      overdue(row)
                        ? 'font-medium text-ink-red-7'
                        : 'text-ink-gray-8'
                    "
                    >{{ row.due_date ? shortDate(row.due_date) : '' }}</span
                  >
                  <span
                    v-else-if="!facturas && showCol('delivery')"
                    class="text-sm text-ink-gray-8"
                    data-testid="compras-entrega"
                    ><span class="whitespace-nowrap">{{
                      row.due_date ? shortDate(row.due_date) : ''
                    }}</span
                    ><span
                      v-if="lateDays(row)"
                      class="block font-medium text-ink-red-7"
                      >{{ __('Late', null, 'Compras') }}</span
                    ></span
                  >
                  <span
                    v-if="facturas && showCol('balance')"
                    class="num text-right text-sm text-ink-gray-8"
                    >{{
                      balanceOf(row) ? money(balanceOf(row), row.currency) : ''
                    }}</span
                  >
                  <span
                    v-else-if="!facturas && showCol('progress')"
                    class="flex min-w-0 flex-col text-sm"
                  >
                    <span
                      v-if="row.kind === 'orden' && Number(row.docstatus) === 1"
                      class="break-words text-ink-gray-8"
                      >{{ progressLabel(row) }}</span
                    >
                    <span
                      v-if="row.in_receipt"
                      class="break-words text-ink-amber-8"
                      >{{ __('Receipt in progress') }}</span
                    >
                    <span
                      v-if="billPending(row)"
                      class="break-words text-ink-blue-7"
                      >{{ __('Bill pending') }}</span
                    >
                  </span>
                  <span
                    class="num text-right text-md font-semibold text-ink-gray-9"
                    data-compras-total
                    >{{ totalOf(row) }}</span
                  >
                </div>
                <a
                  v-else
                  :href="recordHref(row)"
                  class="flex min-h-14 min-w-0 flex-1 items-center gap-3 px-4 py-2 hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:px-6"
                  :class="
                    canSelect && (!list.phone.value || list.selecting.value)
                      ? 'pl-2 sm:pl-2'
                      : ''
                  "
                  @click="onRowOpen($event, row)"
                >
                  <Icon
                    :icon="KIND_ICONS[row.kind] || 'shopping-cart'"
                    class="h-4 w-4 shrink-0 text-ink-gray-5"
                  />
                  <span class="min-w-0 flex-1">
                    <!-- Two-line phone row: line 1 is the name, line 2 is
                         delivery (or bill/request meta) with the total at the
                         line's end. -->
                    <span
                      class="block truncate text-base font-medium leading-6 large-text:whitespace-normal"
                      :class="row.party ? 'text-ink-gray-9' : 'text-ink-gray-7'"
                      data-compras-nombre
                    >
                      {{ partyOf(row) }}
                    </span>
                    <span
                      class="flex min-w-0 items-baseline gap-x-2 text-sm leading-5 text-ink-gray-6 large-text:flex-wrap"
                    >
                      <template v-if="facturas">
                        <span class="min-w-0 truncate">{{
                          facturaLine(row)
                        }}</span>
                        <span
                          v-if="dueText(row)"
                          class="shrink-0 whitespace-nowrap large-text:shrink large-text:whitespace-normal"
                          :class="
                            overdue(row) ? 'font-medium text-ink-red-7' : ''
                          "
                          data-testid="compras-vence"
                          >{{ dueText(row) }}</span
                        >
                      </template>
                      <span
                        v-else-if="row.kind === 'solicitud'"
                        class="min-w-0 truncate"
                        data-testid="compras-entrega"
                        >{{
                          row.due_date
                            ? __(
                                'Request, delivery {0}',
                                [shortDate(row.due_date)],
                                CTX,
                              )
                            : __('Request', null, CTX)
                        }}</span
                      >
                      <template v-else>
                        <span v-if="phoneState(row)" class="min-w-0 truncate">{{
                          phoneState(row)
                        }}</span>
                        <span
                          v-if="
                            !FACTURA_KINDS.includes(row.kind) && row.due_date
                          "
                          class="min-w-0 truncate"
                          data-testid="compras-entrega"
                          >{{ __('Delivery {0}', [shortDate(row.due_date)])
                          }}<span
                            v-if="lateDays(row)"
                            class="font-medium text-ink-red-7"
                            >, {{ __('late', null, 'Compras') }}</span
                          ></span
                        >
                      </template>
                      <span
                        v-if="totalOf(row)"
                        class="num ml-auto shrink-0 text-right text-sm font-semibold text-ink-gray-9"
                        data-compras-total
                        >{{ totalOf(row) }}</span
                      >
                    </span>
                    <span
                      v-if="
                        hasArrived(row) || row.in_receipt || billPending(row)
                      "
                      class="block truncate text-sm text-ink-gray-8"
                    >
                      <template v-if="hasArrived(row)">{{
                        progressLabel(row)
                      }}</template
                      ><template v-if="row.in_receipt"
                        ><span v-if="hasArrived(row)" aria-hidden="true"
                          >,&nbsp;</span
                        ><span class="text-ink-amber-8">{{
                          __('Receipt in progress')
                        }}</span></template
                      ><template v-if="billPending(row)"
                        ><span
                          v-if="hasArrived(row) || row.in_receipt"
                          aria-hidden="true"
                          >,&nbsp;</span
                        ><span class="text-ink-blue-7">{{
                          __('Bill pending')
                        }}</span></template
                      >
                    </span>
                    <span
                      v-if="refusalOf(row)"
                      class="block break-words text-sm text-ink-red-7"
                      data-compras-registro
                      >{{ refusalOf(row) }}</span
                    >
                  </span>
                </a>
                <!-- The phone's lit step: one word in a tonal pill at the row's
                     end, so the name keeps the width it needs. -->
                <button
                  v-if="
                    list.phone.value && !list.selecting.value && pillOf(row)
                  "
                  type="button"
                  class="flex min-h-14 shrink-0 items-center pr-4"
                  :aria-label="`${pillOf(row).label}: ${partyOf(row)}`"
                  :disabled="
                    pillOf(row).busy ||
                    busyRow === `${pillOf(row).verb}:${row.name}`
                  "
                  data-compras-pill
                  @click="runPill(row)"
                >
                  <span
                    class="press relative inline-flex min-h-8 items-center whitespace-nowrap rounded-full bg-surface-gray-2 px-3 text-sm font-medium text-ink-gray-8"
                    ><span :class="{ invisible: pillOf(row).busy }">{{
                      pillOf(row).short || pillOf(row).label
                    }}</span
                    ><span
                      v-if="pillOf(row).busy"
                      class="lucide-loader-circle absolute inset-0 m-auto size-4 animate-spin"
                      aria-hidden="true"
                  /></span>
                </button>
              </div>
              <!-- The focused row's next steps, each with its key (desktop; a phone opens the record). -->
              <div
                v-if="
                  !list.phone.value &&
                  list.focusKey.value === rowKey(row) &&
                  rowActions(row).length
                "
                class="flex flex-wrap justify-end gap-1 px-4 pb-2"
                data-row-actions
              >
                <button
                  v-for="action in rowActions(row)"
                  :key="action.key"
                  type="button"
                  class="press inline-flex min-h-8 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-3 disabled:opacity-50"
                  :aria-keyshortcuts="action.hint"
                  :disabled="busyRow === `${action.key}:${row.name}`"
                  @click="
                    action.step
                      ? runStep(action.key, row)
                      : runVerb(action.key, row)
                  "
                >
                  <span
                    v-if="busyRow === `${action.key}:${row.name}`"
                    class="lucide-loader-circle size-4 animate-spin"
                    aria-hidden="true"
                  />
                  <Icon v-else :icon="action.icon" class="h-4 w-4" />
                  {{ action.label }}
                  <kbd
                    v-if="action.hint"
                    class="num rounded-4 bg-surface-gray-2 px-1.5 text-xs leading-5 text-ink-gray-6"
                    >{{ action.hint }}</kbd
                  >
                </button>
              </div>
            </li>
          </ul>
          <div v-if="list.hasMore.value" class="px-4 py-4 sm:px-6">
            <Button
              :label="__('Load more', null, 'Compras')"
              :loading="list.loading.value"
              class="min-h-11 w-full sm:w-auto"
              @click="list.load({ more: true })"
            />
          </div>
          <!-- Room under the last row for the FAB. -->
          <div
            v-if="list.phone.value && boot?.capabilities?.create"
            class="h-20"
            aria-hidden="true"
          />
        </div>

        <PowerBulkBar
          v-if="list.selected.value.size && facturas"
          :count="list.selected.value.size"
          :label="__('Selected bills')"
        >
          <Button
            v-if="facturasCaps.books"
            class="min-h-12 sm:min-h-8"
            :label="__('Register', null, 'Gastos')"
            data-bulk-registrar
            @click="bulkRegisterOpen = true"
          >
            <template #prefix><LucideCheck class="h-4 w-4" /></template>
          </Button>
          <Button
            v-if="facturasCaps.pay"
            variant="solid"
            class="min-h-12 sm:min-h-8"
            :label="__('Pay', null, 'Gastos')"
            data-bulk-pagar
            @click="bulkPayOpen = true"
          />
          <template v-if="!facturasCaps.books && !facturasCaps.pay">
            <p class="w-full text-sm text-ink-gray-7 sm:w-auto">
              {{
                __(
                  'Registering and paying several bills is for whoever keeps the books.',
                )
              }}
            </p>
          </template>
        </PowerBulkBar>
        <PowerBulkBar
          v-else-if="list.selected.value.size"
          :count="list.selected.value.size"
          :label="__('Selected purchases')"
        >
          <Button
            v-if="caps.confirm"
            variant="solid"
            class="min-h-12 sm:min-h-8"
            :label="__('Confirm', null, 'Compras')"
            @click="bulkOpen = true"
          >
            <template #prefix><LucideCheck class="h-4 w-4" /></template>
          </Button>
          <template v-else>
            <p class="w-full text-sm text-ink-gray-7 sm:w-auto">
              {{
                __(
                  'Confirming purchases is for whoever may confirm them. Ask for it.',
                )
              }}
            </p>
            <Button
              class="min-h-12 sm:min-h-8"
              :label="__('Copy request')"
              @click="copyConfirmRequest"
            />
          </template>
        </PowerBulkBar>
      </div>
      <!-- The one create action of the list (Shell SPEC §2.2.6). -->
      <Fab
        v-if="
          list.phone.value &&
          boot?.capabilities?.create &&
          !list.selecting.value
        "
        :label="__('New purchase')"
        @click="newPurchase"
      />
    </div>

    <BulkConfirmSheet
      v-model="bulkOpen"
      :rows="list.selectedRows.value"
      @done="bulkDone"
      @open="openFromResult"
    />
    <BulkPaySheet
      v-if="facturas"
      v-model="bulkPayOpen"
      :rows="selectedBills"
      @done="bulkPaid"
      @open="openFromResult"
      @narrow="narrow"
    />
    <BulkRegisterSheet
      v-if="facturas"
      v-model="bulkRegisterOpen"
      :rows="selectedBills"
      @done="bulkRegistered"
    />
    <PayDialog
      v-if="facturas"
      v-model="payOpen"
      :name="payRow?.name || ''"
      :party="payRow?.party || ''"
      @paid="paid"
      @failed="payFailed"
      @release="list.openRow(payRow)"
      @review="(reason) => ask(payRow, 'review', reason)"
      @setup="
        ask(
          payRow,
          'review',
          __('This company needs a bank or cash account to pay from.'),
        )
      "
    />
    <ApprovalDialog
      v-if="facturas"
      v-model="approval.open"
      :name="approval.name"
      :label="approval.label"
      :action="approval.action"
      :reason="approval.reason"
      @sent="list.load({ quiet: true })"
    />
    <ConfirmSheet
      v-if="facturas"
      v-model:open="registerOpen"
      :copy="registerCopy"
      @confirm="register"
    />
    <HandoffDialog
      v-model="handoff.open"
      doctype="Purchase Order"
      :name="handoff.name"
      :action="handoff.action"
      :title="handoff.title"
      :reason="handoff.reason"
      @sent="list.load({ quiet: true })"
    />
    <PinToTableroSheet
      v-if="listToHoja.pinMounted.value"
      v-model:open="listToHoja.pinOpen.value"
      :spec="listToHoja.pinSpec.value"
    />
  </ModuleLayout>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useElementSize } from '@vueuse/core'
import { Button, Dropdown, toast } from 'frappe-ui'
import { PinToTableroSheet, useListToHoja } from '@/composables/useListToHoja'
import {
  dayDiff,
  formatDate,
  formatQty,
  looksLikeId,
  parseServerDate,
} from '@/utils/display'
import { fitColumns } from '@/utils/fitColumns'
import { requestShort } from '@/components/documentos/compras/words'
import { useTableWidth } from '@/composables/useTableWidth'
import ModuleLayout from '@/components/shell/ModuleLayout.vue'
import { Fab, FilterChips, Segmented } from '@/components/ui'
import BulkConfirmSheet from '@/components/compras/BulkConfirmSheet.vue'
import CapturarDocumentoButton from '@/components/captura/CapturarDocumentoButton.vue'
import CapturasPendientes from '@/components/captura/CapturasPendientes.vue'
const PorComprarCola = defineAsyncComponent(
  () => import('@/components/compras/porcomprar/PorComprarCola.vue'),
)
// Facturas' sheets mount on their first open.
const PayDialog = defineAsyncComponent(
  () => import('@/components/gastos/PayDialog.vue'),
)
const ApprovalDialog = defineAsyncComponent(
  () => import('@/components/gastos/ApprovalDialog.vue'),
)
const BulkPaySheet = defineAsyncComponent(
  () => import('@/components/gastos/BulkPaySheet.vue'),
)
const BulkRegisterSheet = defineAsyncComponent(
  () => import('@/components/compras/BulkRegisterSheet.vue'),
)
const ConfirmSheet = defineAsyncComponent(
  () => import('@/components/documentos/ConfirmSheet.vue'),
)
import HandoffDialog from '@/components/compras/HandoffDialog.vue'
import PowerAppBar from '@/components/power/PowerAppBar.vue'
import RecentPicks from '@/components/ui/RecentPicks.vue'
import { chipClass } from '@/components/ui/chipClass'
import { useRecentPicks } from '@/composables/useRecentPicks'
import PowerBulkBar from '@/components/power/PowerBulkBar.vue'
import { openShortcutSheet } from '@/composables/shellKeyboard'
import { usePowerList } from '@/composables/usePowerList'
import { dueLabel, orderBillsRoute } from '@/composables/useGastos'
import {
  NEW_BILL,
  billRefusals,
  newBillQuery,
  registerInBackground,
  startBilling,
  takeBillRefusal,
} from '@/composables/useBillRegistrations'
import { registrationOf } from '@/composables/gastosRegistrations'
import { offerUndo, runUndo } from '@/composables/powerUndo'
import {
  loadBillWarehouse,
  warehouseRows,
} from '@/components/gastos/billAlmacen'
import {
  CTX,
  LIST_LIVE_DOCTYPES,
  QUEUE_KEYS,
  SEGMENTS,
  STEP_ICONS,
  VERB_KEYS,
  comprasApi,
  comprasBoot,
  facturaChips,
  hasArrived,
  listHref,
  listMemoryKey,
  loadComprasBoot,
  money,
  normalizeSegment,
  parseDone,
  problemOf,
  progressLabel,
  qty,
  queueShortcuts,
  queueState,
  recordRoute,
  rowKey,
  rowStep,
  rowTotal,
  segmentLabel,
  statusLabel,
  stepPill,
} from '@/composables/useCompras'
import {
  newReceiptRoute,
  refusals,
  startReceiving,
  takeRefusal,
} from '@/composables/useRecepcion'
import { whenIdle } from '@/utils/idleWarm'
import Icon from '@/components/Icon.vue'
import LucideLayers from '~icons/lucide/layers'
import LucidePlus from '~icons/lucide/plus'
import LucideCheck from '~icons/lucide/check'

const route = useRoute()
const router = useRouter()
const boot = comprasBoot
const counts = ref(null)
const copied = ref('')
const notice = ref(null)
const busyRow = ref('')
const bulkOpen = ref(false)
const handoff = reactive({
  open: false,
  name: '',
  action: '',
  title: '',
  reason: '',
})
// The URL is the state: list, search and focused purchase.
const state = computed(() => queueState(route.query))
const caps = computed(() => boot.value?.capabilities || {})
// The desktop header's controls: one island of icons, one tonal, one filled.
const ISLAND_ICON =
  'press flex size-9 items-center justify-center rounded-full text-ink-gray-7 hover:bg-surface-gray-3 hover:text-ink-gray-9'
const BTN_SM = Object.freeze({
  filled:
    'inline-flex h-10 items-center gap-2 rounded-full bg-surface-gray-10 px-4 text-sm font-medium text-ink-base hover:bg-surface-gray-9 disabled:opacity-50',
  tonal:
    'inline-flex h-10 items-center gap-2 rounded-full bg-surface-gray-2 px-4 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-3 disabled:opacity-50',
})
const rulesMenu = computed(() => [
  {
    label: __('Supplier discounts'),
    onClick: () => router.push({ name: 'CompraDescuentos' }),
  },
  {
    label: __('Shipping rules'),
    onClick: () => router.push({ name: 'CompraEnvios' }),
  },
])

const listToHoja = useListToHoja(
  () => ({
    source: 'compras',
    filters: {
      q: state.value.q?.trim() || undefined,
      segment: state.value.segment || undefined,
      chip: facturas.value ? state.value.chip || undefined : undefined,
    },
    boot: boot.value,
    title: segmentLabel(state.value.segment),
  }),
  { router },
)

// Facturas: every purchase bill and its next step (doco compras_facturas).
const facturas = computed(() => state.value.segment === 'por-facturar')
const facturasCaps = ref({})
const canSelect = computed(
  () => state.value.segment === 'por-comprar' || facturas.value,
)
const list = usePowerList({
  name: 'compras',
  routeName: 'Compras',
  filters: (query) => {
    const s = queueState(query)
    return [s.segment, s.q, s.chip]
  },
  memoryKey: listMemoryKey,
  fetch: ({ start, page_length }) =>
    comprasApi('queue', {
      segment: state.value.segment,
      search: state.value.q.trim(),
      ...(facturas.value ? { chip: state.value.chip } : {}),
      start,
      page_length,
    }),
  onPage: (page) => {
    if (page.counts) counts.value = page.counts
    if (page.facturas) facturasCaps.value = page.facturas
  },
  problemOf,
  rowKey,
  focusOf: (row) => row.name,
  open: (row, extra) => router.push(recordRouteFor(row, extra)),
  keys: QUEUE_KEYS,
  verbs: {
    confirm: (row, { selectedRows }) =>
      selectedRows.length && caps.value.confirm
        ? (bulkOpen.value = true)
        : runVerb('confirm', row),
    receive: (row) => runVerb('receive', row),
    bill: (row) => runVerb('bill', row),
    pay: (row, { selectedRows }) =>
      facturas.value && selectedRows.length && facturasCaps.value.pay
        ? (bulkPayOpen.value = true)
        : runVerb('pay', row),
  },
  shortcuts: () => queueShortcuts(caps.value),
  enabled: () => Boolean(boot.value?.enabled),
  paused: () => Boolean(guard.value),
  // Bulk: confirming prepared purchases (Por comprar), registering and paying
  // bills (Facturas).
  selectable: () => canSelect.value,
  live: { doctypes: LIST_LIVE_DOCTYPES, minIntervalMs: 5000 },
})
// Por comprar: the queue Muelle proposes sits above the list; the drafts it
// shows as blocks leave the list, while the tab counts documents only.
const queueOn = ref(false)
const queueDrafts = ref(new Set())
const queueShown = computed(
  () => state.value.segment === 'por-comprar' && queueOn.value,
)
const rows = computed(() =>
  queueShown.value && queueDrafts.value.size
    ? list.rows.value.filter((row) => !queueDrafts.value.has(row.name))
    : list.rows.value,
)
const problem = list.problem
// Where the list has room the queue is a table (header and columns),
// elsewhere a list of rows.
const wide = useTableWidth(list.scroller)
const { width: scrollerWidth } = useElementSize(list.scroller)
const todayDate = computed(
  () => parseServerDate(boot.value?.today) || new Date(),
)
function shortDate(value) {
  return value
    ? formatDate(value, { now: todayDate.value, relative: false })
    : ''
}
function partyOf(row) {
  if (row.party) return row.party
  if (row.kind === 'solicitud') {
    const raw = row.first_item || (row.title !== row.name ? row.title : '')
    const title = requestShort(raw)
    return title && !looksLikeId(title)
      ? title
      : __('Purchase request', null, 'Compras')
  }
  if (row.kind === 'captura')
    return row.file_name || __('Captured bill', null, 'Compras')
  return __('Supplier not visible')
}
function itemCountText(row) {
  const count = Number(row.item_count ?? row.items_count ?? 0)
  if (count > 0)
    return count === 1
      ? __('1 item', null, CTX)
      : __('{0} items', [qty(count)], CTX)
  if (
    row.ordered_qty !== null &&
    row.ordered_qty !== undefined &&
    Number(row.ordered_qty) > 0
  )
    return formatQty(row.ordered_qty, row.uom)
  return ''
}
function desktopMeta(row) {
  if (facturas.value || FACTURA_KINDS.includes(row.kind))
    return facturaLine(row)
  const items = itemCountText(row)
  if (row.kind === 'solicitud')
    return items
      ? `${__('Request', null, CTX)}, ${items}`
      : __('Request', null, CTX)
  return items
}
function phoneState(row) {
  if (FACTURA_KINDS.includes(row.kind)) return facturaLine(row)
  if (state.value.segment === 'por-comprar' && Number(row.docstatus) === 0)
    return ''
  if (
    state.value.segment === 'por-recibir' &&
    Number(row.docstatus) === 1 &&
    ['To Receive and Bill', 'To Receive'].includes(row.status)
  )
    return ''
  return statusLabel(row)
}
const COL_WIDTH = Object.freeze({
  step: 148,
  delivery: 128,
  progress: 200,
  due: 112,
  balance: 120,
  total: 120,
})
const COL_TRACK = Object.freeze({
  step: 'minmax(0, 1.3fr)',
  delivery: '8rem',
  progress: 'minmax(0, 1.5fr)',
  due: '7rem',
  balance: '7.5rem',
  total: '7.5rem',
})
function rowHasProgress(row) {
  if (!row) return false
  if (row.kind === 'orden' && Number(row.docstatus) === 1)
    return Boolean(progressLabel(row) || row.in_receipt || billPending(row))
  return Boolean(row.in_receipt || billPending(row))
}
const hasAnyProgress = computed(
  () => !facturas.value && rows.value.some(rowHasProgress),
)
const visibleCols = computed(() => {
  const chosen = facturas.value
    ? ['step', 'due', 'balance', 'total']
    : hasAnyProgress.value
      ? ['step', 'delivery', 'progress', 'total']
      : ['step', 'delivery', 'total']
  return fitColumns(chosen, {
    widths: COL_WIDTH,
    dropOrder: facturas.value ? ['balance', 'due'] : ['progress', 'delivery'],
    room: scrollerWidth.value,
    fixed: (canSelect.value ? 40 : 0) + 240 + 48,
    gap: 16,
  })
})
function showCol(key) {
  return visibleCols.value.has(key)
}
const gridColumns = computed(() => {
  const order = facturas.value
    ? ['step', 'due', 'balance', 'total']
    : ['step', 'delivery', 'progress', 'total']
  const tracks = ['minmax(0, 2.2fr)']
  for (const key of order) if (showCol(key)) tracks.push(COL_TRACK[key])
  return tracks.join(' ')
})
// What each kind of row is, by sight.
const KIND_ICONS = Object.freeze({
  solicitud: 'clipboard',
  orden: 'shopping-cart',
  factura: 'receipt',
  captura: 'scan-line',
  recepcion: 'truck',
})
const KIND_WORDS = {
  orden: () => __('Order', null, 'Compras'),
  factura: () => __('Bill', null, 'Compras'),
  captura: () => __('Capture', null, 'Compras'),
  recepcion: () => __('Receipt', null, 'Compras'),
}
/** «Bill 6350, Captura»: what the row is, its supplier folio and where it came from (a receipt's source is the receipt itself: said once). */
function facturaLine(row) {
  const kind = KIND_WORDS[row.kind]?.() || ''
  const folio = row.bill_no && !/^[0-9a-f-]{36}$/i.test(row.bill_no)
  return [
    folio ? `${kind} ${row.bill_no}` : kind,
    row.kind === 'factura' && Number(row.docstatus) === 0
      ? __('Draft', null, 'Compras')
      : '',
    row.source !== kind ? row.source : '',
  ]
    .filter(Boolean)
    .join(', ')
}
/** A bill still owed says when it is due, in days (Gastos' words); the rest say nothing. */
function dueText(row) {
  return balanceOf(row) ? dueLabel(row.due_date, boot.value?.today) : ''
}
function balanceOf(row) {
  return row.kind === 'factura' && Number(row.docstatus) === 1
    ? Number(row.outstanding_amount || 0)
    : 0
}
function totalOf(row) {
  return rowTotal(row)
}
// A bill that is owed and past its due date: its date in red.
function overdue(row) {
  if (!balanceOf(row) || !row.due_date) return false
  const date = parseServerDate(row.due_date)
  return Boolean(date && dayDiff(date) < 0)
}
const chipOptions = computed(() =>
  facturaChips(facturasCaps.value).map((chip) => ({
    value: chip.value,
    label: __(chip.label, null, 'Compras'),
    count:
      chip.value && counts.value?.chips?.[chip.value]
        ? countText(counts.value.chips[chip.value])
        : undefined,
  })),
)
function selectChip(value) {
  list.clearSelection()
  list.navigate({ chip: value || '' })
}
const selectedBills = computed(() =>
  list.selectedRows.value.filter((row) => row.kind === 'factura'),
)
// A draft bill «Registrar» sent (here or from its page): «Registrando…» on its
// row until it posts; refused, why and «Resolver», which opens the bill's fix.
function registrationHere(row) {
  return row.kind === 'factura' && Number(row.docstatus) === 0
    ? registrationOf(row.name)
    : null
}
function pillOf(row) {
  const registration = registrationHere(row)?.state
  // On its way: a spinner in the step's own pill, at its width, so the
  // amount stays where it was.
  if (registration === 'queued') {
    const step = stepPill(row, { bills: facturasCaps.value.bills })
    return {
      verb: 'registrando',
      label: __('Registering…'),
      short: step?.short || step?.label || __('Register', null, 'Gastos'),
      busy: true,
    }
  }
  if (registration === 'failed')
    return { verb: 'resolver', label: __('Resolve'), short: __('Resolve') }
  return stepPill(row, { bills: facturasCaps.value.bills })
}
// «Facturar» refused after the bill opened, by order or receipt: why, on its
// row, until the next «Facturar» there or a list without it.
const billRefused = reactive(new Map())
/** Why the row's bill did not go: its registration's refusal, or its draft's. */
function refusalOf(row) {
  const registration = registrationHere(row)
  if (registration?.state === 'failed') return registration.message
  return billRefused.get(row.name) || ''
}
const countText = (n) => (counts.value?.capped && n >= 500 ? '500+' : String(n))
function countLabel(value) {
  if (!counts.value || counts.value[value] === undefined) return undefined
  return countText(counts.value[value])
}
const entries = computed(() =>
  SEGMENTS.map((s) => ({
    ...s,
    label:
      countLabel(s.value) !== undefined
        ? `${segmentLabel(s.value)} · ${countLabel(s.value)}`
        : segmentLabel(s.value),
  })),
)
// The queues as the desktop's tab row, each with its count.
const tabs = computed(() =>
  SEGMENTS.map((s) => ({
    value: s.value,
    label: segmentLabel(s.value),
    count: countLabel(s.value),
  })),
)
const phoneEntries = computed(() =>
  SEGMENTS.map((s) => ({
    ...s,
    title: segmentLabel(s.value),
    count: countLabel(s.value),
  })),
)
const guard = computed(() =>
  boot.value && !boot.value.enabled
    ? boot.value.reason ||
      __('Ask your manager for access to purchase orders or purchase requests.')
    : '',
)
const subtitle = computed(
  () =>
    ({
      'por-comprar': __('Drafts to confirm and requests waiting for an order.'),
      'por-recibir': __('Confirmed orders with goods still to arrive.'),
      'por-facturar': __('Every purchase bill and what it waits for.'),
      historial: __('Fully received, closed or cancelled orders.'),
    })[state.value.segment],
)
const emptyTitle = computed(() =>
  state.value.q ? __('No purchases match') : __('Nothing here'),
)
const emptyBody = computed(() =>
  state.value.q
    ? __('Try another supplier or document number.')
    : state.value.segment === 'por-recibir'
      ? __('When you confirm a purchase it waits here until it arrives.')
      : state.value.segment === 'por-comprar'
        ? __('Start a purchase or wait for a purchase request.')
        : state.value.segment === 'por-facturar'
          ? state.value.chip
            ? __('No bills in this filter. Try All.')
            : __(
                'Orders to bill, bill captures and bills to register, receive or pay wait here.',
              )
          : __('Received and closed purchases and finished bills appear here.'),
)

/** The record's route; going back lands on this row of this list. */
function recordRouteFor(row, extra = {}) {
  const back = listHref(list.returnQuery(row))
  const route = recordRoute(row)
  if (route.name === 'CompraCaptura')
    return {
      ...route,
      query: { return_to: `/crm${back}`, return_label: 'Compras', ...extra },
    }
  return { ...route, query: { list: back, ...extra } }
}
// The purchases opened lately on this device, in the search panel.
const recentPurchases = useRecentPicks('muelle:compras-recent')
function onRowOpen(event, row) {
  if (row.party)
    recentPurchases.touch({
      name: row.name,
      doctype: row.kind,
      label: row.party,
    })
  list.onRowClick(event, row)
}
function openRecent(pick) {
  list.searchOpen.value = false
  router.push(recordRoute({ name: pick.name, kind: pick.doctype }))
}
const RECORD_PATHS = Object.freeze({
  CompraSolicitud: 'solicitud',
  CompraFactura: 'factura',
  CompraCaptura: 'captura',
  CompraRecepcion: 'recepcion',
})
function recordHref(row) {
  const target = recordRouteFor(row)
  const kind = RECORD_PATHS[target.name] || 'orden'
  return `/crm/compras/${kind}/${encodeURIComponent(row.name)}?${new URLSearchParams(target.query)}`
}

// An order that should have arrived and has not: its delivery in red.
function lateDays(row) {
  if (row.kind !== 'orden' || Number(row.docstatus) !== 1) return 0
  if (Number(row.per_received) >= 100) return 0
  if (['Closed', 'Completed', 'On Hold'].includes(row.status)) return 0
  const date = parseServerDate(row.due_date)
  const diff = date ? dayDiff(date) : 0
  return diff < 0 ? -diff : 0
}

function billPending(row) {
  return (
    row.kind === 'orden' &&
    Number(row.docstatus) === 1 &&
    Number(row.per_received || 0) > 0 &&
    Number(row.per_billed || 0) < 100
  )
}

const FACTURA_KINDS = ['factura', 'captura', 'recepcion']
function rowActions(row) {
  if (FACTURA_KINDS.includes(row.kind) || (facturas.value && row.next)) {
    const registration = registrationHere(row)?.state
    if (registration === 'queued') return []
    if (registration === 'failed')
      return [
        {
          key: 'resolver',
          label: __('Resolve'),
          icon: 'arrow-right',
          hint: '',
          step: true,
        },
      ]
    const next = row.next
    return next
      ? [
          {
            key: next.verb,
            label: next.label,
            icon: STEP_ICONS[next.verb] || 'arrow-right',
            hint: VERB_KEYS[next.verb] || '',
            step: true,
          },
        ]
      : []
  }
  if (row.kind === 'solicitud') return []
  const docstatus = Number(row.docstatus)
  return [
    docstatus === 0 && {
      key: 'confirm',
      label: __('Review and confirm'),
      icon: 'check',
      hint: 'O',
    },
    docstatus === 1 &&
      Number(row.per_received || 0) < 100 &&
      !['Closed', 'On Hold'].includes(row.status) && {
        key: 'receive',
        label: row.in_receipt ? __('Continue receiving') : __('Receive'),
        icon: 'truck',
        hint: 'R',
      },
    billPending(row) && {
      key: 'bill',
      label: __("Register the supplier's bill"),
      icon: 'file-text',
      hint: 'F',
    },
  ].filter(Boolean)
}

function explain(step, row) {
  const actions = {
    open: { label: __('Open purchase'), onClick: () => list.openRow(row) },
    confirm: {
      label: __('Review and confirm'),
      onClick: () => runVerb('confirm', row),
    },
    receive: {
      label: __('Receive'),
      onClick: () => runVerb('receive', row),
    },
    bills: {
      label: __('See its bills'),
      onClick: () => router.push(orderBillsRoute(row.name)),
    },
  }
  if (step.kind === 'handoff')
    return Object.assign(handoff, {
      open: true,
      name: row.name,
      action: step.action,
      title:
        step.action === 'confirm'
          ? __('Ask for a confirmation')
          : step.action === 'bill'
            ? __('Ask someone to register the bill')
            : __('Ask for access'),
      reason: step.text,
    })
  if (actions[step.kind])
    return toast.error(step.text, { action: actions[step.kind] })
  return toast.success(step.text)
}

async function runVerb(action, row) {
  if (!row) return
  list.focusRow(row)
  const step = rowStep(row, action, {
    caps: caps.value,
    scanner: boot.value?.scanner,
  })
  if (FACTURA_KINDS.includes(row.kind)) {
    if (step.kind === 'go') return runStep(step.step, row)
    if (step.kind === 'next')
      return toast.error(step.text, {
        action: { label: step.label, onClick: () => runStep(step.step, row) },
      })
    return toast.success(step.text)
  }
  if (step.kind !== 'go') return explain(step, row)
  if (action === 'confirm')
    // The order's own review (who, how much, when, where) before confirming.
    return list.openRow(row, { accion: 'confirmar' })
  if (action === 'receive') return receive(row)
  if (action === 'bill') return bill(row)
}

/** «Recibir»: Recepción opens at the tap while start_receipt prepares the draft behind it; a refusal comes back to this row. */
async function receive(row) {
  problem.value = null
  startReceiving(
    row.name,
    { party_label: partyOf(row), currency: row.currency },
    { fresh: true },
  )
  await list.focusRow(row)
  router.push(newReceiptRoute(row.name, listHref(list.returnQuery(row))))
}

/** «Registrar factura»: the bill opens at the tap inside Compras, «Preparando» while start_bill makes the order's draft behind it; a refusal comes back to this row. Back returns here. */
function bill(row) {
  problem.value = null
  billRefused.delete(row.name)
  startBilling(row.name, 'orden', {
    party_label: partyOf(row),
    currency: row.currency,
  })
  list.focusRow(row)
  openBill(NEW_BILL, row, newBillQuery(row.name, 'orden'))
}

function openBill(name, row, extra = {}) {
  router.push({
    name: 'CompraFactura',
    params: { name },
    query: { list: listHref(list.returnQuery(row)), ...extra },
  })
}

const payRow = ref(null)
const payOpen = ref(false)
const bulkPayOpen = ref(false)
const bulkRegisterOpen = ref(false)
const registerRow = ref(null)
const registerOpen = ref(false)
const approval = reactive({
  open: false,
  name: '',
  label: '',
  action: '',
  reason: '',
})

function runPill(row) {
  const pill = pillOf(row)
  if (!pill) return list.openRow(row)
  return runStep(pill.verb, row)
}

/** One step of a row, by its verb: the same doors the bill's page has. */
async function runStep(verb, row) {
  await list.focusRow(row)
  if (verb === 'confirm') return runVerb('confirm', row)
  if (verb === 'receive') return runVerb('receive', row)
  if (verb === 'open') return list.openRow(row)
  if (verb === 'facturar')
    return row.kind === 'recepcion' ? billReceipt(row) : runVerb('bill', row)
  if (verb === 'revisar' || verb === 'resolver') return list.openRow(row)
  if (verb === 'abrir_recepcion') return list.openRow(row)
  if (verb === 'registrar') {
    registerRow.value = row
    registerOpen.value = true
    return
  }
  if (verb === 'pedir_registro')
    return ask(
      row,
      'submit',
      __(
        'Registering bills is for whoever may submit them. Ask for it to be reviewed.',
      ),
    )
  if (verb === 'pagar') {
    payRow.value = row
    payOpen.value = true
    return
  }
  if (verb === 'pedir_pago')
    return ask(
      row,
      'pay',
      __('Payments are made by an accounts manager. Ask one to pay it.'),
    )
  if (verb === 'recibir') return receiveBill(row)
  if (verb === 'fiscal') return openBill(row.name, row, { seccion: 'fiscal' })
  if (verb === 'reparacion')
    return openBill(row.name, row, { seccion: 'reparacion' })
  return list.openRow(row)
}

function ask(row, action, reason) {
  if (!row) return
  Object.assign(approval, {
    open: true,
    name: row.name,
    label: row.party || '',
    action,
    reason: reason || '',
  })
}

/** Goods received without an order: their draft bill opens at the tap inside Compras, «Preparando» while it is made. */
function billReceipt(row) {
  problem.value = null
  billRefused.delete(row.name)
  startBilling(row.name, 'recepcion', {
    party_label: partyOf(row),
    currency: row.currency,
  })
  openBill(NEW_BILL, row, newBillQuery(row.name, 'recepcion'))
}

/** «Verificar y acomodar» in Escáner: the same rows the bill's «En el almacén» shows, its first step or the receiving in progress; else why not. */
async function receiveBill(row) {
  busyRow.value = `recibir:${row.name}`
  try {
    const data = await loadBillWarehouse(row.name)
    const back = {
      to: `/crm${listHref(list.returnQuery(row))}`,
      label: 'Compras',
    }
    const found = warehouseRows(data, { bill: row.name, back })
    const go =
      found.find((entry) => entry.href && entry.key.startsWith('in:')) ||
      found.find((entry) => entry.href && entry.step)
    if (go) return window.location.assign(go.href)
    const why = found.find((entry) => entry.reason)
    if (why?.ask) return ask(row, 'review', why.reason)
    toast.error(why?.reason || __('Open the bill to see its goods.'), {
      action: { label: __('Open bill'), onClick: () => list.openRow(row) },
    })
  } catch (error) {
    problem.value = { ...problemOf(error), row }
  } finally {
    busyRow.value = ''
  }
}

const registerCopy = computed(() => {
  const row = registerRow.value || {}
  return {
    title: __('Register this bill?'),
    message: [
      __(
        '{0} for {1}. Once registered it is owed to the supplier and can be paid; changing it later means cancelling it.',
        [partyOf(row), totalOf(row)],
      ),
      __(
        'It registers in the background: you can keep working and you will be told when it is done.',
      ),
    ].join(' '),
    confirm: __('Register', null, 'Gastos'),
    back: __('Cancel', null, 'Gastos'),
  }
})
/** «Registrar»: the sheet closes at the tap and the row reads «Registrando…» while the bill posts in the background; a refusal comes back on the row with why and «Resolver». */
function register() {
  const row = registerRow.value
  if (!row) return
  registerOpen.value = false
  problem.value = null
  // Its refusal settles on the row and in the tray (atTap).
  registerInBackground(row, { atTap: true }).catch(() => {})
}

/** «Pagado · Deshacer» (the undo cancels the payment; only its author). */
function paid(result) {
  const message =
    Number(result.outstanding_amount) > 0
      ? __('Payment {0} saved. {1} still owed.', [
          result.payment_entry,
          money(result.outstanding_amount, result.currency),
        ])
      : __('Bill {0} paid with {1}', [result.name, result.payment_entry])
  if (result.can_cancel) offerUndo(message, () => undoPayments([result]))
  else toast.success(message)
  list.load({ quiet: true })
}
function bulkPaid(results) {
  const made = results
    .filter((entry) => entry.status === 'done' && entry.result)
    .map((entry) => entry.result)
  list.clearSelection()
  list.load({ quiet: true })
  if (!made.length) return
  const message =
    made.length === 1 ? __('1 bill paid') : __('{0} bills paid', [made.length])
  const undoable = made.filter((r) => r.can_cancel)
  if (undoable.length === made.length)
    offerUndo(message, () => undoPayments(undoable))
  else toast.success(message)
}
async function undoPayments(payments) {
  const { undoPaid, gastosApi } = await import('@/composables/useGastos')
  await runUndo(
    async () => {
      for (const payment of payments) await undoPaid(gastosApi, payment)
    },
    {
      done:
        payments.length === 1
          ? __('Payment {0} cancelled', [payments[0].payment_entry])
          : __('{0} payments cancelled', [payments.length]),
      describe: (error) => problemOf(error).detail,
      reload: () => list.load({ quiet: true }),
    },
  )
}
function bulkRegistered(results) {
  const queued = results.filter((entry) => entry.status === 'queued').length
  list.clearSelection()
  list.load({ quiet: true })
  if (queued)
    toast.success(
      queued === 1
        ? __('1 bill registering')
        : __('{0} bills registering', [queued]),
    )
}
function payFailed(found) {
  // A definite refusal (closed period, over the balance): the reason, and the bill.
  problem.value = { ...found, row: payRow.value }
}
function narrow(group) {
  list.selected.value = new Set(group.map((row) => rowKey(row)))
}

function bulkDone(results) {
  const confirmed = results.filter((entry) => entry.status === 'done').length
  list.clearSelection()
  list.load({ quiet: true })
  if (confirmed)
    toast.success(
      confirmed === 1
        ? __('1 purchase confirmed')
        : __('{0} purchases confirmed', [confirmed]),
    )
}
function openFromResult(row) {
  bulkOpen.value = false
  bulkPayOpen.value = false
  list.openRow(row)
}

function retry() {
  problem.value = null
  list.load({ quiet: true })
}
function selectSegment(value) {
  list.clearSelection()
  list.navigate({ segment: normalizeSegment(value), chip: '' })
}
function newPurchase() {
  router.push({ name: 'CompraNueva', query: { list: route.fullPath } })
}

/** Back from Gastos with `done=Purchase Invoice:<name>`: say it and offer the bill. */
function handleDone() {
  const done = parseDone(route.query.done)
  if (!done) return
  // A bill comes back with `done` only once paid in full (registering goes
  // back without it: it finishes in the background).
  notice.value =
    done.doctype === 'Purchase Invoice'
      ? {
          text: __('Bill {0} paid.', [done.name]),
          to: {
            name: 'GastoFactura',
            params: { name: done.name },
          },
          label: __('Open bill'),
        }
      : { text: __('{0} saved.', [done.name]) }
  const query = { ...route.query }
  delete query.done
  router.replace({ query })
}

async function retryBoot() {
  await loadComprasBoot({ refresh: true })
  if (boot.value?.enabled) list.load({ restore: true })
}
async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text)
    done(__('Request copied. Share it with your manager.'))
  } catch {
    done(text)
  }
}
function copyRequest() {
  return copyText(
    __(
      'I need access to Compras: read permission for Purchase Order or Material Request so I can follow purchases.',
    ),
    (text) => (copied.value = text),
  )
}
function copyConfirmRequest() {
  return copyText(
    __('Please review and confirm these purchases: {0}.', [
      list.selectedRows.value.map((row) => row.name).join(', '),
    ]),
    (text) => toast.success(text),
  )
}

// «Recibir» or «Facturar» was refused after its page opened: the row says
// why. A refusal for an order not in this list waits for its order page.
const listed = ref(false)
watch(
  () => [listed.value, refusals.size + billRefusals.size, list.rows.value],
  ([on, waiting]) => {
    if (!on || !waiting) return
    for (const row of list.rows.value) {
      const found = takeRefusal(row.name)
      if (found) problem.value = { ...found.problem, row }
      const billed = takeBillRefusal(row.name)
      // Not this worker's to register: who can, and «Pedir que la registren».
      if (billed?.problem.kind === 'permission')
        explain(
          { kind: 'handoff', action: 'bill', text: billed.problem.detail },
          row,
        )
      // Said on its row, which the list brings back into view; the banner
      // above the rows sits under the header once the list is scrolled.
      else if (billed)
        billRefused.set(
          row.name,
          billed.problem.detail || billed.problem.title || '',
        )
    }
  },
)
watch(list.rows, (listedRows) => {
  if (!billRefused.size) return
  const names = new Set(listedRows.map((row) => row.name))
  for (const name of [...billRefused.keys()])
    if (!names.has(name)) billRefused.delete(name)
})

// «Recibir» opens Recepción and «Facturar» the bill at the tap: their page is
// loaded while the queue waits.
watch(
  () => state.value.segment === 'por-recibir' && caps.value.receive,
  (receiving) => {
    if (receiving) whenIdle(() => import('@/pages/CompraRecepcion.vue'))
  },
  { immediate: true },
)
watch(
  () => facturas.value,
  (billing) => {
    if (billing) whenIdle(() => import('@/pages/GastoFactura.vue'))
  },
  { immediate: true },
)

onMounted(async () => {
  await loadComprasBoot()
  if (!boot.value?.enabled) return
  handleDone()
  await list.load({ restore: true })
  listed.value = true
})
</script>
<style scoped>
/* The desktop queue's grid tracks come from fitColumns on the scroller's width. */
.compras-fila {
  display: grid;
  column-gap: 1rem;
  align-items: center;
}
</style>
