<template>
  <!-- `?revisar=<job>`: the deck of the changes «Enriquecer» proposed
       (RevisarDeck), in place of the lists until it closes. -->
  <RevisarDeck
    v-if="revisar !== null"
    :lote="revisar"
    @close="closeRevisar"
    @lote="(lote) => router.replace({ query: { revisar: lote } })"
  />
  <ModuleLayout
    v-else
    title="Productos"
    :entries="entries"
    :saved-entries="inventoryEntries"
    :saved-label="__('Inventory', null, 'Productos')"
    :active-key="view"
    @select="selectView"
  >
    <template v-if="catalog && !guard" #sidebar>
      <div class="mt-6 border-t border-outline-gray-2 px-3 pt-5">
        <CatalogFilters
          :facets="facets"
          :state="state"
          :loading="facetsLoading"
          :sections="['group']"
          @update="filterBy"
        />
        <PriceListsToggle
          v-model="shownLists"
          :lists="boot?.price_lists || []"
          :main="boot?.default_price_list || ''"
        />
      </div>
    </template>
    <section
      v-if="guard"
      role="alert"
      class="mx-auto w-full max-w-xl space-y-4 p-6"
    >
      <h1 class="text-xl font-semibold">
        {{ __('Productos is not available') }}
      </h1>
      <p class="text-base text-ink-gray-7">{{ guard }}</p>
      <div class="flex flex-wrap gap-2">
        <Button :label="__('Retry permissions')" @click="retryBoot" />
        <Button :label="__('Copy access request')" @click="copyRequest()" />
        <Button :label="__('Back', null, 'Productos')" @click="router.back()" />
      </div>
      <p v-if="copied" role="status" class="text-sm text-ink-gray-6">
        {{ copied }}
      </p>
    </section>
    <!-- One scroller for the whole page (Shell C5): the header and the
         controls scroll away with the list instead of staying pinned. -->
    <!-- The Fab sits in this wrapper, not in the scroller, so it stays put
         while the list scrolls. -->
    <div v-else class="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <!-- Phone: the search pill opens the lists, the store, the view and the
           catálogo filters, and the products opened lately (ui/SearchPanel,
           as in Tratos); closed, what narrows the list shows as chips. -->
      <SearchPanel
        v-if="isPhone"
        ref="phoneSearch"
        v-model:open="searchOpen"
        class="flex-none"
        :query="search"
        :placeholder="__('Search name, code or barcode')"
        @update:query="(value) => (search = value)"
      >
        <template #trailing>
          <Dropdown :options="listToHoja.dropdownItems.value" align="end">
            <button
              type="button"
              class="press flex size-12 items-center justify-center rounded-full text-ink-gray-7"
              :aria-label="__('More actions', null, 'ListasAHojas')"
              data-testid="productos-list-actions"
              @pointerdown="listToHoja.prefetchPin()"
              @focus="listToHoja.prefetchPin()"
            >
              <span
                class="lucide-ellipsis-vertical size-5"
                aria-hidden="true"
              />
            </button>
          </Dropdown>
        </template>
        <template v-if="phoneChips.length" #active>
          <div class="flex flex-wrap gap-1.5" data-productos-active>
            <button
              v-for="chip in phoneChips"
              :key="chip.key"
              type="button"
              :class="chipClass(true)"
              :aria-label="__('Remove filter {0}', [chip.label])"
              @click="chip.remove()"
            >
              {{ chip.label }}
              <span class="lucide-x size-3 flex-none" aria-hidden="true" />
            </button>
          </div>
        </template>
        <RecentPicks
          v-if="!search"
          :picks="recentProducts.picks.value"
          @pick="openRecent"
          @clear="recentProducts.clear()"
        />
        <FilterChips
          inline
          :model-value="view"
          :chips="viewChips"
          :deselectable="false"
          :label="__('List', null, 'Productos')"
          :filters-label="__('Filters', null, 'Productos')"
          :filters-count="sheetCount"
          @update:model-value="selectView"
          @clear-filters="clearSheet"
        >
          <template #filters>
            <div class="space-y-3" data-productos-filters>
              <template v-if="catalog">
                <CatalogFilters
                  touch
                  :facets="facets"
                  :state="state"
                  :loading="facetsLoading"
                  @update="filterBy"
                />
                <PriceListsToggle
                  v-model="shownLists"
                  :lists="boot?.price_lists || []"
                  :main="boot?.default_price_list || ''"
                />
              </template>
              <ChipGroup
                v-if="storeOptions.length > 2"
                :label="__('Store', null, 'Productos')"
                :options="storeOptions"
                :model-value="store"
                testid="productos-store"
                data-productos-store
                @update:model-value="selectStore"
              />
              <ChipGroup
                v-if="!inventory"
                :label="__('View', null, 'Productos')"
                :options="layoutOptions"
                :model-value="layout"
                :clear-value="layout"
                testid="productos-layout"
                @update:model-value="setLayout"
              />

              <div v-if="inventory" class="flex flex-col gap-3">
                <FormControl
                  v-if="view === 'sin-contar'"
                  class="h-11 w-full"
                  type="select"
                  :aria-label="__('Not counted in')"
                  :model-value="String(state.days)"
                  :options="dayOptions"
                  @update:model-value="
                    (value) => update({ dias: value, sel: '' })
                  "
                />
                <FormControl
                  v-if="
                    view !== 'conteos-abiertos' && filterOptions.groups.length
                  "
                  class="h-11 w-full"
                  type="select"
                  :aria-label="__('Group', null, 'Productos')"
                  :model-value="state.group"
                  :options="groupOptions"
                  @update:model-value="
                    (value) => update({ grupo: value, sel: '' })
                  "
                />
                <FormControl
                  v-if="
                    view !== 'conteos-abiertos' && filterOptions.brands.length
                  "
                  class="h-11 w-full"
                  type="select"
                  :aria-label="__('Brand', null, 'Productos')"
                  :model-value="state.brand"
                  :options="brandOptions"
                  @update:model-value="
                    (value) => update({ marca: value, sel: '' })
                  "
                />
              </div>
            </div>
          </template>
        </FilterChips>
      </SearchPanel>
      <div
        ref="scroller"
        class="min-h-0 flex-1 overflow-y-auto"
        :class="isPhone && (canCreate || altas?.propose) ? 'pb-24' : 'pb-6'"
        data-productos-scroller
        @scroll.passive="rememberScroll"
      >
        <!-- A phone names the place in the app bar and the view in the chips;
             «Build a pack» moves to the count line -->
        <h1 v-if="isPhone" class="sr-only">{{ heading }}</h1>
        <PageHeader
          v-if="!isPhone || returnTo"
          class="yields"
          :title="isPhone ? '' : heading"
          :level="1"
        >
          <template #actions>
            <!-- On a phone the app bar already carries the scan icon. -->
            <button
              type="button"
              class="press hidden min-h-11 items-center gap-1.5 rounded-5 sm:inline-flex bg-surface-gray-2 px-3 text-base text-ink-gray-8 hover:bg-surface-gray-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-8"
              :title="__('Scan (S)', null, 'Productos')"
              aria-keyshortcuts="S"
              data-productos-scan
              @pointerenter="loadScanSheet"
              @focus="loadScanSheet"
              @click="openScan()"
            >
              <span class="lucide-scan-barcode h-4 w-4" aria-hidden="true" />
              {{ __('Scan', null, 'Productos') }}
            </button>
            <!-- Creating is the list's one primary action (the Fab, or this on
               wide screens) unless the photo run is on screen; the pack stays
               a quiet text button. -->
            <Button
              v-if="canCreate && !isPhone"
              class="min-h-11 sm:min-h-8"
              :variant="runShown ? 'subtle' : 'solid'"
              :label="__('New product', null, 'Productos')"
              @click="newProduct()"
            />
            <RouterLink
              to="/productos/precios"
              class="inline-flex min-h-11 items-center gap-1.5 rounded-5 px-3 text-base text-ink-gray-8 hover:bg-surface-gray-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-8"
              data-productos-precios
            >
              <span class="lucide-percent h-4 w-4" aria-hidden="true" />
              Precios
            </RouterLink>
            <!-- «Altas»: what the team found that is not in the system; who
                 may not create products registers it there. -->
            <RouterLink
              v-if="altas"
              to="/productos/altas"
              class="inline-flex min-h-11 items-center gap-1.5 rounded-5 px-3 text-base text-ink-gray-8 hover:bg-surface-gray-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-8"
              data-productos-altas
            >
              <span class="lucide-package-plus h-4 w-4" aria-hidden="true" />
              {{ __('New products', null, 'Altas') }}
              <span
                v-if="altas.por_revisar"
                class="num rounded-full bg-[var(--muelle-accent)] px-1.5 text-xs text-[var(--muelle-accent-ink)]"
                >{{ altas.por_revisar }}</span
              >
            </RouterLink>
            <RouterLink
              to="/productos/etiquetas"
              class="inline-flex min-h-11 items-center gap-1.5 rounded-5 px-3 text-base text-ink-gray-8 hover:bg-surface-gray-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-8"
              data-productos-etiquetas
            >
              <span class="lucide-tag h-4 w-4" aria-hidden="true" />
              Etiquetas
            </RouterLink>
            <!-- «Mover lo parado»: what stopped selling and how to get its money back. -->
            <RouterLink
              to="/productos/parado"
              class="inline-flex min-h-11 items-center gap-1.5 rounded-5 px-3 text-base text-ink-gray-8 hover:bg-surface-gray-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-8"
              data-productos-parado
            >
              <span class="lucide-package-open h-4 w-4" aria-hidden="true" />
              Lo parado
            </RouterLink>
            <!-- «Claves SAT»: where the fiscal app is installed. -->
            <RouterLink
              v-if="clavesSat"
              to="/productos/claves-sat"
              class="inline-flex min-h-11 items-center gap-1.5 rounded-5 px-3 text-base text-ink-gray-8 hover:bg-surface-gray-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-8"
              data-productos-claves-sat
            >
              <span class="lucide-receipt h-4 w-4" aria-hidden="true" />
              {{ __('SAT keys', null, 'Claves SAT') }}
            </RouterLink>
            <Button
              v-if="catalog && boot?.capabilities?.packs && rows.length"
              class="min-h-11 sm:min-h-8"
              variant="ghost"
              :label="__('Build a pack', null, 'Productos')"
              @click="packOpen = true"
            >
              <template #prefix>
                <LucideLayers class="h-4 w-4" aria-hidden="true" />
              </template>
            </Button>
            <Button
              v-if="returnTo"
              :label="__('Back to {0}', [returnLabel])"
              class="min-h-11 sm:min-h-8"
              @click="goReturn"
            />
            <Dropdown :options="listToHoja.dropdownItems.value" align="end">
              <Button
                variant="ghost"
                class="min-h-11 sm:min-h-8"
                :aria-label="__('More actions', null, 'ListasAHojas')"
                data-testid="productos-list-actions"
                @pointerdown="listToHoja.prefetchPin()"
                @focus="listToHoja.prefetchPin()"
              >
                <span
                  class="lucide-ellipsis-vertical size-4"
                  aria-hidden="true"
                />
              </Button>
            </Dropdown>
          </template>
        </PageHeader>
        <PackDialog
          v-model="packOpen"
          :filters="packFilters"
          :label="packLabel"
        />
        <section
          v-if="inventory && summary?.readable"
          :aria-label="__('Inventory health')"
          class="px-4 pb-3 sm:px-6"
        >
          <!-- On a phone the list chips below already switch to these queues. -->
          <div
            v-if="!isPhone"
            class="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
          >
            <button
              v-for="chip in chips"
              :key="chip.view"
              class="min-h-11 shrink-0 rounded-full border px-3 text-sm sm:min-h-8"
              :class="
                chip.view === view
                  ? 'border-outline-gray-4 bg-surface-gray-3 font-semibold text-ink-gray-9'
                  : 'border-outline-gray-2 text-ink-gray-7 hover:bg-surface-gray-1'
              "
              :aria-current="chip.view === view ? 'page' : undefined"
              @click="selectView(chip.view)"
            >
              {{ chip.text }}
            </button>
          </div>
          <div class="mt-1 flex flex-wrap items-end gap-x-4 gap-y-1">
            <p class="text-xs text-ink-gray-6">
              {{
                __(
                  '{0} products with stock · this week {1} counted, {2} filed',
                  [
                    formatNumber(summary.stocked),
                    formatNumber(summary.week.counted),
                    formatNumber(summary.week.cajones),
                  ],
                )
              }}
            </p>
            <div
              class="flex h-6 items-end gap-0.5"
              role="img"
              :aria-label="trendLabel"
              :title="trendLabel"
            >
              <span
                v-for="week in summary.trend"
                :key="week.week"
                class="w-2 rounded-1 bg-surface-gray-5"
                :class="week.week === 0 ? 'bg-surface-gray-7' : ''"
                :style="{ height: `${trendHeight(week.counted)}px` }"
              />
            </div>
          </div>
        </section>
        <!-- No Mercado shop (Shell D4e): the shop's stock and prices read empty;
           say so once instead of «Agotado» and «Sin precio» on every row. -->
        <div
          v-if="boot?.unassigned"
          role="status"
          class="mx-4 mb-3 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-7 sm:mx-6"
          data-productos-sin-tienda
        >
          No tienes una tienda asignada: no ves sus existencias ni sus precios.
          Pide al encargado que te asigne una.
        </div>
        <div
          v-else-if="
            boot?.price_setup && ['sin-precio', 'precio-revisar'].includes(view)
          "
          role="status"
          class="mx-4 mb-3 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-7 sm:mx-6"
        >
          {{ boot.price_setup.reason }}
        </div>
        <div
          v-if="!isPhone"
          class="flex flex-wrap items-center gap-2 px-4 pb-3 sm:px-6"
        >
          <label
            class="relative flex min-w-[12rem] flex-1 items-center"
            :class="inventory ? 'sm:max-w-xs' : ''"
          >
            <span
              class="lucide-search pointer-events-none absolute left-3 h-4 w-4 text-ink-gray-5"
              aria-hidden="true"
            />
            <input
              ref="searchBox"
              v-model="search"
              type="search"
              class="h-11 w-full rounded-6 border border-outline-gray-2 bg-surface-base pl-9 pr-3 text-base text-ink-gray-9 placeholder:text-ink-gray-4 focus:border-outline-gray-4 focus:ring-0 sm:h-10 sm:text-sm"
              :placeholder="__('Search name, code or barcode')"
              :aria-label="__('Search name, code or barcode')"
            />
          </label>
          <FormControl
            v-if="storeOptions.length > 2"
            class="h-11 w-full sm:h-auto sm:w-56"
            type="select"
            :aria-label="__('Store', null, 'Productos')"
            :model-value="store"
            :options="storeOptions"
            @update:model-value="selectStore"
          />
          <div
            v-if="!inventory"
            class="flex h-11 shrink-0 items-center rounded-6 bg-surface-gray-2 p-0.5 sm:h-10"
            role="group"
            :aria-label="__('View', null, 'Productos')"
          >
            <button
              v-for="option in layoutOptions"
              :key="option.value"
              type="button"
              class="flex h-full items-center gap-1.5 rounded-5 px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link"
              :class="
                layout === option.value
                  ? 'bg-surface-base font-medium text-ink-gray-9 shadow-sm'
                  : 'text-ink-gray-6 hover:text-ink-gray-8'
              "
              :aria-pressed="layout === option.value"
              :title="option.label"
              @click="setLayout(option.value)"
            >
              <Icon :icon="option.icon" class="h-4 w-4" aria-hidden="true" />
              <span class="hidden md:inline">{{ option.label }}</span>
            </button>
          </div>
          <div
            v-if="inventory"
            class="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto"
          >
            <FormControl
              v-if="view === 'sin-contar'"
              class="h-11 sm:h-auto sm:w-44"
              type="select"
              :aria-label="__('Not counted in')"
              :model-value="String(state.days)"
              :options="dayOptions"
              @update:model-value="(value) => update({ dias: value, sel: '' })"
            />
            <FormControl
              v-if="view !== 'conteos-abiertos' && filterOptions.groups.length"
              class="h-11 sm:h-auto sm:w-48"
              type="select"
              :aria-label="__('Group', null, 'Productos')"
              :model-value="state.group"
              :options="groupOptions"
              @update:model-value="(value) => update({ grupo: value, sel: '' })"
            />
            <FormControl
              v-if="view !== 'conteos-abiertos' && filterOptions.brands.length"
              class="h-11 sm:h-auto sm:w-44"
              type="select"
              :aria-label="__('Brand', null, 'Productos')"
              :model-value="state.brand"
              :options="brandOptions"
              @update:model-value="(value) => update({ marca: value, sel: '' })"
            />
          </div>
        </div>
        <div
          v-if="!inventory && !reason"
          class="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-3 text-sm sm:px-6"
        >
          <!-- min-h-11: the line keeps its height when the doors beside it leave. -->
          <p
            class="flex items-center gap-1.5 text-ink-gray-7 max-sm:min-h-11"
            role="status"
          >
            <template v-if="total !== null">
              <strong class="font-semibold tabular-nums text-ink-gray-9">{{
                formatNumber(rows.length)
              }}</strong>
              {{ __('of {0} products', [formatNumber(total)]) }}
            </template>
            <template v-else-if="rows.length">
              <strong class="font-semibold tabular-nums text-ink-gray-9">{{
                formatNumber(rows.length)
              }}</strong>
              {{
                hasMore
                  ? __('products shown, more below')
                  : __('products', null, 'Productos')
              }}
            </template>
            <!-- Beside the count, never a line of its own: a line that comes and
                 goes moves the list under the finger. -->
            <span
              v-if="loading && rows.length"
              class="lucide-loader-circle size-3.5 flex-none animate-spin text-ink-gray-5 motion-reduce:animate-none"
              role="img"
              :aria-label="__('Updating…')"
              data-productos-actualizando
            />
          </p>
          <RouterLink
            v-if="isPhone && !returnTo && !searching"
            to="/productos/precios"
            class="ml-auto inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-gray-8"
            data-productos-precios
          >
            <span class="lucide-percent h-4 w-4" aria-hidden="true" />
            Precios
          </RouterLink>
          <RouterLink
            v-if="isPhone && !returnTo && !searching"
            to="/productos/etiquetas"
            class="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-gray-8"
            data-productos-etiquetas
          >
            <span class="lucide-tag h-4 w-4" aria-hidden="true" />
            Etiquetas
          </RouterLink>
          <RouterLink
            v-if="isPhone && !returnTo && !searching"
            to="/productos/parado"
            class="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-gray-8"
            data-productos-parado
          >
            <span class="lucide-package-open h-4 w-4" aria-hidden="true" />
            Lo parado
          </RouterLink>
          <RouterLink
            v-if="isPhone && !returnTo && clavesSat && !searching"
            to="/productos/claves-sat"
            class="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-gray-8"
            data-productos-claves-sat
          >
            <span class="lucide-receipt h-4 w-4" aria-hidden="true" />
            {{ __('SAT keys', null, 'Claves SAT') }}
          </RouterLink>
          <!-- «Importar» sits by the count, phone and desktop alike: the
               desktop header already holds the page's create and its tools. -->
          <RouterLink
            v-if="!returnTo && canImport && !(isPhone && searching)"
            to="/productos/importar"
            class="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-gray-8 sm:order-last sm:ml-auto sm:min-h-8"
            data-productos-importar
          >
            <span class="lucide-upload h-4 w-4" aria-hidden="true" />
            {{ __('Import', null, 'Productos') }}
          </RouterLink>
          <button
            v-if="
              isPhone &&
              !returnTo &&
              !searching &&
              catalog &&
              boot?.capabilities?.packs &&
              rows.length
            "
            type="button"
            class="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-gray-8"
            :class="isPhone && !returnTo ? '' : 'ml-auto'"
            @click="packOpen = true"
          >
            <LucideLayers class="h-4 w-4" aria-hidden="true" />
            {{ __('Build a pack', null, 'Productos') }}
          </button>
          <span v-if="catalog" class="hidden items-center gap-2 sm:flex">
            <FormControl
              class="w-48"
              type="select"
              size="sm"
              :aria-label="__('Stock', null, 'Productos')"
              :model-value="state.stock"
              :options="stockChoices"
              @update:model-value="(value) => filterBy({ existencias: value })"
            />
            <FormControl
              class="w-44"
              type="select"
              size="sm"
              :aria-label="__('Photo', null, 'Productos')"
              :model-value="state.photo"
              :options="photoChoices"
              @update:model-value="(value) => filterBy({ foto: value })"
            />
          </span>
          <button
            v-for="chip in isPhone ? [] : filterChips"
            :key="chip.key"
            type="button"
            class="inline-flex min-h-8 items-center gap-1 rounded-full border border-outline-gray-2 bg-surface-gray-1 py-0.5 pl-3 pr-2 text-xs text-ink-gray-8 hover:bg-surface-gray-2"
            :aria-label="__('Remove filter {0}', [chip.label])"
            @click="filterBy(chip.query)"
          >
            {{ chip.label }}
            <span class="lucide-x h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            v-if="filterChips.length > 1 && !isPhone"
            type="button"
            class="text-xs text-ink-gray-6 underline-offset-2 hover:underline"
            @click="filterBy({ grupo: '', existencias: '', foto: '' })"
          >
            {{ __('Clear filters') }}
          </button>
        </div>
        <div
          v-if="notice"
          role="status"
          class="mx-4 mb-3 flex flex-wrap items-center gap-2 rounded-6 bg-surface-green-1 p-3 text-sm text-ink-green-8 sm:mx-6"
        >
          <span class="min-w-0 flex-1">{{ notice.text }}</span>
          <Button
            :label="__('Close', null, 'Productos')"
            @click="notice = null"
          />
        </div>
        <!-- «Llegaron sin foto»: the walk over the list, and the owner's switch
             for asking after every receipt (Fotos de lo que llega). -->
        <section
          v-if="arrivalView && !reason && (arrival?.can_configure || runShown)"
          class="mx-4 mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-7 bg-surface-gray-1 p-3 sm:mx-6"
          data-productos-llegada
        >
          <template v-if="arrival?.can_configure">
            <label
              class="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-base text-ink-gray-9"
            >
              <input
                type="checkbox"
                class="size-5 flex-none accent-[var(--muelle-accent)]"
                :checked="arrival.enabled"
                :disabled="arrivalBusy"
                data-productos-llegada-switch
                @change="saveArrival({ enabled: $event.target.checked })"
              />
              <span class="min-w-0">{{
                __('Ask for the photos of what arrives', null, 'Fotos')
              }}</span>
            </label>
            <FormControl
              v-if="arrival.enabled"
              class="w-full sm:w-64"
              type="select"
              :label="__('Who is asked', null, 'Fotos')"
              :model-value="arrival.notify_user || ''"
              :options="arrivalPeople"
              :disabled="arrivalBusy"
              data-productos-llegada-persona
              @update:model-value="(value) => saveArrival({ user: value })"
            />
          </template>
          <Button
            v-if="runShown"
            variant="solid"
            class="ml-auto min-h-11 sm:min-h-8"
            :label="__('Take photos ({0})', [walk.length], 'Fotos')"
            data-productos-tomar-fotos
            @pointerenter="loadCameraSheet"
            @click="shootAll"
          />
        </section>
        <div
          v-if="problem"
          role="alert"
          class="mx-4 mb-3 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7 sm:mx-6"
        >
          <strong>{{ problem.title }}.</strong> {{ problem.detail }}
          <Button
            v-if="problem.retry !== false"
            class="ml-2"
            :label="__('Retry', null, 'Productos')"
            @click="load()"
          />
        </div>
        <div>
          <div
            v-if="selected.size"
            class="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-outline-gray-2 bg-surface-base px-4 py-2 sm:px-6"
          >
            <span class="text-sm font-medium" role="status">{{
              selected.size === 1
                ? __('1 selected')
                : __('{0} selected', [selected.size])
            }}</span>
            <Button
              variant="solid"
              class="min-h-11 sm:min-h-8"
              :label="
                countCaps
                  ? __('Ask for a count of…')
                  : __('Ask the manager for a count')
              "
              @click="openCount(selectedRows)"
            />
            <Button
              class="min-h-11 sm:min-h-8"
              label="Revisar precios"
              data-productos-revisar-precios
              @click="
                router.push(
                  preciosHref({ codigos: selectedRows.map((r) => r.name) }),
                )
              "
            />
            <Button
              class="min-h-11 sm:min-h-8"
              label="Imprimir etiquetas"
              data-productos-imprimir-etiquetas
              @click="
                router.push(etiquetasHref(selectedRows.map((r) => r.name)))
              "
            />
            <Button
              class="min-h-11 sm:min-h-8"
              :label="__('Clear selection')"
              @click="clearSelection"
            />
          </div>
          <div
            v-if="reason"
            role="status"
            class="mx-auto max-w-md space-y-3 px-6 py-10 text-center text-ink-gray-7"
          >
            <p class="text-lg font-semibold">
              {{ __('Not allowed', null, 'Productos') }}
            </p>
            <p class="text-sm">{{ reason }}</p>
            <Button
              :label="__('Copy access request')"
              @click="copyRequest(reason)"
            />
            <p v-if="copied" class="text-sm text-ink-gray-6">{{ copied }}</p>
          </div>
          <div
            v-else-if="loading && !rows.length"
            role="status"
            class="px-6 py-8 text-sm text-ink-gray-6"
          >
            {{ __('Loading products…') }}
          </div>
          <div
            v-else-if="!rows.length"
            class="mx-auto max-w-md px-6 py-12 text-center text-ink-gray-7"
          >
            <span
              class="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-surface-gray-2"
              aria-hidden="true"
              ><span class="lucide-package-search h-6 w-6 text-ink-gray-6"
            /></span>
            <p class="text-lg font-semibold">{{ emptyTitle }}</p>
            <p class="mt-1 text-sm">{{ emptyBody }}</p>
            <div class="mt-4 flex flex-wrap justify-center gap-2">
              <Button
                v-if="search"
                class="min-h-11 sm:min-h-8"
                :label="__('Clear search')"
                @click="search = ''"
              />
              <Button
                v-if="filterChips.length"
                class="min-h-11 sm:min-h-8"
                :label="__('Clear filters')"
                @click="filterBy({ grupo: '', existencias: '', foto: '' })"
              />
              <Button
                v-if="view !== 'todos' && !inventory"
                class="min-h-11 sm:min-h-8"
                :label="__('See all products')"
                @click="selectView('todos')"
              />
              <Button
                v-if="canImport && !search && view === 'todos'"
                class="min-h-11 sm:min-h-8"
                :label="__('Import from Excel', null, 'Productos')"
                @click="router.push('/productos/importar')"
              />
              <Button
                v-if="canCreate"
                class="min-h-11 sm:min-h-8"
                variant="solid"
                :label="__('New product', null, 'Productos')"
                @click="newProduct(true)"
              />
            </div>
          </div>
          <ul
            v-else-if="inventory"
            class="divide-y divide-outline-gray-1"
            :aria-label="viewLabel(view)"
          >
            <li
              v-for="row in rows"
              :key="row.key"
              :data-key="row.key"
              :aria-current="focusKey === row.key ? 'true' : undefined"
              :class="
                focusKey === row.key
                  ? 'bg-surface-gray-2 ring-1 ring-inset ring-outline-gray-4'
                  : ''
              "
            >
              <div class="flex items-start gap-2 px-4 py-3 sm:gap-3 sm:px-6">
                <label
                  v-if="selectable(row)"
                  class="-my-2 -ml-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center"
                >
                  <input
                    type="checkbox"
                    class="h-4 w-4 rounded-4"
                    :checked="selected.has(row.key)"
                    :aria-label="__('Select {0}', [row.title])"
                    @change="toggle(row)"
                  />
                </label>
                <div class="min-w-0 flex-1">
                  <RouterLink
                    v-if="['stock', 'conteo'].includes(row.kind)"
                    :to="productRoute(row, rowListPath(row))"
                    class="block rounded-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link"
                    @click="leaveFor(row)"
                  >
                    <span
                      class="line-clamp-2 break-words font-medium leading-snug text-ink-gray-9"
                      >{{ row.title }}</span
                    >
                    <span class="block truncate text-sm text-ink-gray-6">{{
                      [row.name, groupOf(row), row.warehouse_label]
                        .filter(Boolean)
                        .join(' · ')
                    }}</span>
                  </RouterLink>
                  <div v-else>
                    <span class="block truncate font-medium text-ink-gray-9">{{
                      row.kind === 'task'
                        ? row.assigned_to_name
                        : __('Stock reconciliation {0}', [row.name])
                    }}</span>
                    <span class="block truncate text-sm text-ink-gray-6">{{
                      [row.warehouse_label, row.task]
                        .filter(Boolean)
                        .join(' · ')
                    }}</span>
                  </div>
                  <p
                    v-for="(line, index) in rowLines(row)"
                    :key="index"
                    class="mt-0.5 text-sm"
                    :class="line.tone || 'text-ink-gray-7'"
                  >
                    {{ line.text }}
                  </p>
                </div>
                <span
                  class="shrink-0 text-right text-sm font-medium tabular-nums"
                  :class="
                    row.actual_qty < 0 ? 'text-ink-red-7' : 'text-ink-gray-9'
                  "
                >
                  {{ rowFigure(row) }}
                </span>
              </div>
              <div
                v-if="actionsOf(row).length"
                class="flex flex-wrap gap-2 px-4 pb-3 sm:px-6"
              >
                <div
                  class="flex flex-wrap gap-2"
                  :class="selectable(row) ? 'ml-12' : ''"
                >
                  <template v-for="action in actionsOf(row)" :key="action.key">
                    <a
                      v-if="action.href && !action.disabled"
                      :href="action.href"
                      :target="action.external ? '_blank' : undefined"
                      :rel="action.external ? 'noopener' : undefined"
                      class="inline-flex min-h-11 items-center rounded-5 bg-surface-gray-2 px-3 text-sm text-ink-gray-8 hover:bg-surface-gray-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-7"
                      @click="leaveFor(row)"
                      >{{ action.label }}</a
                    >
                    <Button
                      v-else
                      class="min-h-11 sm:min-h-7"
                      :label="action.label"
                      :title="action.reason || undefined"
                      @click="runAction(row, action)"
                    />
                  </template>
                </div>
              </div>
            </li>
          </ul>
          <ul
            v-else-if="layout === 'tarjetas'"
            class="grid grid-cols-1 gap-3 px-4 pt-1 sm:grid-cols-2 sm:px-6 xl:grid-cols-3 2xl:grid-cols-4"
            :aria-label="viewLabel(view)"
          >
            <li
              v-for="(row, index) in rows"
              :key="`${row.name}:${row.warehouse || ''}`"
              :data-key="legacyKey(row)"
              class="relative min-w-0"
            >
              <!-- «Sin foto»: the empty photo is the camera's button; the row
                 gets its picture without leaving the list. -->
              <button
                v-if="photoRun && (!row.image || shots[row.name])"
                type="button"
                class="press absolute z-[1] left-[13px] top-[13px] size-14 flex items-center justify-center overflow-hidden rounded-6 bg-surface-gray-2 text-ink-gray-8 ring-1 ring-outline-gray-3"
                :aria-label="__('Take the photo of {0}', [row.title])"
                :title="__('Take the photo of {0}', [row.title])"
                :disabled="Boolean(shots[row.name])"
                data-testid="fila-tomar-foto"
                @pointerenter="loadCameraSheet"
                @click="shootRow(row)"
              >
                <template v-if="shots[row.name]">
                  <img
                    :src="shots[row.name]"
                    alt=""
                    class="size-full object-cover opacity-60"
                  />
                  <span
                    class="lucide-loader-circle absolute size-5 animate-spin"
                    aria-hidden="true"
                  />
                </template>
                <span v-else class="lucide-camera size-5" aria-hidden="true" />
              </button>
              <CatalogItem
                :row="row"
                layout="tarjetas"
                :to="productRoute(row, listPath, searching)"
                :tiers="catalog ? tierLines(row, shownLists) : []"
                :no-store="Boolean(boot?.unassigned)"
                :focused="focusKey === legacyKey(row)"
                :eager="index < 12"
                :detail="rowDetail(row)"
                @click="leaveFor(row)"
              />
            </li>
          </ul>
          <div v-else>
            <div
              class="sticky top-0 z-[1] hidden grid-cols-[2.5rem_minmax(0,1fr)_12rem_9rem_8rem] gap-x-3 border-b border-outline-gray-2 bg-surface-base px-6 py-2 text-xs font-medium uppercase tracking-wide text-ink-gray-5 lg:grid"
              aria-hidden="true"
            >
              <span />
              <span>{{ __('Product', null, 'Productos') }}</span>
              <span>{{ __('Group', null, 'Productos') }}</span>
              <span>{{ __('Stock', null, 'Productos') }}</span>
              <span class="text-right">{{
                __('Price', null, 'Productos')
              }}</span>
            </div>
            <ul
              class="divide-y divide-outline-gray-1"
              :aria-label="viewLabel(view)"
            >
              <li
                v-for="(row, index) in rows"
                :key="`${row.name}:${row.warehouse || ''}`"
                :data-key="legacyKey(row)"
                :class="focusKey === legacyKey(row) ? 'bg-surface-gray-2' : ''"
              >
                <div class="relative">
                  <!-- «Sin foto»: the empty photo is the camera's button; the row
                   gets its picture without leaving the list. -->
                  <button
                    v-if="photoRun && (!row.image || shots[row.name])"
                    type="button"
                    class="press absolute z-[1] left-3.5 top-1/2 size-11 -translate-y-1/2 sm:left-[22px] flex items-center justify-center overflow-hidden rounded-6 bg-surface-gray-2 text-ink-gray-8 ring-1 ring-outline-gray-3"
                    :aria-label="__('Take the photo of {0}', [row.title])"
                    :title="__('Take the photo of {0}', [row.title])"
                    :disabled="Boolean(shots[row.name])"
                    data-testid="fila-tomar-foto"
                    @pointerenter="loadCameraSheet"
                    @click="shootRow(row)"
                  >
                    <template v-if="shots[row.name]">
                      <img
                        :src="shots[row.name]"
                        alt=""
                        class="size-full object-cover opacity-60"
                      />
                      <span
                        class="lucide-loader-circle absolute size-5 animate-spin"
                        aria-hidden="true"
                      />
                    </template>
                    <span
                      v-else
                      class="lucide-camera size-5"
                      aria-hidden="true"
                    />
                  </button>
                  <CatalogItem
                    :row="row"
                    :to="productRoute(row, listPath, searching)"
                    :tiers="catalog ? tierLines(row, shownLists) : []"
                    :no-store="Boolean(boot?.unassigned)"
                    :eager="index < 12"
                    :detail="rowDetail(row)"
                    :variants-below="Boolean(row.variants?.hits?.length)"
                    @click="leaveFor(row)"
                  />
                </div>
                <VariantHits
                  v-if="row.variants?.hits?.length"
                  :row="row"
                  :search="state.search"
                  :list="listPath"
                  :no-store="Boolean(boot?.unassigned)"
                  @leave="leaveFor(row)"
                />
              </li>
            </ul>
          </div>
          <div
            v-if="hasMore && !reason && !inventory"
            ref="sentinel"
            class="h-px"
            aria-hidden="true"
          />
          <div v-if="hasMore && !reason" class="px-4 py-4 sm:px-6">
            <Button
              :label="__('Load more', null, 'Productos')"
              :loading="loading"
              class="min-h-11 w-full sm:w-auto"
              @click="load({ more: true })"
            />
          </div>
        </div>
      </div>
      <Fab
        v-if="isPhone && canCreate"
        :label="__('New product', null, 'Productos')"
        :to="{ name: 'ProductoNuevo' }"
      />
      <!-- Who may not create products registers what they find instead. -->
      <Fab
        v-else-if="isPhone && altas?.propose"
        :label="__('Register something new', null, 'Altas')"
        icon="lucide-camera"
        :to="{ name: 'AltaNueva' }"
      />
    </div>
    <CountDialog
      v-model="countDialog.open"
      :groups="countDialog.groups"
      :store="store"
      :task="countDialog.task"
      :suggested-name="countName"
      :send="sendCount"
      @sent="countSent"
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
  getCurrentInstance,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Button, Dropdown, FormControl, toast } from 'frappe-ui'
import { PinToTableroSheet, useListToHoja } from '@/composables/useListToHoja'
import { Fab, FilterChips, PageHeader } from '@/components/ui'
import { etiquetasHref } from '@/composables/useEtiquetas'
import { preciosHref } from '@/composables/preciosLink'
import { formatQty } from '@/utils/display'
import { hasApp, loadCapabilities } from '@/utils/crmCapabilities'
import ChipGroup from '@/components/ui/ChipGroup.vue'
import RecentPicks from '@/components/ui/RecentPicks.vue'
import SearchPanel from '@/components/ui/SearchPanel.vue'
import { chipClass } from '@/components/ui/chipClass'
import { useRecentPicks } from '@/composables/useRecentPicks'
import { isMobile as isPhone } from '@/composables/breakpoint'
import ModuleLayout from '@/components/shell/ModuleLayout.vue'
import CountDialog from '@/components/productos/CountDialog.vue'
import CatalogFilters from '@/components/productos/CatalogFilters.vue'
import CatalogItem from '@/components/productos/CatalogItem.vue'
import VariantHits from '@/components/productos/VariantHits.vue'
import PackDialog from '@/components/productos/PackDialog.vue'
import PriceListsToggle from '@/components/productos/PriceListsToggle.vue'
import { loadScanSheet, openScan } from '@/components/escaneo/scanDoor'
import { loadCameraSheet, openCamera } from '@/components/captura/cameraDoor'
import {
  sendProductPhoto,
  shootProducts,
  whyNot,
} from '@/composables/useProductPhotos'
import { registerPageShortcuts } from '@/composables/shellKeyboard'
import { hoyLive } from '@/composables/useHoy'
import { createListCache } from '@/utils/listCache'
import { useLiveWatch } from '@/vendor/muelle-shell/live-sync/vue'
import { sendUntilAnswered, useTapWrites } from '@/composables/useTapWrites'
import {
  DAY_CHOICES,
  SELECTION_URL_MAX,
  activeFilters,
  catalogArgs,
  loadLayout,
  loadShownLists,
  saveLayout,
  saveShownLists,
  tierLines,
  VIEWS,
  ARRIVAL_VIEW,
  arrivalApi,
  arrivedLine,
  walkOf,
  daysSince,
  encodeSelection,
  escanerDone,
  groupFacets,
  groupOf,
  healthChips,
  isInventoryView,
  lastCountedLabel,
  listReturn,
  binTrail,
  listState,
  loadProductosBoot,
  money,
  normalizeView,
  nothingAsked,
  outcomeUnknown,
  problemOf,
  productRoute,
  productosApi,
  productosBoot,
  qty,
  requestedLabel,
  rowActions,
  safeReturn,
  scrollKey,
  selectable,
  selectionGroups,
  stockLabel,
  viewLabel,
  withoutDone,
} from '@/composables/useProductos'
import Icon from '@/components/Icon.vue'
import { scrollWithin } from '@/utils/scrollWithin'
import { formatNumber } from '@/utils/tenantFormat'
import { usePosPriceHandoff } from '@/utils/posPriceHandoff'
import LucideLayers from '~icons/lucide/layers'

const PAGE = 30
// Changes that move these queues; Bin itself is written without events, so
// the ledger (a sale, a receipt) stands in for it. Refetches are bounded.
const LIVE_DOCTYPES = [
  'Stock Reconciliation',
  'Stock Ledger Entry',
  'Mercado Cycle Count Task',
  'Taller Item Ubicacion',
  'Taller Bin Movement',
]
// The catalogue also follows the product and its prices (a price edited in
// Desk or by a colleague), refreshed in place without reordering the list.
const CATALOG_LIVE_DOCTYPES = ['Item', 'Item Price', 'Stock Ledger Entry']
const route = useRoute()
const router = useRouter()
const RevisarDeck = defineAsyncComponent(
  () => import('@/components/productos/RevisarDeck.vue'),
)
// «Claves SAT» (the SAT key of each product group) lives in the fiscal app. The
// router reads the installed apps only for CRM users; an owner without a sales
// role reaches Productos too (the boot's list answers without a request).
loadCapabilities()
const clavesSat = computed(() => hasApp('erpnext_mexico_compliance'))
// the deck of proposed changes (doco.workspaces.revisar), opened by the bot's link
const revisar = computed(() =>
  typeof route.query.revisar === 'string' ? route.query.revisar : null,
)
let started = false
function closeRevisar() {
  router.replace({ query: {} })
}
const boot = productosBoot
const listToHoja = useListToHoja(
  () => ({
    source: 'productos',
    filters: {
      q: search.value?.trim() || undefined,
      item_group: state.value?.group || undefined,
      brand: state.value?.brand || undefined,
      warehouse: store.value || undefined,
      view: view.value !== 'todos' ? view.value : undefined,
    },
    boot: boot.value,
    title: heading.value,
  }),
  { router },
)
const verItem = computed(() =>
  typeof route.query.ver === 'string' ? route.query.ver.trim() : '',
)
usePosPriceHandoff({
  query: () => route.query,
  user: () => boot.value?.user,
  item: () => verItem.value,
  ready: () => Boolean(verItem.value && boot.value?.user),
})
const rows = ref([])
const counts = ref({})
const summary = ref(null)
const filterOptions = ref({ groups: [], brands: [] })
const hasMore = ref(false)
const loading = ref(false)
const problem = ref(null)
const reason = ref('')
// { text, request }: `request` is the count request that said it.
const notice = ref(null)
const copied = ref('')
const scroller = ref(null)
const searchBox = ref(null)
const phoneSearch = ref(null)
const searchOpen = ref(false)
// Closed phone search: the list, the store and each filter, with its ×.
const phoneChips = computed(() => {
  const out = []
  if (view.value !== 'todos')
    out.push({
      key: 'view',
      label: viewLabel(view.value),
      remove: () => selectView('todos'),
    })
  if (store.value)
    out.push({
      key: 'store',
      label:
        storeOptions.value.find((o) => o.value === store.value)?.label ||
        store.value,
      remove: () => selectStore(''),
    })
  for (const chip of filterChips.value)
    out.push({
      key: chip.key,
      label: chip.label,
      remove: () => filterBy(chip.query),
    })
  if (inventory.value) {
    if (state.value.group)
      out.push({
        key: 'group',
        label: state.value.group,
        remove: () => update({ grupo: '', sel: '' }),
      })
    if (state.value.brand)
      out.push({
        key: 'brand',
        label: state.value.brand,
        remove: () => update({ marca: '', sel: '' }),
      })
  }
  return out
})
const focusKey = ref('')
const selected = ref(new Set())
const known = new Map()
const countDialog = reactive({ open: false, groups: [], task: null })
const total = ref(null)
const facets = ref(null)
const facetsLoading = ref(false)
const sentinel = ref(null)
const layout = ref('lista')
const state = computed(() => listState(route.query))
const view = computed(() => state.value.view)
const store = computed(() => state.value.store)
const inventory = computed(() => isInventoryView(view.value))
// «Todos» is the catálogo: filters by group, stock and photo, with counts.
const catalog = computed(() => view.value === 'todos')
const filterChips = computed(() =>
  catalog.value ? activeFilters(state.value) : [],
)
// «Escanear» (S): the shell reads one code and opens its product, or creates
// it (scanDoor.js). «Armar pack»: this list, as Mercado renders it.
const packOpen = ref(false)
// «Precios que se muestran», remembered per browser user.
const shownLists = ref([])
watch(shownLists, (value) => saveShownLists(boot.value?.user, value))
const packFilters = computed(() => ({
  search: search.value.trim(),
  store: store.value,
  ...catalogArgs(state.value),
}))
const packLabel = computed(() =>
  [search.value.trim(), ...filterChips.value.map((chip) => chip.label)]
    .filter(Boolean)
    .join(' · '),
)
const layoutOptions = computed(() => [
  { value: 'lista', label: __('List', null, 'Productos'), icon: 'list' },
  {
    value: 'tarjetas',
    label: __('Cards', null, 'Productos'),
    icon: 'grid',
  },
])
const facetCount = (value) =>
  value === undefined || value === null ? '' : ` (${formatNumber(value)})`
const stockChoices = computed(() => [
  { label: __('Stock: all'), value: '' },
  {
    label: __('With stock') + facetCount(facets.value?.stock?.con),
    value: 'con',
  },
  {
    label: __('Sold out') + facetCount(facets.value?.stock?.sin),
    value: 'sin',
  },
])
const photoChoices = computed(() => [
  { label: __('Photo: all'), value: '' },
  {
    label: __('With photo') + facetCount(facets.value?.photo?.con),
    value: 'con',
  },
  {
    label: __('Without photo') + facetCount(facets.value?.photo?.sin),
    value: 'sin',
  },
])
// «Sin foto» is a run: for whoever keeps the catalogue, each empty photo is a
// camera button. The picture shows on the row at once and goes up behind it.
const arrivalView = computed(() => view.value === ARRIVAL_VIEW)
const photoRun = computed(
  () =>
    (state.value.photo === 'sin' || arrivalView.value) &&
    Boolean(boot.value?.capabilities?.photo ?? boot.value?.capabilities?.edit),
)
/** The camera walk over the list: its products that still have no photo. */
const walk = computed(() =>
  walkOf(rows.value).filter((product) => !shots[product.key]),
)
// «Tomar fotos (N)» is the arrival view's one filled action while it shows.
const runShown = computed(
  () =>
    arrivalView.value &&
    !reason.value &&
    photoRun.value &&
    walk.value.length > 0,
)
function rowDetail(row) {
  if (row.arrived) return arrivedLine(row.arrived)
  return row.warehouse ? stockLabel(row) : ''
}
/** «Tomar fotos»: the list's products under the camera, one after another. */
async function shootAll() {
  const byName = new Map(rows.value.map((row) => [row.name, row]))
  const result = await shootProducts(walk.value, {
    onSaved: (product, answer) => {
      const row = byName.get(product.key)
      if (!row) return
      row.image = answer.image || answer.row?.file_url || ''
      row.media = answer.row?.media
    },
    onFailed: (product, error) =>
      toast.error(
        [__('The photo of {0} was not saved.', [product.title]), whyNot(error)]
          .filter(Boolean)
          .join(' '),
      ),
  })
  if (result.saved)
    toast.success(
      result.saved === 1
        ? __('1 photo saved', null, 'Fotos')
        : __('{0} photos saved', [result.saved], 'Fotos'),
    )
  if (result.saved) loadCounts({ fresh: true })
}

// The owner's switch: after each receipt, ask for the photos of what came
// without one (the assistant's note, the step after confirming, Hoy).
const arrival = ref(null)
const arrivalBusy = ref(false)
const people = ref([])
watch(
  () => boot.value?.arrival_photos,
  (value) => {
    if (value) arrival.value = { ...value }
  },
  { immediate: true },
)
const arrivalPeople = computed(() => {
  const choices = [
    { label: __('Whoever received', null, 'Fotos'), value: '' },
    ...people.value,
  ]
  const chosen = arrival.value?.notify_user
  if (chosen && !choices.some((choice) => choice.value === chosen))
    choices.push({ label: arrival.value.notify_label || chosen, value: chosen })
  return choices
})
async function loadArrivalPeople() {
  if (people.value.length || !arrival.value?.can_configure) return
  try {
    people.value = await arrivalApi('people')
  } catch {
    people.value = []
  }
}
watch(
  () => [arrivalView.value, arrival.value?.enabled],
  ([shown, on]) => {
    if (shown && on) loadArrivalPeople()
  },
  { immediate: true },
)
async function saveArrival({
  enabled = arrival.value?.enabled,
  user = arrival.value?.notify_user || '',
}) {
  if (!arrival.value || arrivalBusy.value) return
  const before = { ...arrival.value }
  arrival.value = { ...arrival.value, enabled, notify_user: user || null }
  arrivalBusy.value = true
  try {
    arrival.value = await arrivalApi('settings_save', {
      enabled: enabled ? 1 : 0,
      notify_user: user || '',
    })
    if (boot.value) boot.value.arrival_photos = { ...arrival.value }
  } catch (error) {
    arrival.value = before
    toast.error(whyNot(error))
  } finally {
    arrivalBusy.value = false
  }
}
const shots = reactive({}) // product → its picture on this device, while it goes up
function shootRow(row) {
  return openCamera({
    title: row.title,
    photo: true,
    onFiles: ([file]) => {
      sendShot(row, file)
      return true
    },
  })
}
async function sendShot(row, file) {
  const local = URL.createObjectURL(file)
  shots[row.name] = local
  try {
    const answer = await sendProductPhoto(row.name, file, { principal: true })
    row.image = answer.image || answer.row?.file_url || ''
    row.media = answer.row?.media
  } catch (error) {
    toast.error(
      [__('The photo of {0} was not saved.', [row.title]), whyNot(error)]
        .filter(Boolean)
        .join(' '),
    )
  } finally {
    delete shots[row.name]
    URL.revokeObjectURL(local)
  }
}
function setLayout(value) {
  layout.value = value
  saveLayout(boot.value?.user, value)
}
const search = ref(state.value.search)
const listPath = computed(() => route.fullPath)
const returnTo = computed(() => safeReturn(route.query.return_to))
const returnLabel = computed(() =>
  String(route.query.return_label || __('Inventario')).slice(0, 40),
)
const caps = computed(() => boot.value?.inventory || null)
const countCaps = computed(() => Boolean(caps.value?.conteo_manager))
let ticket = 0
let searchTimer = 0
let anchor = ''

function countText(value) {
  const count = counts.value[value]
  return count
    ? `${formatNumber(count.count)}${count.more ? '+' : ''}`
    : undefined
}
const entries = computed(() =>
  VIEWS.filter((v) => !v.inventory).map((v) => ({
    ...v,
    label: viewLabel(v.value),
    count: countText(v.value),
  })),
)
const inventoryEntries = computed(() =>
  VIEWS.filter((v) => v.inventory && caps.value?.views?.[v.value]).map((v) => ({
    ...v,
    label: viewLabel(v.value),
    count: countText(v.value),
  })),
)
const chips = computed(() => healthChips(summary.value))
// Phone: the lists as one chip row, each with its count when known.
const viewChips = computed(() =>
  [...entries.value, ...inventoryEntries.value].map(
    ({ value, label, count }) => ({ value, label, count }),
  ),
)
// What «Filtros» holds besides the list: the store, then the list's filters.
const sheetCount = computed(
  () =>
    (store.value ? 1 : 0) +
    filterChips.value.length +
    (inventory.value
      ? [state.value.group, state.value.brand].filter(Boolean).length
      : 0),
)
function clearSheet() {
  filterBy({ grupo: '', marca: '', existencias: '', foto: '', tienda: '' })
}
// ERPNext's own test stores («_Test Warehouse…») are not a worker's stores.
const storeOptions = computed(() => [
  { label: __('All my stores'), value: '' },
  ...(boot.value?.stores || []).filter(
    (option) =>
      !String(option.label || option.value).startsWith('_') ||
      option.value === store.value,
  ),
])
const dayOptions = computed(() =>
  (caps.value?.days || DAY_CHOICES).map((days) => ({
    label: __('Not counted in {0} days', [days]),
    value: String(days),
  })),
)
const groupOptions = computed(() => [
  { label: __('All groups'), value: '' },
  ...groupFacets(filterOptions.value.groups).map((g) => ({
    label: `${g.value} (${formatNumber(g.count)})`,
    value: g.value,
  })),
])
const brandOptions = computed(() => [
  { label: __('All brands'), value: '' },
  ...filterOptions.value.brands.map((b) => ({
    label: `${b.value} (${formatNumber(b.count)})`,
    value: b.value,
  })),
])
const trendLabel = computed(() =>
  (summary.value?.trend || [])
    .map((week) =>
      __('Week of {0}: {1} counted, {2} filed', [
        week.start,
        week.counted,
        week.cajones,
      ]),
    )
    .join(' · '),
)
const trendTop = computed(() =>
  Math.max(1, ...(summary.value?.trend || []).map((week) => week.counted)),
)
function trendHeight(value) {
  return value ? Math.max(3, Math.round((value / trendTop.value) * 24)) : 2
}
const guard = computed(() =>
  boot.value && !boot.value.enabled
    ? boot.value.reason ||
      __('Ask your manager for permission to read items, then retry.')
    : '',
)
const canCreate = computed(() => Boolean(boot.value?.capabilities?.create_item))
// «Altas»: who may register a piece that is not in the system, and how many wait.
const altas = computed(() => boot.value?.capabilities?.altas || null)
// «Importar» opens the sheet importer, which asks the server again and says why
// when the person may not add products.
const canImport = computed(() =>
  Boolean(
    boot.value?.capabilities?.create_item || boot.value?.capabilities?.edit,
  ),
)
// «Nuevo producto». A search that found nothing becomes the new name (see
// newItemDraft); the Fab, the header and the `n` key start empty.
function newProduct(fromSearch = false) {
  const nombre = fromSearch ? search.value.trim() : ''
  router.push({ name: 'ProductoNuevo', query: nombre ? { nombre } : {} })
}
// While searching, the heading names the search and the order is by match.
const searching = computed(() => search.value.trim())
const heading = computed(() =>
  searching.value
    ? __('Results for “{0}”', [searching.value], 'Productos')
    : viewLabel(view.value),
)
const emptyTitle = computed(() =>
  search.value ? __('No products match') : __('Nothing here'),
)
const emptyBody = computed(() =>
  search.value
    ? __('Try another name, code or barcode.')
    : view.value === 'todos'
      ? __('Products appear here once they are created.')
      : arrivalView.value
        ? __('Everything that came in lately has its photo.', null, 'Fotos')
        : __('Nothing to do in this list right now.'),
)

const selectedRows = computed(() =>
  [...selected.value].map((key) => known.get(key) || fromKey(key)),
)
function fromKey(key) {
  const [name, warehouse] = key.split('|')
  return { kind: 'stock', key, name, title: name, warehouse }
}
function selectionStoreKey() {
  return scrollKey(route.fullPath).replace(':scroll:', ':sel:')
}
function saveSelection() {
  const keys = [...selected.value]
  try {
    if (keys.length)
      sessionStorage.setItem(selectionStoreKey(), JSON.stringify(keys))
    else sessionStorage.removeItem(selectionStoreKey())
  } catch {
    /* convenience only */
  }
  const encoded = encodeSelection(keys, store.value)
  update({ sel: encoded.length <= SELECTION_URL_MAX ? encoded : '' })
}
function restoreSelection() {
  let keys = state.value.selected
  if (!keys.length) {
    try {
      keys = JSON.parse(sessionStorage.getItem(selectionStoreKey()) || '[]')
    } catch {
      keys = []
    }
  }
  selected.value = new Set(keys.filter((key) => typeof key === 'string'))
}
function toggle(row, on = !selected.value.has(row.key)) {
  if (!selectable(row)) return
  const next = new Set(selected.value)
  if (on && next.size >= 100) {
    notice.value = { text: __('Up to 100 products at a time.') }
    return
  }
  if (on) next.add(row.key)
  else next.delete(row.key)
  anchor = row.key
  selected.value = next
  saveSelection()
}
function extendSelection(row) {
  const keys = rows.value.map((r) => r.key)
  const from = keys.indexOf(anchor)
  const to = keys.indexOf(row.key)
  if (from < 0 || to < 0) return toggle(row, true)
  const next = new Set(selected.value)
  for (const r of rows.value.slice(Math.min(from, to), Math.max(from, to) + 1))
    if (selectable(r) && next.size < 100) next.add(r.key)
  selected.value = next
  saveSelection()
}
function clearSelection() {
  selected.value = new Set()
  saveSelection()
}

function legacyKey(row) {
  return `${row.name}|${row.warehouse || ''}`
}
function rowListPath(row) {
  return listReturn(route.fullPath, row, store.value).to.slice('/crm'.length)
}
function actionsOf(row) {
  return rowActions(row, {
    back: listReturn(route.fullPath, row, store.value),
    caps: {
      scanner: Boolean(
        boot.value?.capabilities?.scanner && caps.value?.scanner_user,
      ),
    },
  })
}
function rowFigure(row) {
  if (row.kind === 'stock') return formatQty(row.actual_qty, row.uom)
  if (row.kind === 'conteo')
    return `${row.diff_qty > 0 ? '+' : ''}${qty(row.diff_qty)}`
  if (row.kind === 'task') return `${row.items_completed}/${row.items_count}`
  return ''
}
function rowLines(row) {
  const today = boot.value?.today
  const lines = []
  if (row.kind === 'stock') {
    lines.push({
      text: [
        // No value when the owner keeps the business's money from this person.
        row.stock_value == null
          ? ''
          : __('Value {0}', [money(row.stock_value)]),
        row.reserved_qty ? __('Reserved {0}', [qty(row.reserved_qty)]) : '',
        row.ordered_qty ? __('{0} on order', [qty(row.ordered_qty)]) : '',
      ]
        .filter(Boolean)
        .join(' · '),
    })
    lines.push({
      text: lastCountedLabel(row.last_counted, today),
      tone: row.last_counted ? 'text-ink-gray-6' : 'text-ink-amber-7',
    })
    if (row.cajones?.length)
      lines.push({
        text: __('Bins: {0}', [
          row.cajones
            .map((c) =>
              [binTrail(c), c.label || c.ubicacion].filter(Boolean).join(' › '),
            )
            .join(', '),
        ]),
        tone: 'text-ink-gray-6',
      })
    if (row.requested?.length)
      lines.push({
        text: requestedLabel(row.requested),
        tone: 'text-ink-blue-7',
      })
  } else if (row.kind === 'conteo') {
    lines.push({
      text: __('Expected {0} · counted {1} · {2}', [
        qty(row.expected_qty),
        row.observed_qty === null ? '—' : qty(row.observed_qty),
        row.value == null ? '—' : money(row.value),
      ]),
    })
    lines.push({
      text: __('Counted by {0} · {1}', [
        row.counted_by_name || row.counted_by,
        String(row.counted_at || '').slice(0, 16),
      ]),
      tone: 'text-ink-gray-6',
    })
    if (row.autopilot)
      lines.push(
        row.in_recount
          ? {
              text: __(
                'Being recounted: someone else counts it again, and the stock is fixed on its own when both agree.',
              ),
              tone: 'text-ink-blue-7',
            }
          : {
              text: __(
                'The autopilot could not settle it: confirm the count or reject it.',
              ),
              tone: 'text-ink-amber-7',
            },
      )
  } else if (row.kind === 'reconciliation') {
    lines.push({
      text: __('{0} products · {1}', [
        row.items,
        (row.sample || []).join(', '),
      ]),
    })
    lines.push({
      text: __('Draft by {0} · {1}', [row.owner_name, row.posting_date || '']),
      tone: 'text-ink-gray-6',
    })
  } else if (row.kind === 'task') {
    const age = daysSince(row.assigned_date, today)
    if (row.label)
      lines.push({
        text: __('List «{0}»', [row.label]),
        tone: 'text-ink-gray-8',
      })
    lines.push({
      text:
        age > 0
          ? __('{0} of {1} counted · asked {2} days ago ({3})', [
              row.items_completed,
              row.items_count,
              age,
              row.assigned_date,
            ])
          : age < 0
            ? __('{0} products · to count on {1}', [
                row.items_count,
                row.assigned_date,
              ])
            : __('{0} of {1} counted · for today', [
                row.items_completed,
                row.items_count,
              ]),
      tone: age > 2 ? 'text-ink-amber-7' : 'text-ink-gray-7',
    })
    if (row.recount)
      lines.push({ text: __('Recount'), tone: 'text-ink-gray-6' })
  }
  return lines
}
function runAction(row, action) {
  if (action.disabled) {
    problem.value = {
      title: __('Not available'),
      detail: action.reason || '',
      retry: false,
    }
    return
  }
  focusKey.value = row.key
  if (action.key === 'count' || action.key === 'ask') openCount([row])
  else if (action.key === 'reassign') {
    countDialog.groups = []
    countDialog.task = row
    countDialog.open = true
  }
}
function openCount(list) {
  const groups = selectionGroups(list.filter(selectable))
  if (!groups.length) return
  countDialog.task = null
  countDialog.groups = groups
  countDialog.open = true
}
// The list name offered for a count of the selection: what found it.
const countName = computed(() =>
  [state.value.search?.trim(), state.value.group, state.value.brand]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 140),
)
// «Pedir conteo a…» answers at the tap: the dialog closes with «Pedido a …»
// and the products asked leave the selection. The call waits in one ordered
// queue; its answer says on each row who was asked (`requested`), and one
// quiet read of the counts follows a run of requests, never the list. A
// refusal (an answer that asked nothing is one) puts the selection back and
// opens the dialog again as typed; the products it could not ask go back in
// the selection they left.
const taps = useTapWrites({
  settle: () => Promise.all([loadCounts(), loadSummary()]),
})
// A lost answer goes again as the same request (Doco answers what it did).
const RESEND_MS = [1000, 3000]
// The count tasks this page's requests made or moved, and when: the live
// watch (at most every 15 s) takes a change of only these as their echo.
const OWN_ECHO_MS = 17000
const ownTasks = new Map()
let counting = 0
function sendCount(asked) {
  const keys =
    asked.kind === 'reassign'
      ? []
      : asked.args.items
          .map((item) => `${item}|${asked.args.warehouse}`)
          .filter((key) => selected.value.has(key))
  dropSelected(keys)
  notice.value = { text: asked.said, request: asked.args.request_id }
  const shown = notice.value
  const undo = countShown(asked)
  counting++
  return taps
    .run(async () => {
      const answer = await sendUntilAnswered(
        () => productosApi(asked.method, asked.args),
        { lost: outcomeUnknown, waits: RESEND_MS },
      )
      const refusal = nothingAsked(asked, answer)
      if (refusal) throw refusal
      countPatched(asked, answer)
      const skipped = new Set(
        (answer.skipped || []).map(
          (row) => `${row.item}|${asked.args.warehouse}`,
        ),
      )
      addSelected(keys.filter((key) => skipped.has(key)))
      const made =
        asked.kind === 'reassign'
          ? [asked.args.task]
          : [...(answer.tasks || []), answer.task]
      for (const task of made.filter(Boolean)) ownTasks.set(task, Date.now())
      return answer
    })
    .catch((error) => {
      undo()
      addSelected(keys)
      if (notice.value === shown) notice.value = null
      throw error
    })
    .finally(() => counting--)
}
// A change of only the tasks this page's requests made, announced soon
// after: their answers already patched the rows.
function ownEcho(batch) {
  if (!batch || batch.full || !batch.names?.length) return false
  const now = Date.now()
  for (const [task, at] of ownTasks)
    if (now - at > OWN_ECHO_MS) ownTasks.delete(task)
  if (!batch.names.every((name) => ownTasks.has(name))) return false
  for (const name of batch.names) ownTasks.delete(name)
  return true
}
// The rows asked say who at the tap (a count: its line on each product; a
// reassignment: the count's person); the answer replaces it. Returns the undo.
function countShown(asked) {
  const before = []
  const keep = (row, field) => before.push([row, field, row[field]])
  for (const row of rows.value) {
    if (asked.kind === 'reassign' && row.kind === 'task') {
      if (row.task !== asked.args.task) continue
      keep(row, 'assigned_to_name')
      row.assigned_to_name = asked.name
    } else if (
      asked.kind === 'count' &&
      row.warehouse === asked.args.warehouse &&
      asked.args.items.includes(row.name)
    ) {
      keep(row, 'requested')
      row.requested = [
        {
          task: `pedido:${asked.args.request_id}`,
          assigned_to: asked.args.assignee,
          assigned_to_name: asked.name,
          assigned_date: asked.day,
        },
        ...(row.requested || []),
      ]
    }
  }
  return () => {
    for (const [row, field, value] of before) row[field] = value
  }
}
// The rows the answer names say who was asked; an answer without them (an
// older server) leaves the list to the read after the run.
function countPatched(asked, answer) {
  if (asked.kind === 'reassign') {
    const name = answer.assigned_to_name
    for (const row of rows.value) {
      if (row.kind === 'task' && row.task === asked.args.task)
        Object.assign(row, {
          assigned_to: asked.args.assignee,
          assigned_to_name: name,
        })
      for (const pending of row.requested || [])
        if (pending.task === asked.args.task)
          Object.assign(pending, {
            assigned_to: asked.args.assignee,
            assigned_to_name: name,
          })
    }
    return
  }
  if (asked.kind !== 'count') return
  if (!answer.requested) {
    load({ quiet: true })
    return
  }
  // A product it could not ask keeps only the counts it already had.
  const mine = `pedido:${asked.args.request_id}`
  for (const row of rows.value)
    if (
      row.warehouse === asked.args.warehouse &&
      asked.args.items.includes(row.name)
    )
      row.requested =
        answer.requested[row.name] ||
        (row.requested || []).filter((pending) => pending.task !== mine)
}
// Doco's answer in place of «Pedido a …» while that notice still shows, or
// when it adds something.
function countSent(result) {
  if (result.adds || notice.value?.request === result.request_id)
    notice.value = {
      text: [result.text, ...(result.lines || [])].join(' '),
      request: result.request_id,
    }
}
function dropSelected(keys) {
  if (!keys.length) return
  const next = new Set(selected.value)
  for (const key of keys) next.delete(key)
  selected.value = next
  saveSelection()
}
function addSelected(keys) {
  const next = new Set(selected.value)
  for (const key of keys) if (next.size < 100) next.add(key)
  if (next.size === selected.value.size) return
  selected.value = next
  saveSelection()
}
/** Leaving for the record or Escáner: remember the row, scroll and selection. */
function leaveFor(row) {
  if (
    isPhone.value &&
    (!inventory.value || ['stock', 'conteo'].includes(row.kind))
  )
    recentProducts.touch({
      name: row.name,
      doctype: 'Item',
      label: row.title || row.name,
    })
  focusKey.value = row.key || legacyKey(row)
  rememberScroll()
  try {
    if (selected.value.size)
      sessionStorage.setItem(
        selectionStoreKey(),
        JSON.stringify([...selected.value]),
      )
  } catch {
    /* convenience only */
  }
}

function filterArgs() {
  if (catalog.value) return catalogArgs(state.value)
  return inventory.value
    ? {
        days: state.value.days,
        group: state.value.group,
        brand: state.value.brand,
      }
    : {}
}
// The list's last answer paints at once on a visit or a filter change; a
// search is not kept.
const listCache = createListCache('productos', () =>
  search.value.trim() ? null : [view.value, store.value, filterArgs()],
)
function paintCached() {
  listCache.paint((page) => {
    reason.value = page.reason || ''
    rows.value = page.rows || []
    for (const row of rows.value) if (row.key) known.set(row.key, row)
    hasMore.value = page.has_more
    total.value = typeof page.total === 'number' ? page.total : null
    restorePosition()
  })
}
let restorePending = false
async function load({ more = false, quiet = false } = {}) {
  // A quiet refresh (live sync, after a dialog) never cancels a load the
  // worker is waiting for; that load brings fresh rows anyway.
  if (quiet && loading.value) return
  const mine = ++ticket
  const listAt = more ? null : listCache.key()
  if (!quiet) loading.value = true
  if (!quiet) problem.value = null
  // The painted copy already holds the list position; the read keeps it.
  if (!more && !quiet) restorePending = !listCache.showing()
  try {
    const page = await productosApi('queue', {
      view: view.value,
      search: search.value.trim(),
      store: store.value,
      start: more ? rows.value.length : 0,
      page_length: quiet
        ? Math.min(Math.max(rows.value.length, PAGE), 100)
        : PAGE,
      ...filterArgs(),
    })
    if (mine !== ticket) return
    reason.value = page.reason || ''
    if (quiet && !more && view.value === 'todos' && rows.value.length) {
      // In place: the worker's place in the catalogue never jumps.
      const fresh = new Map(page.rows.map((row) => [legacyKey(row), row]))
      rows.value = rows.value.map((row) => fresh.get(legacyKey(row)) || row)
    } else rows.value = more ? [...rows.value, ...page.rows] : page.rows
    for (const row of page.rows) if (row.key) known.set(row.key, row)
    hasMore.value = page.has_more
    if (!more) total.value = typeof page.total === 'number' ? page.total : null
    if (!more) listCache.save(listAt, page)
    // The list position (focused row or scroll) comes back once per list load.
    if (!more && restorePending) {
      restorePending = false
      restorePosition()
    }
  } catch (error) {
    if (mine !== ticket) return
    problem.value = problemOf(error)
    // A store that is no longer readable falls back to all of the worker's stores.
    if (problem.value.kind === 'permission' && store.value)
      update({ tienda: '' })
  } finally {
    if (mine === ticket) loading.value = false
  }
}
async function loadCounts({ fresh = false } = {}) {
  try {
    counts.value = await productosApi('counts', {
      store: store.value,
      days: state.value.days,
      group: state.value.group,
      brand: state.value.brand,
      fresh: fresh ? 1 : 0,
    })
  } catch {
    counts.value = {}
  }
}
async function loadSummary({ fresh = false } = {}) {
  if (!inventory.value || !caps.value) return
  try {
    summary.value = await productosApi('health', {
      store: store.value,
      days: state.value.days,
      group: state.value.group,
      brand: state.value.brand,
      fresh: fresh ? 1 : 0,
    })
  } catch {
    summary.value = null
  }
}
let facetTicket = 0
async function loadFacets({ fresh = false } = {}) {
  if (!catalog.value) return
  const mine = ++facetTicket
  facetsLoading.value = true
  try {
    const found = await productosApi('catalog_facets', {
      search: search.value.trim(),
      store: store.value,
      ...catalogArgs(state.value),
      fresh: fresh ? 1 : 0,
    })
    if (mine === facetTicket) facets.value = found
  } catch {
    if (mine === facetTicket) facets.value = null
  } finally {
    if (mine === facetTicket) facetsLoading.value = false
  }
}
async function loadFilters() {
  if (!inventory.value || !caps.value) return
  try {
    filterOptions.value = await productosApi('inventory_filters', {
      store: store.value,
    })
  } catch {
    filterOptions.value = { groups: [], brands: [] }
  }
}
function refreshAll({ fresh = false, quiet = true } = {}) {
  return Promise.all([
    load({ quiet }),
    loadCounts({ fresh }),
    loadSummary({ fresh }),
  ])
}

function update(query) {
  const next = { ...route.query, ...query }
  for (const key of Object.keys(next)) if (!next[key]) delete next[key]
  return router.replace({ query: next })
}
function selectView(value) {
  focusKey.value = ''
  update({ vista: normalizeView(value), sel: '', fila: '' })
}
/** A catálogo filter changed (sidebar, sheet or chip): the list starts over. */
function filterBy(query) {
  focusKey.value = ''
  update({ ...query, sel: '', fila: '' })
}
function selectStore(value) {
  update({ tienda: value || '', sel: '', fila: '' })
}
function goReturn() {
  if (returnTo.value) window.location.assign(returnTo.value)
}

function rememberScroll() {
  try {
    sessionStorage.setItem(
      scrollKey(route.fullPath),
      String(scroller.value?.scrollTop || 0),
    )
  } catch {
    /* convenience only */
  }
}
function restorePosition() {
  nextTick(() => {
    const wanted = state.value.focus
    if (
      wanted &&
      rows.value.some((row) => (row.key || legacyKey(row)) === wanted)
    ) {
      focusKey.value = wanted
      scrollToFocus('center')
      return
    }
    try {
      const top = Number(sessionStorage.getItem(scrollKey(route.fullPath)) || 0)
      if (scroller.value && top) scroller.value.scrollTop = top
    } catch {
      /* convenience only */
    }
  })
}
function scrollToFocus(block = 'nearest') {
  const key =
    typeof CSS !== 'undefined' && CSS.escape
      ? CSS.escape(focusKey.value)
      : focusKey.value.replace(/["\\]/g, '\\$&')
  const element = scroller.value?.querySelector(`[data-key="${key}"]`)
  if (element) scrollWithin(element, { block, behavior: 'auto' })
}

registerPageShortcuts(null, () => [
  { id: 'search', keys: ['/'], description: 'Focus the list search' },
  { id: 'row.next', keys: ['j', 'arrowdown'], description: 'Next row' },
  { id: 'row.prev', keys: ['k', 'arrowup'], description: 'Previous row' },
  { id: 'row.open', keys: ['enter'], description: 'Open record' },
  { id: 'scan', keys: ['s'], description: 'Scan a code' },
  ...(canCreate.value
    ? [
        {
          id: 'product.new',
          keys: ['n'],
          description: __('New product', null, 'Productos'),
        },
      ]
    : []),
  ...(inventory.value
    ? [
        { id: 'select.toggle', keys: ['x'], description: 'Toggle selection' },
        {
          id: 'select.range',
          keys: ['shift+x'],
          description: 'Extend selection',
        },
        {
          id: 'select.clear',
          keys: ['escape'],
          description: 'Clear selection',
        },
      ]
    : []),
])
let lastKey = { key: '', at: 0 }
function onKey(event) {
  if (revisar.value !== null) return
  const previous = lastKey
  lastKey = { key: event.key, at: Date.now() }
  if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented)
    return
  if (document.querySelector('[aria-modal="true"]')) return
  if (
    event.target?.closest?.(
      'input, textarea, select, [contenteditable="true"], [role="combobox"]',
    )
  )
    return
  // `g` then a letter is the shell's «go to»; leave it alone.
  if (previous.key === 'g' && lastKey.at - previous.at < 1200) return
  if (route.name !== 'Productos' || guard.value) return
  const keyOf = (row) => row.key || legacyKey(row)
  const index = rows.value.findIndex((row) => keyOf(row) === focusKey.value)
  const move = (step) => {
    if (!rows.value.length) return
    const next = Math.min(
      rows.value.length - 1,
      Math.max(0, index < 0 ? 0 : index + step),
    )
    focusKey.value = keyOf(rows.value[next])
    scrollToFocus()
  }
  const current = index >= 0 ? rows.value[index] : null
  const actions = {
    j: () => move(1),
    ArrowDown: () => move(1),
    k: () => move(-1),
    ArrowUp: () => move(-1),
    '/': () => (isPhone.value ? phoneSearch.value : searchBox.value)?.focus(),
    Enter: () => current && openRow(current),
    x: () => inventory.value && current && toggle(current),
    X: () => inventory.value && current && extendSelection(current),
    Escape: () => selected.value.size && clearSelection(),
    s: () => openScan(),
    n: () => canCreate.value && newProduct(),
  }
  const action = actions[event.key]
  if (!action) return
  if (event.key === 'Escape' && !selected.value.size) return
  event.preventDefault()
  action()
}
// The products opened lately on this device, as bubbles in the search panel.
const recentProducts = useRecentPicks('muelle:productos-recent')
function openRecent(pick) {
  searchOpen.value = false
  router.push(productRoute({ name: pick.name }, listPath.value))
}
function openRow(row) {
  leaveFor(row)
  if (!inventory.value || ['stock', 'conteo'].includes(row.kind))
    return router.push(
      productRoute(row, inventory.value ? rowListPath(row) : listPath.value),
    )
  const first = actionsOf(row).find((action) => action.href)
  if (first?.external) window.open(first.href, '_blank', 'noopener')
  else if (first) window.location.assign(first.href)
}

async function handleDone() {
  const done = escanerDone(route.query.done)
  if (!done) {
    // Not ours to say (or malformed): never leave it in the URL to replay.
    if (route.query.done) await router.replace(withoutDone(route.fullPath))
    return false
  }
  toast.success(done.text)
  notice.value = { text: done.text }
  // An updated product: its row is the one to look at.
  if (done.doctype === 'Item' && !state.value.focus)
    focusKey.value = rows.value.find((row) => row.name === done.name)?.key || ''
  await router.replace(withoutDone(route.fullPath))
  return true
}

async function retryBoot() {
  await loadProductosBoot({ refresh: true })
  if (boot.value?.enabled) start()
}
async function copyRequest(text) {
  const message =
    text ||
    __(
      'I need access to Productos: read permission for Item so I can see prices and stock.',
    )
  const body = text
    ? __('I need access in Productos: {0}', [plainText(text)])
    : message
  try {
    await navigator.clipboard.writeText(body)
    copied.value = __('Request copied. Share it with your manager.')
  } catch {
    copied.value = body
  }
}
function plainText(text) {
  return String(text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

watch(search, (value) => {
  window.clearTimeout(searchTimer)
  searchTimer = window.setTimeout(() => update({ q: value.trim() }), 250)
})
watch(
  () => [
    route.query.vista,
    route.query.q,
    route.query.tienda,
    route.query.dias,
    route.query.grupo,
    route.query.marca,
    route.query.existencias,
    route.query.foto,
  ],
  (now, before) => {
    if (route.name !== 'Productos' || !boot.value?.enabled) return
    // Another part of the URL changed (the selection, the focused row): the
    // list stays as it is.
    if (before && now.every((value, i) => value === before[i])) return
    if (typeof route.query.q !== 'string' && search.value) search.value = ''
    paintCached()
    load()
    if (catalog.value) loadFacets()
    const filtersChanged =
      now.slice(2).join('|') !== (before || []).slice(2).join('|')
    if (filtersChanged) loadCounts()
    if (inventory.value) {
      loadSummary()
      if (now[2] !== before?.[2] || !filterOptions.value.groups.length)
        loadFilters()
    }
  },
)
// The assistant's note links «…&fotos=1»: the walk starts once the list is in.
let walkAsked = route.query.fotos === '1'
watch(
  () => [loading.value, rows.value.length, boot.value?.enabled],
  ([busy, , ready]) => {
    if (!walkAsked || busy || !ready || !arrivalView.value) return
    walkAsked = false
    const query = { ...route.query }
    delete query.fotos
    router.replace({ query })
    if (photoRun.value && walk.value.length) shootAll()
  },
)
watch(
  () => route.query.sel,
  (value) => {
    if ((value || '') !== encodeSelection([...selected.value], store.value))
      restoreSelection()
  },
)
watch(
  () => route.query.done,
  async (value) => {
    if (value && boot.value?.enabled && (await handleDone()))
      refreshAll({ fresh: true })
  },
)
// Someone counted, filed, moved or sold: refresh the Inventario list quietly.
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
useLiveWatch(
  hoyLive(socket),
  LIVE_DOCTYPES,
  (batch) =>
    // A count request still saving names its tasks once it answers.
    counting
      ? taps.enqueue(() => null).then(() => liveRead(batch) ?? false)
      : liveRead(batch),
  { minIntervalMs: 15000 },
)
// The echo of this page's own count requests counts as read: their answers
// patched the rows. Anything else reads the queue again.
function liveRead(batch) {
  if (ownEcho(batch)) return true
  return inventory.value && boot.value?.enabled ? refreshAll() : null
}
useLiveWatch(
  hoyLive(socket),
  CATALOG_LIVE_DOCTYPES,
  () =>
    !inventory.value && boot.value?.enabled ? load({ quiet: true }) : null,
  { minIntervalMs: 15000 },
)

async function start() {
  layout.value = loadLayout(boot.value?.user)
  shownLists.value = loadShownLists(boot.value?.user).filter((list) =>
    (boot.value?.price_lists || []).includes(list),
  )
  restoreSelection()
  const returned = await handleDone()
  load()
  loadFacets({ fresh: returned })
  loadCounts({ fresh: returned })
  loadSummary({ fresh: returned })
  loadFilters()
}
onMounted(async () => {
  if (verItem.value && router.hasRoute?.('Producto')) {
    const query = { ...route.query }
    delete query.ver
    router.replace({ name: 'Producto', params: { item: verItem.value }, query })
    return
  }
  window.addEventListener('keydown', onKey)
  // The last answer shows before the boot and the read even start.
  paintCached()
  await loadProductosBoot()
  if (boot.value?.enabled && revisar.value === null) {
    started = true
    start()
  }
})
watch(revisar, (value) => {
  if (value === null && !started && boot.value?.enabled) {
    started = true
    start()
  }
})
// Tarjetas and Lista load the next page as it comes into view; the button stays.
let observer = null
watch(sentinel, (element) => {
  observer?.disconnect()
  observer = null
  if (!element || typeof IntersectionObserver === 'undefined') return
  observer = new IntersectionObserver(
    (entries) => {
      if (
        entries.some((e) => e.isIntersecting) &&
        hasMore.value &&
        !loading.value
      )
        load({ more: true })
    },
    { root: scroller.value, rootMargin: '400px 0px' },
  )
  observer.observe(element)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('keydown', onKey)
  window.clearTimeout(searchTimer)
})
</script>
