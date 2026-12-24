<template>
  <!-- A product (Shell look, record-header): the bar names it with its state,
       code and group; the bolt holds its actions and «⋯» every tool. The hero
       keeps the photo, where it lives and price and stock at a glance; the
       phone keeps Etiqueta · Conteo · Precios at the thumb. -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-surface-gray-1"
  >
    <AppBar
      island
      :back="true"
      :back-label="backLabel"
      :title="
        data ? product.item_name || product.name : onTheWay?.item_name || ''
      "
      :bell="isPhone"
      @back="onBack"
    >
      <template v-if="data" #title>
        <div class="flex min-h-12 min-w-0 flex-col justify-center px-3">
          <span
            class="title-face line-clamp-2 break-words text-xl font-semibold leading-tight [text-wrap:balance]"
            data-appbar-title
            >{{ product.item_name || product.name }}</span
          >
          <span class="flex min-w-0 items-center gap-2 pt-0.5">
            <StatusChip
              v-if="chip"
              :label="chip.label"
              :tone="chip.tone"
              data-testid="producto-status"
            />
            <span class="truncate text-sm leading-tight text-ink-gray-6">{{
              kindLine
            }}</span>
            <Guardando v-if="isSaving('datos')" />
          </span>
        </div>
      </template>
      <template #actions>
        <RecordIsland
          v-if="data"
          :groups="boltGroups"
          :phone="isPhone"
          :subtitle="kit.scopeTitle.value"
          @pick="onBolt"
          @tools="copy || kit.openTools()"
        />
      </template>
    </AppBar>
    <RecordCopy :copy="copy" />
    <div class="min-h-0 flex-1 overflow-y-auto">
      <div
        class="mx-auto w-full max-w-7xl px-4 pb-28 pt-3 sm:px-6 sm:pb-10 lg:px-8"
        :inert="copy || null"
      >
        <section
          v-if="guard"
          role="alert"
          class="mx-auto max-w-xl space-y-4 rounded-7 border border-outline-gray-2 bg-surface-base p-6"
        >
          <h1 class="text-xl font-semibold">{{ guard.title }}</h1>
          <p class="text-base text-ink-gray-7">{{ guard.detail }}</p>
          <div class="flex flex-wrap gap-2">
            <button type="button" :class="['press', BTN.filled]" @click="load">
              <span class="lucide-refresh-cw size-5" aria-hidden="true" />
              {{ __('Retry', null, 'Productos') }}
            </button>
          </div>
        </section>

        <div
          v-else-if="loading && !data"
          role="status"
          :aria-label="__('Loading product…')"
          class="space-y-4"
        >
          <div
            class="flex gap-5 rounded-7 border border-outline-gray-2 bg-surface-base p-5"
          >
            <div class="h-32 w-32 animate-pulse rounded-7 bg-surface-gray-2" />
            <div class="flex-1 space-y-3 pt-2">
              <div class="h-3 w-40 animate-pulse rounded-4 bg-surface-gray-2" />
              <div class="h-6 w-72 animate-pulse rounded-4 bg-surface-gray-2" />
              <div class="h-3 w-56 animate-pulse rounded-4 bg-surface-gray-2" />
            </div>
          </div>
          <div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div class="h-48 animate-pulse rounded-7 bg-surface-gray-2" />
            <div class="h-48 animate-pulse rounded-7 bg-surface-gray-2" />
          </div>
        </div>

        <template v-else-if="data">
          <!-- Hero: photo, where it lives, what it is, what to do next. -->
          <header
            class="grid gap-4 rounded-7 border border-outline-gray-2 bg-surface-base p-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-5 sm:p-5 xl:grid-cols-[auto_minmax(0,1fr)_auto]"
          >
            <div class="flex flex-col items-center gap-2 sm:items-start">
              <!-- The photo is the door to all of them: a tap opens it full
                 screen, where the star, the edit and the bin sit at the thumb. -->
              <button
                v-if="heroPhoto"
                type="button"
                class="press relative block overflow-hidden rounded-7 ring-1 ring-outline-gray-2"
                :aria-label="__('See the photos')"
                :title="__('See the photos')"
                data-testid="producto-ver-fotos"
                @click="gallery?.open()"
              >
                <img
                  :src="heroPhoto"
                  :alt="product.item_name || product.name"
                  class="h-36 w-36 object-cover sm:h-40 sm:w-40"
                  @error="photoBroken = true"
                />
                <span
                  v-if="photos.lead.value?.state === 'sending'"
                  class="absolute inset-x-1.5 top-1.5 rounded-full bg-black/70 px-2 py-0.5 text-center text-xs text-white"
                  role="status"
                  >{{ __('Uploading…', null, 'Productos') }}</span
                >
                <span
                  v-if="photos.media.value.length > 1"
                  class="num absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded-full bg-black/70 px-2 py-0.5 text-xs font-medium text-white"
                >
                  <span class="lucide-images size-3.5" aria-hidden="true" />
                  {{ photos.media.value.length }}
                </span>
              </button>
              <div
                v-else
                class="flex h-36 w-36 flex-col items-center justify-center gap-1 rounded-7 border border-dashed border-outline-gray-3 bg-surface-gray-1 text-center sm:h-40 sm:w-40"
              >
                <LucideImage
                  class="h-7 w-7 text-ink-gray-4"
                  aria-hidden="true"
                />
                <span class="px-2 text-xs text-ink-gray-6">{{
                  __('No photo yet')
                }}</span>
              </div>
              <div
                v-if="data.can_edit"
                class="flex flex-wrap justify-center gap-2 sm:justify-start"
              >
                <!-- One or several: the first becomes the product's photo. -->
                <button
                  type="button"
                  :class="['press', BTN.tonal]"
                  data-testid="producto-elegir-foto"
                  @click="gallery?.pick({ principal: true })"
                >
                  <span class="lucide-image-plus size-5" aria-hidden="true" />
                  {{ product.image ? __('Change photo') : __('Add photo') }}
                </button>
                <!-- Shell D7: the shell's camera, one photo as shot (no page crop). -->
                <button
                  type="button"
                  :class="['press', BTN.tonal]"
                  data-testid="producto-tomar-foto"
                  @pointerenter="loadCameraSheet"
                  @focus="loadCameraSheet"
                  @click="gallery?.shoot({ principal: true })"
                >
                  <span class="lucide-camera size-5" aria-hidden="true" />
                  {{ __('Take photo') }}
                </button>
              </div>
            </div>

            <div class="min-w-0">
              <h1 class="sr-only">
                {{ product.item_name || product.name }}
              </h1>
              <!-- Where it lives: one line under the name, in the group's own
                 case; the parents shorten first, the nearest group stays. -->
              <nav
                v-if="groupPath.length"
                :aria-label="__('Product group')"
                class="mt-1 flex min-w-0 items-center gap-x-1 whitespace-nowrap text-sm text-ink-gray-6"
                data-group-path
              >
                <template v-for="(group, index) in groupPath" :key="group">
                  <span v-if="index" class="shrink-0" aria-hidden="true"
                    >›</span
                  >
                  <RouterLink
                    :to="groupRoute(group)"
                    class="min-w-0 truncate rounded-4 hover:text-ink-gray-8 hover:underline"
                    :class="
                      index === groupPath.length - 1
                        ? 'shrink-0 max-w-full'
                        : ''
                    "
                    :title="__('See the products of {0}', [group])"
                    >{{ group }}</RouterLink
                  >
                </template>
              </nav>
              <div class="mt-2 flex flex-wrap items-center gap-1.5">
                <span
                  v-if="kind"
                  class="inline-flex min-h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium"
                  :class="
                    kind.kind === 'service'
                      ? 'bg-surface-gray-2 text-ink-gray-8'
                      : 'bg-surface-blue-2 text-ink-blue-8'
                  "
                >
                  <Icon
                    :icon="kind.kind === 'service' ? 'briefcase' : 'package'"
                    class="h-3.5 w-3.5"
                    aria-hidden="true"
                  />
                  {{ kind.text }}
                </span>
                <a
                  v-if="isTemplate"
                  href="#variantes"
                  class="inline-flex min-h-6 items-center gap-1.5 rounded-full bg-surface-blue-2 px-2.5 text-xs font-medium text-ink-blue-8 hover:underline"
                >
                  <LucideLayers class="h-3.5 w-3.5" aria-hidden="true" />
                  {{ variantsLabel({ count: data.variants.count }) }}
                </a>
                <StatusChip
                  v-if="product.disabled"
                  tone="danger"
                  :label="__('Disabled', null, 'Productos')"
                />
                <StatusChip
                  v-if="!product.is_sales_item"
                  tone="neutral"
                  :label="__('Not for sale')"
                />
              </div>
              <p
                v-if="product.variant_of"
                class="mt-2 flex flex-wrap items-center gap-1.5 text-sm text-ink-gray-6"
              >
                <span>{{ __('Variant of', null, 'Productos') }}</span>
                <RouterLink
                  :to="templateRoute"
                  class="font-medium text-ink-gray-9 underline-offset-2 hover:underline"
                  >{{ product.template_name || product.variant_of }}</RouterLink
                >
                <span
                  v-for="entry in product.attributes"
                  :key="entry.attribute"
                  :title="entry.attribute"
                  class="inline-flex min-h-6 items-center rounded-full bg-surface-gray-2 px-2.5 text-xs font-medium text-ink-gray-8"
                  >{{ entry.value }}</span
                >
              </p>
              <p
                class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-gray-6"
              >
                <span class="font-mono text-ink-gray-8">{{
                  product.name
                }}</span>
                <span>{{
                  __('Unit: {0}', [unitName(product.stock_uom)])
                }}</span>
                <span v-if="product.brand">{{
                  __('Brand: {0}', [product.brand])
                }}</span>
              </p>
              <!-- Phone (Records 3): the actions are equal tonal pills with the
                 label under each, sharing the row. -->
              <div
                v-if="isPhone"
                class="mt-4 flex flex-wrap gap-x-2 gap-y-3"
                data-hero-pills
              >
                <!-- Native tags: a dynamic «button» would resolve to the
                   globally registered frappe-ui Button. -->
                <template v-for="entry in phonePills" :key="entry.key">
                  <a
                    v-if="entry.href"
                    :href="entry.href"
                    :class="PILL"
                    :title="entry.title || undefined"
                    :data-action="entry.key"
                  >
                    <span :class="PILL_ICON" aria-hidden="true">
                      <Icon :icon="entry.icon" class="h-5 w-5" />
                    </span>
                    {{ entry.label }}
                  </a>
                  <button
                    v-else
                    type="button"
                    :class="[PILL, entry.enabled ? '' : 'opacity-60']"
                    :title="entry.title || entry.reason || undefined"
                    :data-action="entry.key"
                    :data-shortcut="HERO_KEYS[entry.key]"
                    :aria-keyshortcuts="HERO_KEYS[entry.key]?.toUpperCase()"
                    @click="run(entry)"
                  >
                    <span :class="PILL_ICON" aria-hidden="true">
                      <Icon :icon="entry.icon" class="h-5 w-5" />
                    </span>
                    {{ entry.label }}
                  </button>
                </template>
              </div>
              <div v-else class="mt-4 flex flex-wrap gap-2">
                <template v-for="entry in heroActions" :key="entry.key">
                  <a
                    v-if="entry.href"
                    :href="entry.href"
                    :class="['press', BTN.tonal]"
                    :title="entry.title || undefined"
                    :data-action="entry.key"
                  >
                    <Icon
                      :icon="entry.icon"
                      class="size-5"
                      aria-hidden="true"
                    />
                    {{ entry.label }}</a
                  >
                  <button
                    v-else
                    type="button"
                    :class="[
                      'press',
                      entry.primary ? BTN.filled : BTN.tonal,
                      entry.enabled ? '' : 'opacity-60',
                    ]"
                    :title="entry.title || entry.reason || undefined"
                    :data-action="entry.key"
                    :data-shortcut="HERO_KEYS[entry.key]"
                    :aria-keyshortcuts="HERO_KEYS[entry.key]?.toUpperCase()"
                    @click="run(entry)"
                  >
                    <Icon
                      :icon="entry.icon"
                      class="size-5"
                      aria-hidden="true"
                    />
                    {{ entry.label }}
                  </button>
                </template>
              </div>
            </div>

            <!-- What a worker opens the product for: price and stock. -->
            <dl
              class="grid grid-cols-2 gap-3 large-text:grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] sm:col-span-2 xl:col-span-1 xl:w-64 xl:grid-cols-1"
            >
              <a
                href="#precios"
                class="relative rounded-6 bg-surface-gray-1 px-4 py-3 ring-1 ring-outline-gray-1 hover:bg-surface-gray-2"
              >
                <!-- In the card's corner, so the price line is never wider
                     while it saves. -->
                <Guardando
                  v-if="pricesSaving.includes(defaultPrice?.price_list)"
                  class="absolute right-3 top-3"
                />
                <dt class="text-xs text-ink-gray-6">
                  {{
                    priceListLabel(defaultPrice?.price_list) ||
                    __('Price', null, 'Productos')
                  }}
                </dt>
                <!-- No shop, no shop list: the price is unseen, not missing. -->
                <dd
                  v-if="!hasRate(defaultPrice) && data.stock.unassigned"
                  class="mt-0.5 text-base font-semibold text-ink-gray-8"
                  data-price-unassigned
                >
                  No lo ves
                </dd>
                <dd
                  v-else
                  class="mt-0.5 text-2xl font-semibold tabular-nums text-ink-gray-9"
                  :class="hasRate(defaultPrice) ? '' : 'text-ink-gray-5'"
                >
                  {{
                    hasRate(defaultPrice)
                      ? money(defaultPrice.rate, defaultPrice.currency)
                      : __('No price', null, 'Productos')
                  }}
                </dd>
                <dd
                  v-if="hasRate(defaultPrice)"
                  class="text-xs text-ink-gray-6"
                >
                  {{
                    __('per {0}', [
                      unitName(defaultPrice.uom || product.stock_uom),
                    ])
                  }}
                  <template v-if="defaultAge.text">
                    ·
                    {{
                      __('updated {0}', [defaultAge.text.toLocaleLowerCase()])
                    }}</template
                  >
                </dd>
              </a>
              <a
                v-if="isTemplate"
                href="#variantes"
                class="rounded-6 bg-surface-gray-1 px-4 py-3 ring-1 ring-outline-gray-1 hover:bg-surface-gray-2"
              >
                <dt class="text-xs text-ink-gray-6">
                  {{ __('Variants', null, 'Productos') }}
                </dt>
                <dd
                  class="mt-0.5 text-2xl font-semibold tabular-nums text-ink-gray-9"
                >
                  {{ qty(data.variants.count) }}
                </dd>
                <dd class="text-xs text-ink-gray-6">
                  {{ __('Stock and price per variant', null, 'Productos') }}
                </dd>
              </a>
              <a
                v-else
                href="#existencias"
                class="relative rounded-6 bg-surface-gray-1 px-4 py-3 ring-1 ring-outline-gray-1 hover:bg-surface-gray-2"
              >
                <Guardando v-if="stockSaving" class="absolute right-3 top-3" />
                <dt class="text-xs text-ink-gray-6">
                  {{ __('On hand', null, 'Productos') }}
                </dt>
                <template v-if="data.stock.service">
                  <dd class="mt-0.5 text-base font-semibold text-ink-gray-8">
                    {{ __('Service') }}
                  </dd>
                  <dd class="text-xs text-ink-gray-6">
                    {{ __('Carries no stock') }}
                  </dd>
                </template>
                <!-- No store assigned (Mercado scope): the read is empty, which
                   is not «0» nor «agotado»; say what is missing instead. -->
                <template v-else-if="data.stock.unassigned">
                  <dd class="mt-0.5 text-base font-semibold text-ink-gray-8">
                    {{ __('You do not see it', null, 'Productos') }}
                  </dd>
                  <dd class="text-xs text-ink-gray-6" data-stock-unassigned>
                    {{ __('Ask your manager to assign you a store') }}
                  </dd>
                </template>
                <template v-else-if="data.stock.readable">
                  <dd
                    class="mt-0.5 text-2xl font-semibold tabular-nums"
                    :class="
                      data.stock.total > 0
                        ? 'text-ink-gray-9'
                        : 'text-ink-red-7'
                    "
                  >
                    {{ qty(data.stock.total) }}
                    <span class="text-sm font-medium text-ink-gray-6">{{
                      unitName(product.stock_uom)
                    }}</span>
                  </dd>
                  <dd class="text-xs text-ink-gray-6">
                    {{
                      data.stock.total > 0
                        ? __('in {0} store(s)', [storesWithStock])
                        : __('Sold out in your stores')
                    }}
                  </dd>
                </template>
                <dd v-else class="mt-0.5 text-sm text-ink-gray-6">—</dd>
              </a>
              <ProductPlaces
                v-if="places.length"
                :places="places"
                :unit="unitName(product.stock_uom)"
                :bin-href="scannerWorker ? binUrl : null"
                :assign-href="scannerWorker ? assignUrl : null"
              />
            </dl>
          </header>

          <div
            v-if="unit.mismatch"
            role="status"
            class="mt-4 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-7"
          >
            {{
              __(
                'This link is for the price per {0}. Here prices change per {1} only; the price per {0} is set by whoever maintains prices.',
                [unitName(unit.requested), unitName(unit.stock)],
              )
            }}
            <span class="mt-2 flex flex-wrap gap-2">
              <Button
                v-if="action('price')?.enabled"
                :label="__('Change the price per {0}', [unitName(unit.stock)])"
                @click="openPrice"
              />
              <Button
                :label="
                  __('Ask for the price per {0}', [unitName(unit.requested)])
                "
                @click="askUnitPrice"
              />
            </span>
          </div>
          <div
            v-if="notice"
            role="status"
            class="mt-4 rounded-6 bg-surface-green-1 p-3 text-sm text-ink-green-8"
          >
            {{ notice.text }}
            <Button
              v-if="notice.action"
              class="ml-1"
              :label="notice.action.label"
              data-notice-action
              @click="notice.action.run()"
            />
            <RouterLink
              v-if="notice.to"
              :to="notice.to"
              class="ml-1 underline"
              >{{ notice.link }}</RouterLink
            >
            <Button
              v-if="listBack"
              class="ml-2"
              :label="__('Back to the list')"
              @click="router.push(listBack)"
            />
          </div>
          <div
            v-if="problem"
            role="alert"
            class="mt-4 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
          >
            <strong>{{ problem.title }}.</strong> {{ problem.detail }}
            <Button
              class="ml-2"
              :label="__('Retry', null, 'Productos')"
              @click="load"
            />
          </div>

          <div
            class="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-5"
          >
            <!-- ── main column ─────────────────────────────────────────── -->
            <div class="min-w-0 space-y-4 lg:space-y-5">
              <VariantGrid
                v-if="isTemplate"
                ref="variantGrid"
                :item="product.name"
                :count="data.variants.count"
                :attributes="data.variants.attributes"
                :initial-search="variantSearch"
                :list="variantListPath"
              />
              <section
                id="precios"
                class="scroll-mt-4 rounded-7 border border-outline-gray-2 bg-surface-base"
              >
                <!-- The title keeps its width; a long action («Pedir cambio de
                     precio» at 305 px) goes under it instead of squeezing it. -->
                <header
                  class="flex flex-wrap items-center gap-2 border-b border-outline-gray-1 px-4 py-3"
                >
                  <h2
                    class="shrink-0 grow text-base font-semibold text-ink-gray-9"
                  >
                    {{ __('Price lists') }}
                    <span
                      v-if="data.prices.rows.length"
                      class="ml-1 text-sm font-normal text-ink-gray-5"
                      >{{ data.prices.rows.length }}</span
                    >
                  </h2>
                  <Button
                    v-if="action('price')"
                    class="min-h-11 sm:min-h-7"
                    variant="ghost"
                    :label="action('price').label"
                    @click="run(action('price'))"
                  >
                    <template #prefix>
                      <span class="lucide-pencil h-4 w-4" aria-hidden="true" />
                    </template>
                  </Button>
                </header>
                <p
                  v-if="data.prices.setup"
                  class="mx-4 mt-3 rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-7"
                >
                  {{ data.prices.setup.reason }}
                </p>
                <p
                  v-if="!data.prices.readable"
                  class="px-4 py-4 text-sm text-ink-gray-6"
                >
                  {{
                    __('You cannot see prices. Ask your manager for access.')
                  }}
                </p>
                <p
                  v-else-if="data.prices.reason"
                  class="px-4 py-4 text-sm text-ink-gray-6"
                >
                  {{ plain(data.prices.reason) }}
                </p>
                <div
                  v-else-if="!data.prices.rows.length"
                  class="flex flex-wrap items-center gap-3 px-4 py-4 text-sm text-ink-gray-6"
                >
                  <LucideTag
                    class="h-5 w-5 text-ink-gray-4"
                    aria-hidden="true"
                  />
                  <span class="flex-1">{{
                    __('No price list sells this product yet.')
                  }}</span>
                </div>
                <ProductPrices
                  v-else
                  :rows="data.prices.rows"
                  :today="boot?.today || ''"
                  :saving="pricesSaving"
                />
              </section>

              <PhotoGallery
                ref="gallery"
                :photos="photos"
                :item="product.name"
                :title="product.item_name || product.name"
              />
              <section
                v-if="!isTemplate"
                id="existencias"
                class="scroll-mt-4 rounded-7 border border-outline-gray-2 bg-surface-base"
              >
                <!-- «Mínimos por tienda» (Shell SPEC §6 DD9) when the record
                   brings them: each store's row also holds its minimum. -->
                <header
                  class="flex flex-wrap items-start gap-2 border-b border-outline-gray-1 px-4 py-3"
                >
                  <h2
                    class="min-w-0 flex-1 text-base font-semibold text-ink-gray-9"
                  >
                    {{
                      minimos
                        ? __('Minimums by store', null, 'Productos')
                        : __('Stock by store')
                    }}
                  </h2>
                  <span
                    v-if="
                      data.stock.readable &&
                      !data.stock.service &&
                      !data.stock.unassigned
                    "
                    class="text-sm tabular-nums text-ink-gray-6"
                    >{{
                      __('Total {0} {1}', [
                        qty(data.stock.total),
                        unitName(product.stock_uom),
                      ])
                    }}</span
                  >
                </header>
                <div
                  v-if="data.stock.service"
                  class="m-4 flex items-start gap-3 rounded-6 border border-outline-gray-2 bg-surface-gray-1 p-3 text-sm text-ink-gray-7"
                >
                  <LucideBriefcase
                    class="mt-0.5 h-5 w-5 shrink-0 text-ink-gray-5"
                    aria-hidden="true"
                  />
                  <span>{{
                    __(
                      'Service item: it carries no stock. It is sold without counting or filing it.',
                    )
                  }}</span>
                </div>
                <!-- Without the stock read, the sentence says why; the
                   minimums still list below it, so who keeps the catalog
                   can change or clear one. -->
                <p
                  v-else-if="!data.stock.readable"
                  class="px-4 py-4 text-sm text-ink-gray-6"
                  data-stock-unreadable
                >
                  {{ __('You cannot see stock. Ask your manager for access.') }}
                </p>
                <p
                  v-else-if="data.stock.unassigned"
                  class="px-4 py-4 text-sm text-ink-gray-6"
                  data-stock-unassigned
                >
                  {{
                    __(
                      'You have no store assigned, so you do not see its stock. Ask your manager to assign you one.',
                    )
                  }}
                </p>
                <div
                  v-if="stockSeen && !loudStores.length"
                  class="m-4 flex flex-wrap items-center gap-3 rounded-6 border border-dashed border-outline-gray-3 p-3 text-sm text-ink-gray-7"
                >
                  <span
                    class="lucide-package-open h-5 w-5 shrink-0 text-ink-gray-5"
                    aria-hidden="true"
                  />
                  <span
                    v-if="minimos && !storeRows.length"
                    class="min-w-0 flex-1"
                    data-minimos-empty
                    >{{
                      __('No stores in sight for this item.', null, 'Productos')
                    }}</span
                  >
                  <span v-else class="min-w-0 flex-1">{{
                    __(
                      'None in your stores yet. It appears here when it is received, counted or moved in.',
                    )
                  }}</span>
                  <Button
                    v-if="action('purchase')?.enabled"
                    class="min-h-11 sm:min-h-7"
                    :label="__('Order it')"
                    @click="run(action('purchase'))"
                  />
                </div>
                <ul
                  v-if="listedStores.length && (stockSeen || minimos)"
                  class="divide-y divide-outline-gray-1"
                >
                  <li
                    v-for="row in listedStores"
                    :key="row.warehouse"
                    class="flex flex-wrap items-start gap-3 px-4 py-3"
                    :data-minimos-store="
                      row.minimum ? row.warehouse : undefined
                    "
                  >
                    <!-- A store still saving its minimum or aviso: the spinner
                         takes the icon's place, so no line wraps anew. -->
                    <Guardando
                      v-if="isSaving(`tienda:${row.warehouse}`)"
                      class="mt-0.5"
                    />
                    <span
                      v-else
                      class="lucide-store mt-0.5 h-4 w-4 shrink-0 text-ink-gray-5"
                      aria-hidden="true"
                    />
                    <span class="min-w-0 flex-1">
                      <!-- The store and its minimum open that store's minimum:
                         to change it, or to read who sets it. -->
                      <button
                        v-if="row.minimum"
                        type="button"
                        class="-mx-1 block min-h-11 w-[calc(100%+8px)] rounded-5 px-1 text-left hover:bg-surface-gray-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link sm:min-h-0"
                        aria-haspopup="dialog"
                        data-minimos-open
                        @click="openMinimum(row.warehouse)"
                      >
                        <span class="block font-medium text-ink-gray-9">{{
                          row.label
                        }}</span>
                        <span
                          class="block text-sm tabular-nums text-ink-gray-7"
                          data-minimos-line
                          >{{ minimumLine(row.minimum) }}</span
                        >
                      </button>
                      <span v-else class="block font-medium text-ink-gray-9">{{
                        row.label
                      }}</span>
                      <template v-if="row.minimum">
                        <!-- What the minimum is compared with, when it is not
                           what is on hand. -->
                        <span
                          v-if="row.projection"
                          class="block text-xs tabular-nums text-ink-gray-6"
                          data-minimos-projection
                          >{{ row.projection }}</span
                        >
                        <!-- The store's other ERPNext rules, read only. -->
                        <span
                          v-if="row.otherRules"
                          class="block text-sm text-ink-gray-6"
                          data-minimos-other-rules
                          >{{ row.otherRules }}</span
                        >
                      </template>
                      <!-- A store with no stock of it yet shows only its minimum. -->
                      <template v-if="row.stocked">
                        <span class="block text-sm text-ink-gray-6">
                          {{
                            [
                              __('Reserved {0}', [qty(row.reserved_qty)]),
                              __('Projected {0}', [qty(row.projected_qty)]),
                              !row.minimum &&
                                row.reorder_level !== null &&
                                __('Minimum {0}', [qty(row.reorder_level)]),
                            ]
                              .filter(Boolean)
                              .join(' · ')
                          }}
                        </span>
                        <span
                          v-if="row.cajones.length"
                          class="mt-1 flex flex-wrap gap-1"
                        >
                          <component
                            :is="scannerWorker ? 'a' : 'span'"
                            v-for="cajon in row.cajones"
                            :key="cajon.ubicacion"
                            :href="
                              scannerWorker
                                ? binUrl(cajon.ubicacion)
                                : undefined
                            "
                            :title="
                              cajon.qty === null || cajon.qty === undefined
                                ? __(
                                    'Not counted in this bin',
                                    null,
                                    'Productos',
                                  )
                                : __(
                                    '{0} in this bin',
                                    [qty(cajon.qty)],
                                    'Productos',
                                  )
                            "
                            class="inline-block max-w-full rounded-5 bg-surface-gray-2 px-2 py-0.5 text-xs leading-5 text-ink-gray-8"
                            :class="
                              scannerWorker ? 'hover:bg-surface-gray-3' : ''
                            "
                            data-store-bin
                            ><span
                              class="lucide-inbox mr-1 inline-block h-3.5 w-3.5 align-[-3px]"
                              aria-hidden="true"
                            /><span
                              v-if="binTrail(cajon)"
                              class="text-ink-gray-6"
                              >{{ `${binTrail(cajon)} › ` }}</span
                            >{{ cajon.label || cajon.ubicacion
                            }}<span class="ml-1 tabular-nums text-ink-gray-6"
                              >·
                              {{
                                cajon.qty === null || cajon.qty === undefined
                                  ? __('not counted', null, 'Productos')
                                  : qty(cajon.qty)
                              }}</span
                            ></component
                          >
                        </span>
                        <span
                          v-else-if="data.inventory?.scanner"
                          class="block text-sm text-ink-amber-7"
                          >{{ __('Not filed in a bin here') }}</span
                        >
                        <span
                          class="block text-sm"
                          :class="
                            row.last_counted
                              ? 'text-ink-gray-6'
                              : 'text-ink-amber-7'
                          "
                          >{{
                            lastCountedLabel(row.last_counted, boot?.today)
                          }}</span
                        >
                        <span
                          v-for="pending in row.counts_pending"
                          :key="pending.task"
                          class="block text-sm text-ink-blue-7"
                          >{{
                            pending.assigned_date
                              ? __('Count asked of {0} · {1}', [
                                  pending.assigned_to,
                                  countDay(pending.assigned_date),
                                ])
                              : __('Count asked of {0}', [pending.assigned_to])
                          }}</span
                        >
                        <!-- A workshop WIP warehouse says whose each unit is
                           («Piezas en el taller»): the orders that hold
                           them, each a tap to its order, and the units no
                           order holds with their one-tap fixes. -->
                        <span
                          v-if="row.wip"
                          class="mt-1 block space-y-1"
                          data-producto-wip
                        >
                          <template
                            v-for="(line, i) in wipRowLines(row.wip)"
                            :key="i"
                          >
                            <a
                              v-if="line.kind === 'hold' && holdHref(line.hold)"
                              :href="holdHref(line.hold)"
                              class="block text-sm text-ink-gray-7 hover:underline"
                              data-producto-wip-orden
                              >{{ line.text
                              }}<span
                                v-if="line.hold.pending_confirm"
                                class="text-ink-amber-7"
                              >
                                · por confirmar</span
                              ></a
                            >
                            <span
                              v-else-if="line.kind === 'hold'"
                              class="block text-sm text-ink-gray-7"
                              data-producto-wip-orden
                              >{{ line.text }}</span
                            >
                            <span
                              v-else-if="line.kind === 'orphan'"
                              class="flex flex-wrap items-center gap-2"
                              data-producto-wip-huerfana
                            >
                              <StatusChip :label="line.text" tone="warning" />
                              <span
                                v-if="line.since || line.entered"
                                class="text-sm text-ink-gray-6"
                                >{{
                                  [line.since, line.entered]
                                    .filter(Boolean)
                                    .join(' · ')
                                }}</span
                              >
                              <Button
                                v-if="row.wip.can?.link"
                                class="min-h-11 sm:min-h-7"
                                label="Ligar a orden"
                                data-producto-wip-ligar
                                @click="wipFix(row, 'ligar')"
                              />
                              <Button
                                v-if="row.wip.can?.bin"
                                class="min-h-11 sm:min-h-7"
                                label="A la tienda"
                                data-producto-wip-tienda
                                @click="wipFix(row, 'cajon')"
                              />
                            </span>
                            <span
                              v-else
                              class="block text-sm text-ink-amber-7"
                              >{{ line.text }}</span
                            >
                          </template>
                        </span>
                      </template>
                      <!-- One row of actions: the minimum's, then the stock's. -->
                      <span
                        v-if="row.actions.length || stockActions(row)"
                        class="mt-2 flex flex-wrap gap-2"
                      >
                        <Button
                          v-if="row.actions.includes('reorder')"
                          class="min-h-11 sm:min-h-7"
                          :aria-label="`${__('Reorder', null, 'Productos')} · ${row.label}`"
                          data-minimos-reorder
                          @click="reorderStore(row.minimum)"
                        >
                          <template #prefix>
                            <span
                              class="lucide-shopping-cart size-4"
                              aria-hidden="true"
                            />
                          </template>
                          {{ __('Reorder', null, 'Productos') }}
                        </Button>
                        <Button
                          v-if="row.actions.includes('watch')"
                          class="min-h-11 sm:min-h-7"
                          :aria-label="`${__('Alert me', null, 'Productos')} · ${row.label}`"
                          data-minimos-watch-on
                          @click="watchStore(row.minimum)"
                        >
                          <template #prefix>
                            <span
                              class="lucide-bell size-4"
                              aria-hidden="true"
                            />
                          </template>
                          {{ __('Alert me', null, 'Productos') }}
                        </Button>
                        <Button
                          v-if="row.actions.includes('unwatch')"
                          class="min-h-11 sm:min-h-7"
                          :aria-label="`${__('Remove alert', null, 'Productos')} · ${row.label}`"
                          data-minimos-watch-off
                          @click="unwatchStore(row.minimum)"
                        >
                          {{ __('Remove alert', null, 'Productos') }}
                        </Button>
                        <Button
                          v-if="row.actions.includes('set')"
                          class="min-h-11 sm:min-h-7"
                          :aria-label="`${__('Set minimum', null, 'Productos')} · ${row.label}`"
                          aria-haspopup="dialog"
                          data-minimos-set
                          @click="openMinimum(row.warehouse)"
                        >
                          {{ __('Set minimum', null, 'Productos') }}
                        </Button>
                        <template v-if="stockActions(row)">
                          <template
                            v-if="
                              data.inventory.scanner &&
                              data.inventory.scanner_user
                            "
                          >
                            <a
                              :href="countNowUrl(row)"
                              class="inline-flex min-h-11 items-center rounded-5 bg-surface-gray-2 px-3 text-sm text-ink-gray-8 hover:bg-surface-gray-3 sm:min-h-7"
                              >{{ __('Count now') }}</a
                            >
                            <a
                              v-if="row.cajones.length"
                              :href="moveUrl(row)"
                              class="inline-flex min-h-11 items-center rounded-5 bg-surface-gray-2 px-3 text-sm text-ink-gray-8 hover:bg-surface-gray-3 sm:min-h-7"
                              >{{ __('Move to another bin') }}</a
                            >
                            <a
                              v-else
                              :href="assignUrl(row)"
                              class="inline-flex min-h-11 items-center rounded-5 bg-surface-gray-2 px-3 text-sm text-ink-gray-8 hover:bg-surface-gray-3 sm:min-h-7"
                              >{{ __('Assign bin') }}</a
                            >
                          </template>
                          <Button
                            v-if="data.inventory.scanner"
                            class="min-h-11 sm:min-h-7"
                            :label="
                              row.can_request_count
                                ? __('Ask for a count')
                                : __('Ask the manager for a count')
                            "
                            @click="askCount(row)"
                          />
                          <!-- «Ajustar existencia» (D4): a draft Ajuste for this store. -->
                          <Button
                            v-if="data.inventory.stock_adjust"
                            class="min-h-11 sm:min-h-7"
                            label="Ajustar"
                            data-producto-ajustar
                            @click="askAdjust(row)"
                          />
                          <!-- «Registrar merma» on this store's pieces. -->
                          <Button
                            v-if="mermaAction?.enabled && mermaPieces(row) > 0"
                            class="min-h-11 sm:min-h-7"
                            label="Merma"
                            :title="MERMA_HINT"
                            data-producto-merma
                            @click="openMerma(row)"
                          />
                        </template>
                      </span>
                      <span
                        v-if="row.negative"
                        role="note"
                        class="mt-2 block space-y-1 rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-8"
                      >
                        <span class="block font-medium">{{
                          __(
                            'The system says {0} here: more left than was recorded coming in.',
                            [qty(row.actual_qty)],
                          )
                        }}</span>
                        <span class="block">{{
                          __(
                            'Usually goods arrived without their receipt, or were sold from another store. The latest outgoing movements:',
                          )
                        }}</span>
                        <span
                          v-for="out in row.explain?.outs || []"
                          :key="`${out.voucher_no}:${out.posting_time}`"
                          class="block text-ink-gray-8"
                          >{{
                            __('{0} {1} · {2} · {3} → {4}', [
                              out.voucher_type,
                              out.voucher_no,
                              out.posting_date,
                              qty(out.actual_qty),
                              qty(out.qty_after_transaction),
                            ])
                          }}</span
                        >
                        <span
                          v-if="row.explain?.fix === 'receive'"
                          class="block"
                        >
                          {{
                            __(
                              '{0} are on order for this store: receiving them fixes it.',
                              [qty(row.explain.incoming)],
                            )
                          }}
                          <RouterLink
                            :to="{
                              name: 'Compras',
                              query: { segment: 'por-recibir' },
                            }"
                            class="underline"
                            >{{ __('Purchases to receive') }}</RouterLink
                          >
                        </span>
                        <span v-else class="block">{{
                          __(
                            'Fastest fix: count it. The difference is reviewed and adjusted with a stock reconciliation.',
                          )
                        }}</span>
                        <span v-if="data.inventory?.stock_adjust" class="block">
                          {{
                            __('If it is already counted, you may adjust it:')
                          }}
                          <button
                            type="button"
                            class="underline"
                            data-producto-ajuste
                            @click="askAdjust(row)"
                          >
                            Ajustar existencia
                          </button>
                        </span>
                        <span v-else class="block text-ink-gray-7">{{
                          __(
                            'Setting the stock directly needs the Stock Reconciliation permission (stock manager); counting it does not.',
                          )
                        }}</span>
                      </span>
                    </span>
                    <span class="flex flex-col items-end gap-1">
                      <span
                        v-if="row.stocked"
                        class="text-right text-lg font-semibold tabular-nums"
                        :class="
                          row.actual_qty > 0
                            ? 'text-ink-gray-9'
                            : 'text-ink-red-7'
                        "
                      >
                        {{ qty(row.actual_qty) }}
                        <span class="text-xs font-normal text-ink-gray-6">{{
                          unitName(product.stock_uom)
                        }}</span>
                      </span>
                      <!-- Pieces on their way out: the figure is what will
                         be left, until Doco answers. -->
                      <span
                        v-if="isSaving(`existencia:${row.warehouse}`)"
                        class="text-xs text-ink-gray-6"
                        data-registrando
                        >{{ __('Registering…') }}</span
                      >
                      <!-- The store against its minimum, and the worker's own
                         watch there: words, colour only adds to them. -->
                      <template v-else-if="row.minimum">
                        <Badge
                          v-if="row.chip"
                          :theme="row.chip.theme"
                          :label="row.chip.label"
                          :data-minimos-state="row.chip.key"
                        />
                        <Badge
                          v-if="row.watchChip"
                          :theme="row.watchChip.theme"
                          :label="row.watchChip.label"
                          :data-minimos-watch="row.watchChip.key"
                        />
                      </template>
                      <template v-else>
                        <Badge
                          v-if="row.state === 'faltan'"
                          theme="red"
                          :label="__('Out of stock', null, 'Productos')"
                        />
                        <Badge
                          v-else-if="row.state === 'bajo'"
                          theme="orange"
                          :label="__('Below minimum', null, 'Productos')"
                        />
                      </template>
                    </span>
                  </li>
                </ul>
                <!-- Stores with nothing to read or do but set a minimum fold
                   into one line, so the stores that hold it stay in sight. -->
                <button
                  v-if="quietStores.length"
                  type="button"
                  class="press flex min-h-11 w-full items-center gap-2 border-t border-outline-gray-1 px-4 text-left text-sm text-ink-gray-7 hover:bg-surface-gray-1"
                  :aria-expanded="quietOpen ? 'true' : 'false'"
                  data-quiet-stores
                  @click="quietOpen = !quietOpen"
                >
                  <span
                    class="lucide-chevron-right size-4 shrink-0 transition-transform motion-reduce:transition-none"
                    :class="quietOpen ? 'rotate-90' : ''"
                    aria-hidden="true"
                  />
                  {{
                    quietOpen
                      ? __(
                          'Hide the stores with no stock or minimum',
                          null,
                          'Productos',
                        )
                      : quietStores.length === 1
                        ? __(
                            '1 store with no stock or minimum',
                            null,
                            'Productos',
                          )
                        : __(
                            '{0} stores with no stock or minimum',
                            [quietStores.length],
                            'Productos',
                          )
                  }}
                </button>
                <p
                  v-if="data.stock.hidden"
                  class="border-t border-outline-gray-1 px-4 py-2 text-sm text-ink-gray-6"
                >
                  {{
                    __(
                      '{0} more store(s) have this product but are outside your access.',
                      [data.stock.hidden],
                    )
                  }}
                </p>
                <p
                  v-if="
                    !data.stock.service &&
                    data.inventory?.scanner &&
                    !data.inventory.scanner_user
                  "
                  class="border-t border-outline-gray-1 px-4 py-2 text-sm text-ink-gray-6"
                >
                  {{
                    __(
                      'Counting, filing and moving happen in Escáner, which needs the scanner user role. Ask your manager for it.',
                    )
                  }}
                  <Button
                    class="ml-1"
                    :label="__('Copy access request')"
                    @click="copyScannerRequest"
                  />
                </p>
              </section>

              <ProductInsights
                v-if="!isTemplate && data.insights?.readable"
                :insights="data.insights"
                :stock="data.stock.rows || []"
                :reorder="minimos ? reorderStores : []"
                :purchase="action('purchase')"
                :currency="defaultPrice?.currency || tenantCurrency()"
                @reorder="reorder"
              />

              <section
                v-if="!isTemplate"
                id="movimientos"
                class="scroll-mt-4 rounded-7 border border-outline-gray-2 bg-surface-base"
              >
                <header
                  class="flex items-center gap-2 border-b border-outline-gray-1 px-4 py-3"
                >
                  <h2 class="flex-1 text-base font-semibold text-ink-gray-9">
                    {{ __('Recent stock movements') }}
                  </h2>
                </header>
                <p
                  v-if="!data.ledger.rows.length"
                  class="flex items-start gap-3 px-4 py-4 text-sm text-ink-gray-6"
                >
                  <LucideRepeat
                    class="mt-0.5 h-4 w-4 shrink-0 text-ink-gray-4"
                    aria-hidden="true"
                  />
                  {{
                    !data.ledger.readable
                      ? __('You cannot see stock movements.')
                      : data.stock.unassigned
                        ? __(
                            "You see no store's movements: ask your manager to assign you a store.",
                          )
                        : data.stock.service
                          ? __('A service has no stock movements.')
                          : __(
                              'No stock movements yet: sales, purchases, transfers and adjustments appear here.',
                            )
                  }}
                </p>
                <template v-else>
                  <!-- The newest five in the kardex's words (who, verb, signed
                     quantity, balance); «Ver todo» opens the kardex on this product. -->
                  <ul
                    class="divide-y divide-outline-gray-1"
                    data-producto-movements
                  >
                    <li
                      v-for="row in data.ledger.rows.slice(0, LEDGER_PREVIEW)"
                      :key="row.id || row.voucher_no + row.warehouse"
                    >
                      <MovementRow
                        :row="row"
                        :show-item="false"
                        :show-store="(data.stock.rows || []).length > 1"
                        :when="movementWhen(row)"
                      />
                    </li>
                  </ul>
                  <RouterLink
                    :to="{
                      name: 'InventarioMovimientos',
                      query: { articulo: product.name },
                    }"
                    class="flex min-h-12 items-center justify-center border-t border-outline-gray-1 px-4 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-1"
                    data-producto-movements-all
                    >{{
                      __('See all movements', null, 'Productos')
                    }}</RouterLink
                  >
                </template>
              </section>

              <!-- Who follows up on this product, by when (Shell D8). -->
              <RecordPendientes
                v-if="!isTemplate && product.name"
                class="rounded-7 border border-outline-gray-2 bg-surface-base p-4"
                reference-type="Item"
                :reference-name="product.name"
                :reference-label="product.item_name || product.name"
                :return-label="__('Product', null, 'Productos')"
              />

              <section
                id="historial"
                class="scroll-mt-4 rounded-7 border border-outline-gray-2 bg-surface-base"
              >
                <header
                  class="flex items-center gap-2 border-b border-outline-gray-1 px-4 py-3"
                >
                  <h2 class="flex-1 text-base font-semibold text-ink-gray-9">
                    {{ __('Price changes') }}
                  </h2>
                  <button
                    type="button"
                    class="press inline-flex min-h-11 items-center gap-1.5 rounded-6 px-3 text-sm font-medium text-ink-gray-8 hover:bg-surface-gray-2 sm:min-h-8"
                    title="Lo que costó cada compra y el precio en el tiempo"
                    data-producto-grafica
                    @click="openPriceHistory"
                  >
                    <span
                      class="lucide-chart-spline size-4"
                      aria-hidden="true"
                    />
                    Gráfica
                  </button>
                </header>
                <p
                  v-if="!history.readable"
                  class="px-4 py-4 text-sm text-ink-gray-6"
                >
                  {{ __('Price changes are seen by whoever manages prices.') }}
                </p>
                <p
                  v-else-if="!history.rows.length"
                  class="flex items-start gap-3 px-4 py-4 text-sm text-ink-gray-6"
                >
                  <span
                    class="lucide-history mt-0.5 h-4 w-4 shrink-0 text-ink-gray-4"
                    aria-hidden="true"
                  />
                  {{
                    __(
                      'No price changes recorded. When someone changes a price, it appears here with who and when.',
                    )
                  }}
                </p>
                <ul v-else class="divide-y divide-outline-gray-1">
                  <li
                    v-for="(row, index) in shownHistory"
                    :key="index"
                    class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm"
                  >
                    <span class="min-w-0 flex-1">
                      <span class="block font-medium text-ink-gray-9"
                        >{{ priceListLabel(row.price_list) }}
                        <Badge
                          v-if="row.buying"
                          class="ml-1"
                          theme="gray"
                          :label="__('Cost')"
                        />
                        <Badge
                          v-if="row.first_price"
                          class="ml-1"
                          theme="blue"
                          :label="__('First price')"
                        />
                      </span>
                      <span class="block text-xs text-ink-gray-6"
                        >{{ row.by }} ·
                        <span :title="row.at">{{
                          relativeAge(row.at, boot?.today).text || row.at
                        }}</span>
                        · {{ formatDateTime(row.at) }}</span
                      >
                    </span>
                    <span class="flex items-baseline gap-2 tabular-nums">
                      <span
                        v-if="
                          row.old_rate !== null && row.old_rate !== undefined
                        "
                        class="text-xs text-ink-gray-5 line-through"
                        >{{ money(row.old_rate, row.currency) }}</span
                      >
                      <span
                        v-if="
                          row.new_rate !== null && row.new_rate !== undefined
                        "
                        class="font-semibold text-ink-gray-9"
                        >{{ money(row.new_rate, row.currency) }}</span
                      >
                      <span v-else class="text-ink-red-7">{{
                        __('Removed')
                      }}</span>
                      <span
                        v-if="change(row)"
                        class="text-xs"
                        :class="
                          change(row) > 0
                            ? 'text-ink-green-7'
                            : 'text-ink-red-7'
                        "
                        >{{ change(row) > 0 ? '+' : ''
                        }}{{ change(row) }}%</span
                      >
                    </span>
                  </li>
                </ul>
                <button
                  v-if="history.rows.length > 6"
                  type="button"
                  class="min-h-11 w-full border-t border-outline-gray-1 px-4 py-2 text-left text-sm font-medium text-ink-gray-7 hover:bg-surface-gray-1 sm:min-h-9"
                  @click="historyAll = !historyAll"
                >
                  {{
                    historyAll
                      ? __('See fewer')
                      : __('See all {0} changes', [history.rows.length])
                  }}
                </button>
              </section>

              <!-- Actividad y comentarios: notes for the team, who is on it,
                 tags, shares, emails and every change (crm.api.documentos). -->
              <RecordKit
                v-if="product.name"
                class="rounded-7 border border-outline-gray-2 bg-surface-base"
                :kit="kit"
                :title="product.item_name || product.name"
                :cadena="false"
              />
            </div>

            <!-- ── side panel ─────────────────────────────────────────── -->
            <aside class="min-w-0 space-y-4 lg:space-y-5">
              <section
                v-if="data.cost"
                class="overflow-hidden rounded-7 border border-outline-gray-2 bg-surface-base"
                :aria-label="__('Cost and margin')"
              >
                <header
                  class="flex items-center gap-2 border-b border-outline-gray-1 px-4 py-3"
                >
                  <span
                    class="lucide-lock h-4 w-4 text-ink-gray-5"
                    aria-hidden="true"
                  />
                  <h2 class="flex-1 text-base font-semibold text-ink-gray-9">
                    {{ __('Cost and margin') }}
                  </h2>
                  <span class="text-xs text-ink-gray-5">{{
                    __('managers only')
                  }}</span>
                </header>
                <dl class="grid grid-cols-2 gap-px bg-surface-gray-2">
                  <div
                    v-for="figure in costFigures"
                    :key="figure.label"
                    class="bg-surface-base px-4 py-3"
                  >
                    <dt class="text-xs text-ink-gray-6">{{ figure.label }}</dt>
                    <dd
                      class="mt-0.5 text-lg font-semibold tabular-nums"
                      :class="figure.tone || 'text-ink-gray-9'"
                    >
                      {{ figure.value }}
                    </dd>
                  </div>
                </dl>
                <p v-if="costBasis" class="px-4 py-2 text-xs text-ink-gray-6">
                  {{ costBasis }}
                </p>
              </section>

              <section
                class="rounded-7 border border-outline-gray-2 bg-surface-base"
              >
                <header
                  class="flex items-center gap-2 border-b border-outline-gray-1 px-4 py-3"
                >
                  <h2 class="flex-1 text-base font-semibold text-ink-gray-9">
                    {{ __('Description', null, 'Productos') }}
                  </h2>
                  <Button
                    v-if="action('edit')"
                    variant="ghost"
                    class="min-h-11 sm:min-h-7"
                    :label="
                      action('edit').enabled ? __('Edit') : action('edit').label
                    "
                    @click="run(action('edit'))"
                  />
                </header>
                <p
                  v-if="product.description"
                  class="whitespace-pre-line break-words px-4 py-3 text-sm leading-relaxed text-ink-gray-8"
                >
                  {{ product.description }}
                </p>
                <p v-else class="px-4 py-3 text-sm text-ink-gray-6">
                  {{
                    action('edit')?.enabled
                      ? __(
                          'No description yet. Add what the customer asks about: model, compatibility, what it includes.',
                        )
                      : __('No description yet.')
                  }}
                </p>
              </section>

              <section
                class="rounded-7 border border-outline-gray-2 bg-surface-base"
              >
                <header
                  class="flex items-center gap-2 border-b border-outline-gray-1 px-4 py-3"
                >
                  <h2 class="flex-1 text-base font-semibold text-ink-gray-9">
                    {{ __('Barcodes') }}
                    <span
                      v-if="product.barcodes?.length"
                      class="ml-1 text-sm font-normal text-ink-gray-5"
                      >{{ product.barcodes.length }}</span
                    >
                  </h2>
                  <Button
                    v-if="action('edit')?.enabled"
                    variant="ghost"
                    class="min-h-11 sm:min-h-7"
                    :label="product.barcodes?.length ? __('Edit') : __('Add')"
                    @click="run(action('edit'))"
                  />
                </header>
                <ul
                  v-if="product.barcodes?.length"
                  class="divide-y divide-outline-gray-1"
                >
                  <li
                    v-for="code in product.barcodes"
                    :key="code.barcode"
                    class="flex items-center gap-2 px-4 py-2 text-sm"
                  >
                    <LucideHash
                      class="h-4 w-4 text-ink-gray-5"
                      aria-hidden="true"
                    />
                    <span
                      class="min-w-0 flex-1 truncate font-mono text-ink-gray-9"
                      >{{ code.barcode }}</span
                    >
                    <span
                      v-if="code.barcode_type"
                      class="text-xs text-ink-gray-5"
                      >{{ code.barcode_type }}</span
                    >
                  </li>
                </ul>
                <p v-else class="px-4 py-3 text-sm text-ink-gray-6">
                  {{
                    action('edit')?.enabled
                      ? __(
                          'No barcodes yet. Add one so the scanner and the POS find it.',
                        )
                      : __('No barcodes yet.')
                  }}
                </p>
              </section>

              <section
                class="rounded-7 border border-outline-gray-2 bg-surface-base"
              >
                <header class="border-b border-outline-gray-1 px-4 py-3">
                  <h2 class="text-base font-semibold text-ink-gray-9">
                    {{ __('Details') }}
                  </h2>
                </header>
                <dl class="divide-y divide-outline-gray-1 text-sm">
                  <div
                    v-for="fact in facts"
                    :key="fact.label"
                    class="flex gap-3 px-4 py-2"
                  >
                    <dt class="w-28 shrink-0 text-ink-gray-6">
                      {{ fact.label }}
                    </dt>
                    <dd class="min-w-0 flex-1 break-words text-ink-gray-9">
                      {{ fact.value }}
                    </dd>
                  </div>
                </dl>
                <!-- Every setting of the product in words (SHELL-D6, DD13). -->
                <RouterLink
                  :to="{
                    name: 'ProductoAjustes',
                    params: { item: props.item },
                  }"
                  class="flex min-h-12 items-center gap-3 border-t border-outline-gray-1 px-4 py-2 text-sm font-medium text-ink-gray-9 hover:bg-surface-gray-2"
                  data-producto-ajustes
                >
                  <span
                    class="lucide-sliders-horizontal size-4 flex-none text-ink-gray-6"
                    aria-hidden="true"
                  />
                  <span class="min-w-0 flex-1">{{ __('All settings') }}</span>
                  <span
                    class="lucide-chevron-right size-4 flex-none text-ink-gray-5"
                    aria-hidden="true"
                  />
                </RouterLink>
              </section>

              <section
                v-if="data.units"
                id="unidades"
                class="scroll-mt-4 rounded-7 border border-outline-gray-2 bg-surface-base"
              >
                <header
                  class="flex items-center gap-2 border-b border-outline-gray-1 px-4 py-3"
                >
                  <h2 class="flex-1 text-base font-semibold text-ink-gray-9">
                    {{
                      data.units.serials
                        ? __('Serial numbers on hand', null, 'Productos')
                        : __('Batches on hand', null, 'Productos')
                    }}
                  </h2>
                  <span class="text-sm tabular-nums text-ink-gray-6">{{
                    qty(unitList.length)
                  }}</span>
                </header>
                <p
                  v-if="!unitReadable"
                  class="px-4 py-3 text-sm text-ink-gray-6"
                >
                  {{
                    __(
                      'You cannot see serial numbers or batches.',
                      null,
                      'Productos',
                    )
                  }}
                </p>
                <p
                  v-else-if="!unitList.length"
                  class="px-4 py-3 text-sm text-ink-gray-6"
                >
                  {{ __('Nothing on hand in your stores.', null, 'Productos') }}
                </p>
                <ul v-else class="divide-y divide-outline-gray-1 text-sm">
                  <li
                    v-for="row in visibleRows(unitList, unitsAll, 8)"
                    :key="`${row.serial || row.batch}|${row.warehouse}`"
                    class="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2"
                  >
                    <span
                      class="min-w-0 flex-1 truncate font-mono text-ink-gray-9"
                      >{{ row.serial || row.batch }}</span
                    >
                    <span v-if="row.batch" class="tabular-nums text-ink-gray-7"
                      >{{ qty(row.qty) }}
                      {{ unitName(product.stock_uom) }}</span
                    >
                    <span
                      v-if="row.expiry"
                      class="text-xs"
                      :class="
                        row.expired
                          ? 'font-medium text-ink-red-7'
                          : 'text-ink-gray-6'
                      "
                      >{{
                        row.expired
                          ? __('Expired {0}', [row.expiry], 'Productos')
                          : __('Expires {0}', [row.expiry], 'Productos')
                      }}</span
                    >
                    <span class="w-full truncate text-xs text-ink-gray-5">{{
                      storeLabel(row.warehouse)
                    }}</span>
                  </li>
                </ul>
                <div
                  v-if="unitList.length > 8"
                  class="border-t border-outline-gray-1 px-4 py-2"
                >
                  <button
                    type="button"
                    class="min-h-11 text-sm font-medium text-ink-gray-7 hover:text-ink-gray-9 sm:min-h-8"
                    :aria-expanded="unitsAll ? 'true' : 'false'"
                    @click="unitsAll = !unitsAll"
                  >
                    {{
                      unitsAll
                        ? __('Show fewer', null, 'Productos')
                        : __('See all ({0})', [unitList.length], 'Productos')
                    }}
                  </button>
                </div>
              </section>

              <section
                id="compras"
                class="scroll-mt-4 rounded-7 border border-outline-gray-2 bg-surface-base"
              >
                <header
                  class="flex items-center gap-2 border-b border-outline-gray-1 px-4 py-3"
                >
                  <h2 class="flex-1 text-base font-semibold text-ink-gray-9">
                    {{ __('Open purchases') }}
                  </h2>
                  <Button
                    v-if="action('purchase')?.enabled"
                    variant="ghost"
                    class="min-h-11 sm:min-h-7"
                    :label="action('purchase').label"
                    @click="run(action('purchase'))"
                  />
                </header>
                <p
                  v-if="!data.purchases.rows.length"
                  class="px-4 py-3 text-sm text-ink-gray-6"
                >
                  {{
                    data.purchases.readable
                      ? __('No open purchases of this product.')
                      : __('You cannot see purchases.')
                  }}
                </p>
                <ul v-else class="divide-y divide-outline-gray-1">
                  <li v-for="row in data.purchases.rows" :key="row.name">
                    <RouterLink
                      :to="purchaseRecord(row)"
                      class="flex min-h-11 flex-wrap items-start gap-3 px-4 py-2 text-sm hover:bg-surface-gray-1"
                    >
                      <span class="min-w-0 flex-1">
                        <span class="block font-medium">{{
                          row.supplier_name ||
                          (row.doctype === 'Material Request'
                            ? __('Purchase request', null, 'Productos')
                            : row.name)
                        }}</span>
                        <span class="block text-ink-gray-6"
                          >{{ row.name }} ·
                          {{
                            row.schedule_date
                              ? __('Delivery {0}', [row.schedule_date])
                              : row.status
                          }}</span
                        >
                      </span>
                      <span
                        v-if="row.per_received !== undefined"
                        class="tabular-nums text-ink-gray-6"
                        >{{
                          __('{0}% received', [qty(row.per_received)])
                        }}</span
                      >
                    </RouterLink>
                  </li>
                </ul>
              </section>

              <!-- What the business told the assistant about this product (doco
                   memorias_api): the assistant reads it in every turn about it. -->
              <section
                v-if="hasApp('doco')"
                id="memoria"
                class="scroll-mt-4 rounded-7 border border-outline-gray-2 bg-surface-base"
              >
                <header
                  class="flex items-center gap-2 border-b border-outline-gray-1 px-4 py-3"
                >
                  <h2 class="flex-1 text-base font-semibold text-ink-gray-9">
                    {{ __('Memory', null, 'Productos') }}
                  </h2>
                </header>
                <div class="px-4 py-3">
                  <RecordMemoria doctype="Item" :name="props.item" />
                </div>
              </section>

              <section
                id="ventas"
                class="scroll-mt-4 rounded-7 border border-outline-gray-2 bg-surface-base"
              >
                <header
                  class="flex items-center gap-2 border-b border-outline-gray-1 px-4 py-3"
                >
                  <h2 class="flex-1 text-base font-semibold text-ink-gray-9">
                    {{ __('Recent sales') }}
                  </h2>
                </header>
                <p
                  v-if="!data.sales.rows.length"
                  class="px-4 py-3 text-sm text-ink-gray-6"
                >
                  {{
                    data.sales.readable
                      ? __('No sales of this product yet.')
                      : __('You cannot see sales invoices.')
                  }}
                </p>
                <ul v-else class="divide-y divide-outline-gray-1">
                  <li
                    v-for="row in visibleRows(data.sales.rows, salesAll)"
                    :key="row.name"
                  >
                    <component
                      :is="documentTag('Sales Invoice', row.name)"
                      v-bind="documentProps('Sales Invoice', row.name)"
                      class="flex min-h-14 items-start gap-3 px-4 py-2 text-sm"
                      data-producto-sale
                    >
                      <span class="min-w-0 flex-1">
                        <span
                          class="block break-words text-base text-ink-gray-9"
                          >{{
                            row.customer_name ||
                            __('Customer', null, 'Productos')
                          }}</span
                        >
                        <span class="block text-ink-gray-6"
                          >{{ formatDate(row.posting_date)
                          }}<template v-if="row.is_return">
                            · {{ __('Return', null, 'Productos') }}</template
                          ><template v-if="row.is_pos">
                            ·
                            {{
                              __('Point of sale', null, 'Productos')
                            }}</template
                          ></span
                        >
                      </span>
                      <span class="tabular-nums">{{
                        money(row.grand_total, row.currency)
                      }}</span>
                    </component>
                  </li>
                </ul>
                <ShowAll v-model="salesAll" :total="data.sales.rows.length" />
              </section>
            </aside>
          </div>
        </template>
      </div>
    </div>

    <ProductoBar
      v-if="isPhone && data && barActions.length"
      :actions="barActions"
      @run="runBar"
    />

    <LabelDialog
      v-if="data"
      v-model="labelOpen"
      :item="product.name"
      :has-serial="Boolean(product.has_serial_no)"
      :has-batch="Boolean(product.has_batch_no)"
      :sheet-href="data.links?.labels || ''"
      :on-hand="unitList"
    />
    <HistorySheet
      v-if="priceHistoryMounted"
      v-model:open="priceHistoryOpen"
      :item="product.name"
      :list="data?.prices?.default_price_list || ''"
    />
    <PriceDialog
      v-if="data"
      v-model="priceOpen"
      :item="product.name"
      :rows="data.prices.rows"
      :focus="focusList"
      :requested-unit="unit.mismatch ? unit.requested : ''"
      :cost="data.cost || null"
      :history="history.readable ? history.rows : []"
      :send="sendPrice"
      @refresh="load"
      @request="(proposal) => askPrice(proposal)"
    />
    <EditDialog
      v-if="data"
      v-model="editOpen"
      :item="product"
      :send="sendEdit"
      @refresh="load"
      @request="ask('data')"
    />
    <RequestDialog
      v-if="data"
      v-model="request.open"
      :item="product.name"
      :kind="request.kind"
      :reason="request.reason"
      :price-list="request.priceList"
      :proposed-rate="request.proposed"
      :preset-note="request.note"
      @sent="requested"
    />
    <CountDialog
      v-if="data"
      v-model="countOpen"
      :groups="countGroups"
      :store="countStore"
      :send="sendCount"
      @sent="counted"
    />
    <!-- «Ajustar existencia» (Shell D4): loaded on first open. -->
    <AjustarSheet
      v-if="data && ajustarRow"
      v-model:open="ajustarOpen"
      :item="product.name"
      :item-name="product.item_name || product.name"
      :uom="product.stock_uom || ''"
      :row="ajustarRow"
      :restore="ajustarKept"
      @saved="adjusted"
    />
    <!-- «Registrar merma»: loaded on first open. -->
    <MermaSheet
      v-if="data && mermaMounted"
      v-model:open="mermaOpen"
      :item="product.name"
      :item-name="product.item_name || product.name"
      :uom="product.stock_uom || ''"
      :rows="mermaStockRows"
      :store="mermaStore"
      :action="mermaAction"
      :units="data.units || null"
      :serial="Boolean(product.has_serial_no)"
      :lots="Boolean(product.has_batch_no)"
      :send="sendMerma"
      @saved="mermaSaved"
      @refresh="load({ quiet: true })"
    />
    <!-- «Piezas en el taller»: link a unit no order holds, or send it back. -->
    <WipFixSheet
      v-if="wipPiece"
      v-model:open="wipOpen"
      :piece="wipPiece"
      :start="wipMode"
      :can="wipPiece.can"
      @done="wipDone"
    />
    <!-- «Usar en la tienda»: loaded on first open. -->
    <EquipoSheet
      v-if="data && equipoMounted"
      v-model:open="equipoOpen"
      :item="product.name"
      :item-name="product.item_name || product.name"
      :uom="product.stock_uom || ''"
      :rows="data.stock?.rows || []"
      :action="equipoAction"
      :units="data.units || null"
      :serial="Boolean(product.has_serial_no)"
      :lots="Boolean(product.has_batch_no)"
      :send="sendEquipo"
      @saved="equipoSaved"
      @refresh="load({ quiet: true })"
    />
    <!-- «Avísame cuando baje» (Shell D5, DD8): the store's minimum, from
         «Mínimos por tienda»; loaded on first open. -->
    <AvisameSheet
      v-if="data && avisameMounted"
      v-model:open="avisameOpen"
      doctype="Item"
      :name="product.name"
      :title="product.item_name || product.name"
      :warehouses="avisameStores"
      :store="avisameStore"
      :can-set-minimum="minimos && Boolean(reorderInfo?.can_edit)"
      @changed="load()"
      @set-minimum="setMinimum"
    />
    <!-- One store's minimum («Mínimos por tienda», Shell SPEC §6 DD9): the
         editor for who keeps the catalog, else who sets it; loaded on first
         open. -->
    <MinimoSheet
      v-if="data && minimo.mounted && minimoStore"
      v-model:open="minimo.open"
      :item="product.name"
      :store="minimoStore"
      :modified="reorderInfo?.modified || product.modified || ''"
      :can-edit="Boolean(reorderInfo?.can_edit)"
      :request-label="minimumRequestLabel"
      :send="sendMinimum"
      @saved="minimumSaved"
      @refresh="load()"
      @request="askMinimum"
    />
  </div>
</template>
<script setup>
import {
  computed,
  defineAsyncComponent,
  getCurrentInstance,
  h,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Badge, Button, toast } from 'frappe-ui'
import { AppBar, StatusChip } from '@/components/ui'
import RecordIsland from '@/components/documentos/RecordIsland.vue'
import RecordCopy from '@/components/shell/RecordCopy.vue'
import { productOnTheWay } from '@/components/productos/enCamino'
import { loadRecord, recordWritten } from '@/utils/recordPrefetch'
import { useTapWrites } from '@/composables/useTapWrites'
import RecordKit from '@/components/documentos/compras/RecordKit.vue'
import { useRecordKit } from '@/components/documentos/compras/recordKit'
import { recordActionsFor } from '@/documentos/acciones'
import { BTN } from '@/documentos/tools'
import { loadCameraSheet } from '@/components/captura/cameraDoor'
import { useProductPhotos } from '@/composables/useProductPhotos'
import { leaveTo } from '@/composables/leavePage'
import { useFormKeys } from '@/composables/pageKeys'
import { OPEN_LAYER } from '@/composables/shellKeyboard'
import PriceDialog from '@/components/productos/PriceDialog.vue'
import EditDialog from '@/components/productos/EditDialog.vue'
import RequestDialog from '@/components/productos/RequestDialog.vue'
import CountDialog from '@/components/productos/CountDialog.vue'
import VariantGrid from '@/components/productos/VariantGrid.vue'
import PhotoGallery from '@/components/productos/PhotoGallery.vue'
import LabelDialog from '@/components/productos/LabelDialog.vue'
const AjustarSheet = defineAsyncComponent(
  () => import('@/components/productos/AjustarSheet.vue'),
)
const MermaSheet = defineAsyncComponent(
  () => import('@/components/productos/MermaSheet.vue'),
)
const WipFixSheet = defineAsyncComponent(
  () => import('@/components/taller/WipFixSheet.vue'),
)
const EquipoSheet = defineAsyncComponent(
  () => import('@/components/productos/EquipoSheet.vue'),
)
const AvisameSheet = defineAsyncComponent(
  () => import('@/components/documentos/AvisameSheet.vue'),
)
// Precios' history chart: its own chunk, on first open.
const HistorySheet = defineAsyncComponent(
  () => import('@/components/precios/HistorySheet.vue'),
)
const MinimoSheet = defineAsyncComponent(
  () => import('@/components/productos/MinimoSheet.vue'),
)
// Phone: Etiqueta · Conteo · Precios at the thumb (Shell D4e), its own chunk.
const ProductoBar = defineAsyncComponent(
  () => import('@/components/productos/ProductoBar.vue'),
)
import { MERMA_METHOD, mermaDone } from '@/components/productos/merma'
import { mermaRows, wipRowLines } from '@/utils/piezasTaller'
import { tallerOrderHref } from '@/utils/repairOrders'
import { documentRoute } from '@/documentos/registry'
import {
  EQUIPO_HINT,
  EQUIPO_METHOD,
  equipoDone,
} from '@/components/productos/equipo'
import MovementRow from '@/components/inventario/MovementRow.vue'
import ProductInsights from '@/components/productos/ProductInsights.vue'
import Guardando from '@/components/productos/Guardando.vue'
import ProductPrices from '@/components/productos/ProductPrices.vue'
import ProductPlaces from '@/components/productos/ProductPlaces.vue'
import {
  avisameStock,
  conditionInSentence,
  errorText,
  quitarAviso,
} from '@/components/documentos/avisame'
import { formatDate, formatDateTime, unitLabel } from '@/utils/display'
import { hasApp, loadCapabilities } from '@/utils/crmCapabilities'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { priceListLabel } from '@/utils/priceList'
import { createReadGate, hoyLive } from '@/composables/useHoy'
import { shellBoot } from '@/composables/muelleShell'
import { useLiveWatch } from '@/vendor/muelle-shell/live-sync/vue'
import {
  backTarget,
  documentLink,
  countDay,
  escanerDone,
  groupRoute,
  isRootGroup,
  lastCountedLabel,
  loadProductosBoot,
  minimumActions,
  minimumLine,
  minimumState,
  money,
  nothingAsked,
  notifyPriceOpener,
  otherRulesLine,
  outcomeUnknown,
  parseDone,
  photoOf,
  plain,
  priceUnit,
  productPlaces,
  binTrail,
  quietStore,
  problemOf,
  productKind,
  productosApi,
  productosBoot,
  projectionLine,
  purchaseRoute,
  qty,
  relativeAge,
  requestedAction,
  scannerBinUrl,
  scannerItemUrl,
  scannerMoveUrl,
  shellPath,
  stockState,
  toastFailure,
  variantsLabel,
  visibleRows,
  watchChip,
  withoutDone,
} from '@/composables/useProductos'
import Icon from '@/components/Icon.vue'
import LucideImage from '~icons/lucide/image'
import LucideLayers from '~icons/lucide/layers'
import LucideTag from '~icons/lucide/tag'
import LucideBriefcase from '~icons/lucide/briefcase'
import LucideRepeat from '~icons/lucide/repeat'
import LucideHash from '~icons/lucide/hash'
import { tenantCurrency } from '@/utils/tenantFormat'

// The product's pendientes (Shell D8), loaded only when the page shows them.
const RecordPendientes = defineAsyncComponent(
  () => import('@/components/pendientes/RecordPendientes.vue'),
)
// What the business told the assistant about the product (doco), with the page's sections.
// A shell module opens without the router's capability load: ask for it (from the boot).
const RecordMemoria = defineAsyncComponent(
  () => import('@/components/memoria/RecordMemoria.vue'),
)
loadCapabilities()

const props = defineProps({ item: { type: String, required: true } })
const route = useRoute()
const router = useRouter()
const boot = productosBoot
// Opened at the tap of «Guardar producto» or a scan's «Agregar producto»
// while Doco creates it: the typed name over the loading shape, nothing read
// until the real product takes this key's place (components/productos/enCamino.js).
const onTheWay = computed(() => productOnTheWay(props.item))
let standIn = Boolean(onTheWay.value)
const data = ref(null)
const loading = ref(standIn)
const problem = ref(null)
const guard = ref(null)
const notice = ref(null)
const priceOpen = ref(false)
const priceHistoryOpen = ref(false)
const priceHistoryMounted = ref(false)
function openPriceHistory() {
  priceHistoryMounted.value = true
  priceHistoryOpen.value = true
}
const editOpen = ref(false)
const countOpen = ref(false)
const avisameOpen = ref(false)
const avisameMounted = ref(false)
// The store «Avísame…» opens on: the one whose minimum was just set from it.
const avisameStore = ref('')
// «Mínimos por tienda»: the store whose minimum sheet is open (mounted on
// first open; `avisame` when «Poner mínimo» in «Avísame…» opened it), and the
// store whose «Avísame» or «Quitar aviso» is on its way.
const minimo = reactive({
  open: false,
  mounted: false,
  warehouse: '',
  avisame: false,
})
const countStore = ref('')
const focusList = ref('')
const request = reactive({
  open: false,
  kind: 'data',
  reason: '',
  priceList: '',
  proposed: '',
  note: '',
})

const product = computed(() => data.value?.item || {})
// A template carries no stock: its page leads to its variants.
const isTemplate = computed(() => Boolean(data.value?.variants))
const variantGrid = ref(null)
const gallery = ref(null)
const labelOpen = ref(false)
// Serial numbers or batches on hand, with expiry; eight until «See all».
const unitsAll = ref(false)
const unitReadable = computed(() => {
  const units = data.value?.units
  return Boolean((units?.serials || units?.batches)?.readable)
})
const unitList = computed(() => {
  const units = data.value?.units
  return (units?.serials || units?.batches)?.rows || []
})
function binUrl(ubicacion) {
  return scannerBinUrl(ubicacion, recordBack.value)
}
const variantSearch = computed(() =>
  typeof route.query.vq === 'string' ? route.query.vq : '',
)
// A variant opened from the grid comes back to this template (and its list).
const variantListPath = computed(() => {
  const url = new URL(shellPath(route.fullPath), 'https://muelle.invalid')
  url.searchParams.delete('done')
  url.searchParams.delete('accion')
  return `${url.pathname}${url.search}`
})
const templateRoute = computed(() => ({
  name: 'Producto',
  params: { item: product.value.variant_of },
  query: typeof route.query.list === 'string' ? { list: route.query.list } : {},
}))
// Movements: the newest five, «See all movements» opens the kardex.
const LEDGER_PREVIEW = 5
function movementWhen(row) {
  return [formatDate(row.date || row.posting_date), row.time]
    .filter(Boolean)
    .join(' ')
}
// Sales: five rows until «See all».
const salesAll = ref(false)
// Documents open in the shell only; one without a shell page is plain text,
// never a Desk (`/app/`) link (Shell SPEC §1.5).
function documentTag(doctype, name) {
  return documentLink(doctype, name)?.to ? 'RouterLink' : 'span'
}
function documentProps(doctype, name) {
  const link = documentLink(doctype, name)
  return link?.to ? { to: link.to } : {}
}
// «See all (12)» / «Show fewer» under a list cut at five rows.
function ShowAll(props, { emit }) {
  if (props.total <= 5) return null
  return h('div', { class: 'border-t border-outline-gray-1 px-4 py-2' }, [
    h(
      'button',
      {
        type: 'button',
        class:
          'min-h-11 text-sm font-medium text-ink-gray-7 hover:text-ink-gray-9 sm:min-h-8',
        'aria-expanded': props.modelValue ? 'true' : 'false',
        onClick: () => emit('update:modelValue', !props.modelValue),
      },
      props.modelValue
        ? __('Show fewer', null, 'Productos')
        : __('See all ({0})', [props.total], 'Productos'),
    ),
  ])
}
ShowAll.props = ['modelValue', 'total']
ShowAll.emits = ['update:modelValue']
// A link from a line in another unit (`uom=Caja`) never opens the stock-unit
// price by itself: the worker chooses it, or asks for the other unit's price.
const unit = computed(() => priceUnit(route.query, data.value?.item))
// A unit as a shop says it: «Nos» reads «pza», never the ERPNext UOM.
const unitName = (uom, amount = 1) => unitLabel(uom, amount)
const back = computed(() => backTarget(route.query))
const backLabel = computed(() =>
  back.value.href
    ? __('Back to {0}', [
        String(route.query.return_label || 'Inventario').slice(0, 40),
      ])
    : __('Productos', null, 'Productos'),
)
// Opened from «Sin precio» or «Precio por revisar»: after the price, the list.
const listBack = computed(() => {
  const list = typeof route.query.list === 'string' ? route.query.list : ''
  return notice.value?.priced &&
    /^\/productos\?(?:.*&)?vista=(sin-precio|precio-revisar)/.test(list)
    ? list
    : ''
})
const orderedActions = computed(() =>
  [...(data.value?.actions || [])].sort(
    (a, b) => Number(b.primary) - Number(a.primary),
  ),
)
// «Pedir conteo»: one product, any of its readable stores.
const countGroups = computed(() =>
  (data.value?.stock?.rows || []).map((row) => ({
    warehouse: row.warehouse,
    label: row.label || row.warehouse,
    items: [
      {
        name: product.value.name,
        title: product.value.item_name || product.value.name,
      },
    ],
  })),
)
// Escáner comes back to this product (and its list), never to a stale `done`.
const recordBack = computed(() => {
  const url = new URL(shellPath(route.fullPath), 'https://muelle.invalid')
  url.searchParams.delete('done')
  url.searchParams.delete('accion')
  return { to: `${url.pathname}${url.search}`, label: 'Productos' }
})
function countNowUrl(row) {
  return scannerItemUrl(product.value.name, {
    back: recordBack.value,
    warehouse: row.warehouse,
    action: 'contar',
  })
}
function assignUrl(row) {
  return scannerItemUrl(product.value.name, {
    back: recordBack.value,
    warehouse: row.warehouse,
    action: 'asignar',
  })
}
function moveUrl(row) {
  return scannerMoveUrl(
    {
      item: product.value.name,
      from: row.cajones[0]?.ubicacion,
      warehouse: row.warehouse,
    },
    recordBack.value,
  )
}
const ajustarOpen = ref(false)
const ajustarRow = ref(null)
const ajustarKept = ref(null)
function askAdjust(row) {
  ajustarKept.value = null
  ajustarRow.value = row
  ajustarOpen.value = true
}
// «Guardar borrador» opened the ajuste at the tap; a refusal brings the worker
// back here and the sheet opens again as typed, with the reason.
watch(
  () => Boolean(data.value) && product.value.name,
  async (item) => {
    if (!item) return
    const { takeRefusal } = await import('@/documentos/enCamino')
    const { ajusteRefusalKey } = await import('@/components/productos/ajustar')
    const kept = takeRefusal(ajusteRefusalKey(item))
    if (!kept) return
    const rows = data.value?.stock?.rows || []
    ajustarKept.value = kept
    ajustarRow.value =
      rows.find((row) => row.warehouse === kept.row?.warehouse) || kept.row
    ajustarOpen.value = true
  },
  { immediate: true },
)
function adjusted({ name }) {
  toast.success(
    'Borrador de ajuste guardado: confírmalo para cambiar la existencia',
  )
  if (name)
    router.push({ path: `/inventario/ajustes/${encodeURIComponent(name)}` })
}

// «Registrar merma»: pieces that broke, expired or went missing leave a
// store's stock (doco product_merma). The sheet mounts on its first open, on
// the store whose row asked for it, else the one with most pieces.
const MERMA_HINT = 'Piezas dañadas, caducadas o perdidas salen del inventario'
const mermaOpen = ref(false)
const mermaMounted = ref(false)
const mermaStore = ref('')
const mermaAction = computed(() => action('merma') || null)
// Merma from a workshop WIP warehouse takes only the units no order holds.
const mermaStockRows = computed(() => mermaRows(data.value?.stock?.rows))
function mermaPieces(row) {
  return row.wip ? Number(row.wip.orphan) || 0 : Number(row.actual_qty) || 0
}
// «Piezas en el taller» on a WIP row: the order a unit is for, and the fixes
// for a unit no order holds (taller.api.wip checks them again).
function holdHref(hold) {
  if (!hold?.readable || !hold.name) return ''
  if (hold.doctype === 'Repair Order')
    return tallerOrderHref(hold.name, product.value.item_name || 'Producto')
  const to = documentRoute(hold.doctype, hold.name)
  return to ? router.resolve(to).href : ''
}
const wipOpen = ref(false)
const wipPiece = ref(null)
const wipMode = ref('ligar')
function wipFix(row, mode) {
  wipPiece.value = {
    warehouse: row.warehouse,
    warehouse_label: row.label || row.warehouse,
    item: product.value.name,
    item_name: product.value.item_name || product.value.name,
    orphan: row.wip.orphan,
    uom: product.value.stock_uom,
    can: row.wip.can || {},
  }
  wipMode.value = mode
  wipOpen.value = true
}
async function wipDone({ message }) {
  toast.success(message)
  await load({ quiet: true })
}
function openMerma(row = null) {
  mermaStore.value = row?.warehouse || ''
  mermaMounted.value = true
  mermaOpen.value = true
}
// The merma's answer already painted the store: the page says it, with the
// salida to open.
function mermaSaved(result) {
  const said = mermaDone(result)
  toast.success(said.toast)
  const opens = documentLink('Stock Entry', result.entry)
  notice.value = { text: said.text, to: opens?.to, link: said.link }
}
// A merma waiting for someone to confirm it leaves the stock as it is.
const sendMerma = (args) =>
  sendStock(MERMA_METHOD, args, mermaAction.value?.mode === 'draft' ? 0 : 1)
const sendEquipo = (args) => sendStock(EQUIPO_METHOD, args, 1)

// «Registrar merma» and «Usar en la tienda»: the pieces leave the store at
// the tap, «Registrando…» until Doco answers with the store's parts of the
// record (`stock_parts`), so nothing is read again. A refusal puts them back.
// The pieces still on their way out: another write's answer that carries the
// stock or the minimums keeps them out.
const taking = reactive(new Set())
const round3 = (n) => Math.round(n * 1000) / 1000
const takingFrom = (warehouse) =>
  round3(
    [...taking]
      .filter((entry) => entry.warehouse === warehouse)
      .reduce((sum, entry) => sum + entry.pieces, 0),
  )
function shiftRow(row, delta) {
  if (!row || row.actual_qty === null || row.actual_qty === undefined) return
  row.actual_qty = round3(row.actual_qty + delta)
  row.projected_qty = round3((row.projected_qty || 0) + delta)
  row.state = stockState(row.reorder_level, row.actual_qty, row.projected_qty)
}
function shiftStock(warehouse, delta, { reorder = true } = {}) {
  const stock = data.value?.stock
  if (!stock || !delta) return
  const row = stock.rows?.find((r) => r.warehouse === warehouse)
  shiftRow(row, delta)
  if (row) row.negative = row.actual_qty < 0
  if (reorder) shiftRow(storeOf(warehouse), delta)
  stock.total = round3(
    (stock.rows || []).reduce((sum, r) => sum + (Number(r.actual_qty) || 0), 0),
  )
}
function sendStock(method, args, leaves) {
  const wh = args.warehouse
  const mine = {
    warehouse: wh,
    pieces: leaves * (args.serials?.length || Number(args.qty) || 0),
  }
  shiftStock(wh, -mine.pieces)
  taking.add(mine)
  const done = () => taking.delete(mine)
  return write(`existencia:${wh}`, () => productosApi(method, args), {
    echo: true,
    apply: (answer) => {
      done()
      stockFrom(answer)
    },
    undo: () => {
      if (done()) shiftStock(wh, mine.pieces)
    },
    // A lost answer is sent again with its request id; past that, the
    // movements cannot tell this one from another, so the sheet comes back
    // saying so over the record as Doco has it.
    kept: () => false,
  })
    .catch(saidHere(props.item))
    .finally(done)
}
// A write's failure goes on to the sheet or dialog that sent it; with another
// product open (or the page gone) the page already said it in a toast.
const saidHere = (item) => (error) => {
  if (!here(item)) return null
  throw error
}
// The store's parts of the record from a stock write's answer; an answer
// without them (an older server) leaves the record to one read once nothing
// is saving.
const STOCK_PARTS = [
  'stock',
  'ledger',
  'units',
  'insights',
  'actions',
  'reorder',
]
// A store another write is still saving (not one of `own`) keeps the aviso
// its tap showed when an answer replaces the minimums: that write's own
// answer settles it. Returns what puts them back.
function watchesTapped(answer, own = []) {
  if (!answer?.reorder) return () => {}
  const tapped = new Map(
    (data.value.reorder?.stores || [])
      .filter((store) => {
        const key = savingKey(`tienda:${store.warehouse}`)
        return taps.pending.has(key) && !own.includes(key)
      })
      .map((store) => [store.warehouse, store.watch]),
  )
  return () => {
    for (const store of data.value.reorder?.stores || [])
      if (tapped.has(store.warehouse)) store.watch = tapped.get(store.warehouse)
  }
}
function stockFrom(answer) {
  if (!answer?.stock) {
    readOwed = true
    return
  }
  const record = data.value
  const keepWatches = watchesTapped(answer)
  for (const part of STOCK_PARTS)
    if (answer[part] !== undefined) record[part] = answer[part]
  keepWatches()
  for (const wh of new Set([...taking].map((entry) => entry.warehouse)))
    shiftStock(wh, -takingFrom(wh), { reorder: Boolean(answer.reorder) })
}
const stockSaving = computed(() =>
  (data.value?.stock?.rows || []).some((row) =>
    isSaving(`existencia:${row.warehouse}`),
  ),
)

// «Usar en la tienda»: pieces the shop keeps for its own work leave the stock
// as its equipment (doco product_equipo), never rung up as a sale.
const equipoOpen = ref(false)
const equipoMounted = ref(false)
const equipoAction = computed(() => action('equipo') || null)
function openEquipo() {
  equipoMounted.value = true
  equipoOpen.value = true
}
function equipoSaved(result) {
  const said = equipoDone(result)
  toast.success(said.toast)
  const opens = said.asset ? documentLink('Asset', said.asset) : null
  notice.value = {
    text: said.text,
    to: opens?.to,
    link: opens?.to ? said.link : '',
  }
}

function askCount(row) {
  countStore.value = row.warehouse
  countOpen.value = true
}
async function copyScannerRequest() {
  const text = __(
    'I need the scanner user role to count, file and move products in Escáner.',
  )
  try {
    await navigator.clipboard.writeText(text)
    notice.value = { text: __('Request copied. Share it with your manager.') }
  } catch {
    notice.value = { text }
  }
}
const photoBroken = ref(false)
// The product's photos and videos: the hero and «Fotos» share them. A change
// shows on the hero at once and patches the record in place (its picture and
// its `modified`, which the next save compares): no reload of the page.
const photos = useProductPhotos(() => product.value.name || props.item, {
  onChange({ image, modified }) {
    const item = data.value?.item
    if (!item) return
    // The copies were of the picture that just stopped being the principal.
    if (item.image !== (image || null)) delete item.media
    item.image = image || null
    stamp(modified)
    photoBroken.value = false
  },
  say: (text) => toast.success(text),
})
// The principal as the gallery shows it (its copy on this device while it
// goes up), else the record's.
const heroPhoto = computed(() => {
  const main = photos.lead.value
  // The 640 px copy where there is one: the same file from the record's
  // first paint and from the gallery, so the hero never loads twice.
  const shown = main
    ? main.local || main.preview || main.thumb || main.file_url
    : photoOf(product.value, 'detail')
  return shown && !photoBroken.value ? shown : ''
})
const kind = computed(() => productKind(product.value))
// ERPNext's root group names no group: an item filed there shows none.
const groupPath = computed(() =>
  (product.value.item_group_path?.length
    ? product.value.item_group_path
    : [product.value.item_group]
  ).filter((group) => group && !isRootGroup(group)),
)
const hasRate = (row) => row && row.rate !== null && row.rate !== undefined
const defaultPrice = computed(() => {
  const prices = data.value?.prices
  if (!prices?.rows?.length) return null
  return (
    prices.rows.find((row) => row.price_list === prices.default_price_list) ||
    prices.rows.find(hasRate) ||
    prices.rows[0]
  )
})
const age = (row) => relativeAge(row?.updated, boot.value?.today)
const defaultAge = computed(() => age(defaultPrice.value))
const storesWithStock = computed(
  () =>
    (data.value?.stock?.rows || []).filter((row) => row.actual_qty > 0).length,
)
const history = computed(
  () => data.value?.price_history || { readable: true, rows: [] },
)
const historyAll = ref(false)
const shownHistory = computed(() =>
  historyAll.value ? history.value.rows : history.value.rows.slice(0, 6),
)
const ACTION_ICONS = {
  price: 'tag',
  edit: 'edit-2',
  purchase: 'shopping-cart',
  count: 'clipboard',
  scanner: 'maximize',
  labels: 'printer',
  variants: 'layers',
  avisame: 'bell',
  merma: 'package-x',
  equipo: 'store',
}
// The record's actions, primary first, and «Imprimir etiqueta» in Mercado.
// Phone quick actions (Records 3): equal tonal pills, the label under each.
const PILL =
  'flex min-w-0 flex-[1_1_64px] flex-col items-center gap-1.5 rounded-6 text-center text-xs leading-tight text-ink-gray-8 [text-wrap:balance] focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-blue-link'
const PILL_ICON =
  'flex h-11 w-full items-center justify-center rounded-full bg-surface-gray-2 text-ink-gray-9 active:bg-surface-gray-3'
// «Cotizar» (D2 Ventas): a new cotización with this product as its first row
// (documentos/README.md «Opening /nuevo from elsewhere»), for whoever may create
// a Quotation; never on a template, a disabled product or one not for sale.
const canQuote = computed(() => {
  const item = product.value
  if (!item || isTemplate.value || item.disabled || !item.is_sales_item)
    return false
  const modules = shellBoot.value?.modules
  return ['documentos', 'inventario'].some((key) =>
    (modules?.[key]?.capabilities?.create || []).includes('Quotation'),
  )
})
function quoteRoute(itemCode) {
  return {
    path: '/documentos/cotizaciones/nuevo',
    query: { articulo: itemCode },
  }
}
const heroActions = computed(() => {
  const list = orderedActions.value.map((entry) => ({
    ...entry,
    icon: ACTION_ICONS[entry.key] || 'circle',
    ...(entry.key === 'merma' && entry.enabled ? { title: MERMA_HINT } : {}),
    ...(entry.key === 'equipo' && entry.enabled ? { title: EQUIPO_HINT } : {}),
  }))
  if (canQuote.value)
    list.push({
      key: 'quote',
      label: __('Quote', null, 'Productos'),
      enabled: true,
      icon: 'file-text',
      title: __('A new quotation with this product', null, 'Productos'),
    })
  const labels = data.value?.links?.labels
  if (labels && !isTemplate.value)
    list.push({
      key: 'labels',
      label: __('Print label'),
      enabled: true,
      icon: ACTION_ICONS.labels,
      title: __('Print here, in the size you choose', null, 'Productos'),
    })
  // «Avísame cuando baje» of a store's minimum (Shell D5, DD8): the person's
  // own aviso, so it needs only read access to the item.
  if (!isTemplate.value && avisameStores.value.length)
    list.push({
      key: 'avisame',
      label: 'Avísame cuando baje',
      enabled: true,
      icon: ACTION_ICONS.avisame,
      title: 'Te aviso cuando una tienda baje de su mínimo',
    })
  return list
})
// Phone bottom bar (Shell D4e, Mercado's item card): Etiqueta · Conteo ·
// Precios. They leave the hero pills, so each action shows once. «Precios»
// changes a price, or (without that right) goes to the price lists.
const barActions = computed(() => {
  const find = (key) => heroActions.value.find((entry) => entry.key === key)
  const out = []
  const labels = find('labels')
  if (labels) out.push({ ...labels, label: 'Etiqueta', primary: false })
  const count = find('count')
  if (count)
    out.push({ ...count, label: 'Conteo', icon: 'box', primary: false })
  const price = find('price')
  const canPrice = price && (price.enabled || price.resolve?.kind === 'request')
  out.push(
    canPrice
      ? { ...price, label: 'Precios', primary: true }
      : {
          key: 'precios',
          label: 'Precios',
          icon: 'tag',
          enabled: true,
          primary: true,
          title: 'Ver las listas de precios',
        },
  )
  return out
})
const phonePills = computed(() => {
  const inBar = new Set(barActions.value.map((entry) => entry.key))
  return heroActions.value.filter((entry) => !inBar.has(entry.key))
})
// The engine's «⋯» tools, Conexiones and Actividad of the Item.
const kit = useRecordKit('Item', {
  name: () => product.value.name || (onTheWay.value ? '' : props.item),
  title: () => product.value.item_name || '',
  changed: () => load(),
  // «Registrar merma» and «Usar en la tienda» are also tools of the product,
  // with their reason when this worker cannot.
  pageTools: () =>
    [
      [mermaAction.value, MERMA_HINT],
      [equipoAction.value, EQUIPO_HINT],
    ]
      .filter(([entry]) => entry)
      .map(([entry, hint]) => ({
        key: entry.key,
        label: entry.label,
        icon: BOLT_ICONS[entry.key],
        allowed: Boolean(entry.enabled),
        reason: entry.reason || '',
        hint,
      })),
  onPageTool: (key) => {
    const entry = action(key)
    if (entry) run(entry)
  },
})
// ── the bar: its name, whether it sells, its code and group (the kind
const chip = computed(() => {
  const item = product.value
  if (item.disabled)
    return { label: __('Disabled', null, 'Productos'), tone: 'danger' }
  if (data.value && !item.is_sales_item)
    return { label: __('Not for sale'), tone: 'neutral' }
  return null
})
const kindLine = computed(() =>
  [product.value.name, groupPath.value.at(-1)].filter(Boolean).join(' · '),
)
// ── the bolt: the hero's actions as icon classes (CSS masks are generated
const BOLT_ICONS = {
  price: 'lucide-tag',
  edit: 'lucide-pencil',
  purchase: 'lucide-shopping-cart',
  count: 'lucide-clipboard-list',
  scanner: 'lucide-scan-barcode',
  labels: 'lucide-printer',
  variants: 'lucide-layers',
  avisame: 'lucide-bell',
  quote: 'lucide-file-text',
  merma: 'lucide-package-x',
  equipo: 'lucide-store',
}
const boltSteps = computed(() =>
  heroActions.value.map((entry) => ({
    ...entry,
    icon: BOLT_ICONS[entry.key] || 'lucide-arrow-right',
  })),
)
const boltGroups = computed(() =>
  recordActionsFor({ steps: boltSteps.value, tools: kit.tools.value }),
)
function onBolt({ key }) {
  if (copy.value) return
  if (!key.startsWith('paso:')) return kit.onTool(key)
  const entry = heroActions.value[Number(key.slice(5))]
  if (entry) run(entry)
}
function onBack(event) {
  event?.preventDefault?.()
  goBack()
}

function runBar(entry) {
  if (entry.key !== 'precios') return run(entry)
  document
    .getElementById('precios')
    ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}
// «Mínimos por tienda» (Shell SPEC §6 DD9): the record's `reorder` block,
// every store the worker reads with ERPNext's minimum there, its state, what
// Doco suggests ordering and the worker's own watch.
const reorderInfo = computed(() => data.value?.reorder || null)
const minimos = computed(
  () =>
    Boolean(reorderInfo.value) &&
    !data.value?.stock?.service &&
    !isTemplate.value,
)
const reorderStores = computed(() => reorderInfo.value?.stores || [])
const storeOf = (warehouse) =>
  data.value?.reorder?.stores?.find((store) => store.warehouse === warehouse)
// The worker reads this product's stock (a stocked item, the Bin read, a
// store assigned). Without it the section says why; «Mínimos por tienda»
// still lists its stores.
const stockSeen = computed(() => {
  const stock = data.value?.stock
  return Boolean(stock?.readable && !stock.unassigned && !stock.service)
})
// Escáner is installed and this worker may use it: only then does a cajón
// open there (Escáner refuses everyone else).
const scannerWorker = computed(() => {
  const inventory = data.value?.inventory
  return Boolean(inventory?.scanner && inventory?.scanner_user)
})
// «Dónde está» in the hero: where cajones exist on this site at all.
const places = computed(() =>
  data.value?.inventory?.scanner && stockSeen.value && !isTemplate.value
    ? productPlaces(data.value.stock.rows)
    : [],
)
function stockActions(row) {
  const inventory = data.value?.inventory
  return Boolean(
    row.stocked &&
      row.warehouse &&
      (inventory?.scanner || inventory?.stock_adjust),
  )
}
// The section's rows: the stores with stock (each with its minimum), then
// the stores the worker reads that hold none yet, where a minimum may still
// be set. Without the block, the stock rows as before.
const storeRows = computed(() => {
  const rows = data.value?.stock?.rows || []
  if (!minimos.value)
    return rows.map((row) => ({
      ...row,
      stocked: true,
      minimum: null,
      actions: [],
    }))
  const byStore = new Map(
    reorderStores.value.map((store) => [store.warehouse, store]),
  )
  const options = {
    canEdit: Boolean(reorderInfo.value?.can_edit),
    canPurchase: Boolean(action('purchase')?.enabled),
  }
  const shape = (row, minimum) => ({
    ...row,
    minimum,
    chip: minimumState(minimum),
    watchChip: watchChip(minimum?.watch),
    actions: minimum ? minimumActions(minimum, options) : [],
    projection: minimum ? projectionLine(minimum) : '',
    otherRules: minimum ? otherRulesLine(minimum) : '',
  })
  const out = rows.map((row) =>
    shape({ ...row, stocked: true }, byStore.get(row.warehouse) || null),
  )
  const shown = new Set(rows.map((row) => row.warehouse))
  for (const store of reorderStores.value)
    if (!shown.has(store.warehouse))
      out.push(
        shape(
          {
            warehouse: store.warehouse,
            label: store.label || store.warehouse,
            stocked: false,
          },
          store,
        ),
      )
  return out
})
// Stores that hold none, expect none, keep no minimum, cajón or count:
// folded under one line («Mínimos por tienda» lists every store in sight).
const quietStores = computed(() =>
  stockSeen.value
    ? storeRows.value.filter(
        (row) => quietStore(row) && !isSaving(`existencia:${row.warehouse}`),
      )
    : [],
)
const loudStores = computed(() =>
  storeRows.value.filter((row) => !quietStores.value.includes(row)),
)
const quietOpen = ref(false)
const listedStores = computed(() =>
  quietOpen.value
    ? [...loudStores.value, ...quietStores.value]
    : loudStores.value,
)
const minimoStore = computed(
  () =>
    reorderStores.value.find((store) => store.warehouse === minimo.warehouse) ||
    null,
)
// Read-only «Mínimo»: «Pedir cambio» when the edit action offers that request.
const minimumRequestLabel = computed(() => {
  const edit = action('edit')
  return !edit?.enabled && edit?.resolve?.request === 'data' ? edit.label : ''
})
const avisameStores = computed(() => {
  if (minimos.value)
    return reorderStores.value.map((store) => ({
      warehouse: store.warehouse,
      label: store.label || store.warehouse,
      qty: store.actual_qty,
      reorder_level: store.reorder_level,
      watch: store.watch || null,
    }))
  return (data.value?.stock?.rows || []).map((row) => ({
    warehouse: row.warehouse,
    label: row.label || row.warehouse,
    qty: row.actual_qty,
    reorder_level: row.reorder_level,
  }))
})
// «Reordenar» on a short store: the purchase flow for that store and quantity.
function reorder({ warehouse, qty: amount }) {
  router.push(purchaseRoute(product.value.name, { warehouse, qty: amount }))
}
// The quantity is Doco's suggestion for the store.
function reorderStore(store) {
  reorder({ warehouse: store.warehouse, qty: store.suggested_qty })
}
function scrollToStores() {
  document
    .getElementById('existencias')
    ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
}
/** That store's minimum: the editor for who keeps the catalog, else who sets it. */
async function openMinimum(warehouse, { avisame = false } = {}) {
  if (!(await afterWrites())) return
  if (!reorderStores.value.some((store) => store.warehouse === warehouse))
    return scrollToStores()
  minimo.warehouse = warehouse
  minimo.avisame = avisame
  minimo.mounted = true
  minimo.open = true
}
// A BottomSheet that closes hands the focus back to what opened it as it
// leaves the page (reka-ui): the next sheet opens once no sheet is left.
function afterSheets(next, frames = 60) {
  if (frames > 0 && document.querySelector('[data-ui-sheet]'))
    return requestAnimationFrame(() => afterSheets(next, frames - 1))
  setTimeout(next, 0)
}
// «Poner mínimo» in «Avísame…»: that store's minimum, once the sheet is gone.
function setMinimum(warehouse) {
  afterSheets(() => openMinimum(warehouse, { avisame: true }))
}
// «Avísame…», on that store, or on the first that can take a new aviso.
function openAvisame(warehouse = '') {
  avisameStore.value = warehouse
  avisameMounted.value = true
  avisameOpen.value = true
}
// «Pedir cambio» from a read-only minimum: the catalog request, with the
// store already written in the note.
function askMinimum(store) {
  afterSheets(() =>
    ask(
      'data',
      __('The minimum is set by whoever keeps the catalog.', null, 'Productos'),
      {
        note: __(
          'Minimum for {0}:',
          [store?.label || store?.warehouse || ''],
          'Productos',
        ),
      },
    ),
  )
}
// A minimum set from «Avísame…» brings that sheet back on the store, for the
// watch the worker came for (the record is already patched by its answer).
function minimumSaved() {
  const back = minimo.avisame ? minimo.warehouse : ''
  minimo.avisame = false
  if (back) afterSheets(() => openAvisame(back))
}
// «Mínimos por tienda»: the store's line shows the typed minimum at the tap,
// and its state by Doco's own rule from the stock on screen (Doco's
// suggestion comes with the answer, never guessed here).
function sendMinimum(args, row) {
  const wh = row.warehouse
  const store = storeOf(wh)
  const before = store && {
    reorder_level: store.reorder_level,
    reorder_qty: store.reorder_qty,
    suggested_qty: store.suggested_qty,
    state: store.state,
  }
  if (store)
    Object.assign(store, {
      reorder_level: row.level,
      reorder_qty: row.qty,
      suggested_qty: null,
      state: stockState(row.level, store.actual_qty, store.projected_qty),
    })
  return write(`tienda:${wh}`, () => productosApi('save_reorder', args), {
    echo: true,
    apply: patchFrom,
    undo: () => {
      if (before) Object.assign(storeOf(wh) || {}, before)
      // The sheet opens again on this store, with its reason.
      minimo.warehouse = wh
    },
    kept: (record) => {
      const now = record.reorder?.stores?.find((s) => s.warehouse === wh)
      return Boolean(
        now &&
          Number(now.reorder_level) === row.level &&
          (row.level <= 0 || Number(now.reorder_qty) === row.qty),
      )
    },
  })
}
// «Avísame» on a store with a minimum: the worker's own watch, which follows
// that minimum; Doco warns at once when the store is already under it. The
// button turns at the tap; a refusal turns it back with Doco's words.
async function watchStore(store) {
  const wh = store.warehouse
  if (busy(`tienda:${wh}`)) await afterSaving()
  const row = storeOf(wh)
  if (!row || row.watch) return
  row.watch = { name: '', status: 'activo' }
  // The page's own copy (reactive): a newer tap replaces it.
  const mine = row.watch
  write(`tienda:${wh}`, () => avisameStock(product.value.name, wh), {
    // No request id: a lost answer is settled by the record, never sent again.
    resend: false,
    apply: (answer) => {
      const now = storeOf(wh)
      // Doco warned already (the store is under it): it waits for stock.
      if (now?.watch === mine)
        now.watch = {
          name: answer.name,
          status: answer.note ? 'disparado' : 'activo',
        }
    },
    undo: () => {
      const now = storeOf(wh)
      if (now?.watch === mine) now.watch = null
    },
    kept: (record) =>
      Boolean(record.reorder?.stores?.find((s) => s.warehouse === wh)?.watch),
    said: (answer) => {
      const condition = String(answer?.condition || '')
      toast.success(
        answer?.note ||
          (condition
            ? __(
                'Done. I will let you know: {0}.',
                [conditionInSentence(condition)],
                'Productos',
              )
            : __('Alert on', null, 'Productos')),
      )
    },
    refused: (failure) => toast.error(errorText(failure)),
  })
}
async function unwatchStore(store) {
  const wh = store.warehouse
  if (busy(`tienda:${wh}`)) await afterSaving()
  const row = storeOf(wh)
  const watch = row?.watch
  if (!watch?.name) return
  row.watch = null
  write(`tienda:${wh}`, () => quitarAviso(watch.name), {
    resend: false,
    apply: () => {},
    undo: () => {
      const now = storeOf(wh)
      if (now && !now.watch) now.watch = watch
    },
    kept: (record) =>
      !record.reorder?.stores?.find((s) => s.warehouse === wh)?.watch,
    said: () => toast.success(__('Alert removed.', null, 'Productos')),
    refused: (failure) =>
      toast.error(errorText(failure, 'No se pudo quitar el aviso.')),
  })
}
function change(row) {
  if (!row.old_rate || row.new_rate === null || row.new_rate === undefined)
    return 0
  return Math.round(((row.new_rate - row.old_rate) / row.old_rate) * 1000) / 10
}
const storeNames = computed(
  () =>
    new Map(
      (data.value?.stock?.rows || []).map((row) => [row.warehouse, row.label]),
    ),
)
function storeLabel(warehouse) {
  return storeNames.value.get(warehouse) || warehouse
}
const costFigures = computed(() => {
  const cost = data.value?.cost
  if (!cost) return []
  const currency = cost.currency || defaultPrice.value?.currency
  const show = (value) =>
    value === null || value === undefined ? '—' : money(value, currency)
  const negative = cost.margin !== null && cost.margin < 0
  return [
    { label: __('Last cost'), value: show(cost.last_cost) },
    { label: __('Valuation'), value: show(cost.valuation_rate) },
    {
      label: __('Margin %'),
      value:
        cost.margin_pct === null || cost.margin_pct === undefined
          ? '—'
          : `${cost.margin_pct.toFixed(1)}%`,
      tone: negative ? 'text-ink-red-7' : 'text-ink-gray-9',
    },
    {
      label: __('Margin $'),
      value: show(cost.margin),
      tone: negative ? 'text-ink-red-7' : 'text-ink-gray-9',
    },
  ]
})
// Why the margin reads «—»; a margin with figures needs no line.
const costBasis = computed(() => {
  const cost = data.value?.cost
  if (!cost || (cost.margin !== null && cost.margin !== undefined)) return ''
  return cost.basis_price_list
    ? __('No margin: the cost is missing.')
    : __('No margin: the cost or the price is missing.')
})
// «Más datos»: supplier, units, lead time, weight, shelf life, end of life.
const moreFacts = computed(() => {
  const more = data.value?.more
  if (!more) return []
  const item = product.value
  const days = (value) => __('{0} days', [qty(value)], 'Productos')
  return [
    more.supplier && {
      label: __('Supplier', null, 'Productos'),
      value: more.supplier_name || more.supplier,
    },
    more.sales_uom !== item.stock_uom && {
      label: __('Sold in', null, 'Productos'),
      value: unitName(more.sales_uom),
    },
    more.purchase_uom !== item.stock_uom && {
      label: __('Bought in', null, 'Productos'),
      value: unitName(more.purchase_uom),
    },
    more.conversions?.length && {
      label: __('Units', null, 'Productos'),
      value: more.conversions
        .map(
          (row) =>
            `1 ${unitName(row.uom)} = ${qty(row.factor)} ${unitName(item.stock_uom, row.factor)}`,
        )
        .join(' · '),
    },
    more.lead_time_days && {
      label: __('Restock time', null, 'Productos'),
      value: days(more.lead_time_days),
    },
    more.safety_stock && {
      label: __('Safety stock', null, 'Productos'),
      value: `${qty(more.safety_stock)} ${unitName(item.stock_uom, more.safety_stock)}`,
    },
    more.weight_per_unit && {
      label: __('Weight', null, 'Productos'),
      value: `${qty(more.weight_per_unit)} ${more.weight_uom || ''}`.trim(),
    },
    more.shelf_life_in_days && {
      label: __('Shelf life', null, 'Productos'),
      value: days(more.shelf_life_in_days),
    },
    more.end_of_life && {
      label: __('End of life', null, 'Productos'),
      value: formatDate(more.end_of_life),
    },
  ].filter(Boolean)
})
const facts = computed(() => {
  const item = product.value
  const yes = __('Yes')
  const no = __('No')
  return [
    { label: __('Code'), value: item.name },
    { label: __('Kind'), value: kind.value?.text || '' },
    { label: __('Unit'), value: unitName(item.stock_uom) },
    groupPath.value.length > 0 && {
      label: __('Group', null, 'Productos'),
      value: groupPath.value.join(' › '),
    },
    item.brand && { label: __('Brand', null, 'Productos'), value: item.brand },
    { label: __('For sale'), value: item.is_sales_item ? yes : no },
    { label: __('Bought'), value: item.is_purchase_item ? yes : no },
    ...moreFacts.value,
    item.modified && {
      label: __('Changed'),
      value:
        relativeAge(item.modified, boot.value?.today).text ||
        String(item.modified).slice(0, 10),
    },
  ].filter(Boolean)
})
// The socket's first connect resyncs every view while (or just after) the
// first read runs; that read already answers it: one record read per open.
const readGate = createReadGate()
// The saved copy is on screen while the fresh read runs: nothing acts on it.
const copy = ref(false)
async function load({ quiet = false } = {}) {
  if (quiet && loading.value) return
  const item = props.item
  loading.value = true
  if (!quiet) problem.value = null
  readGate.start()
  const from = taps.readFrom()
  let owed
  try {
    const fresh = await loadRecord(
      'Producto',
      { item },
      {
        read: () => productosApi('record', { item }),
        // The last copy while the read runs: its actions are off.
        paint: (saved) => {
          if (quiet || item !== props.item || data.value) return
          data.value = saved
          copy.value = true
        },
      },
    )
    if (item !== props.item) return
    // A write of this page started or ended while this read ran: the screen
    // is newer than it. It is read again once no write is saving (below,
    // when the write already ended).
    if (data.value && !copy.value && !taps.isFresh(from)) readOwed = true
    else {
      data.value = fresh
      copy.value = false
      guard.value = null
    }
  } catch (error) {
    if (item !== props.item) return
    if (copy.value) data.value = null
    copy.value = false
    const p = problemOf(error)
    if (!data.value)
      guard.value = {
        title:
          p.kind === 'permission'
            ? __('You cannot open this product')
            : __('We could not open this product'),
        detail: p.detail,
      }
    else problem.value = p
  } finally {
    loading.value = false
    owed = readGate.end()
  }
  if (owed && item === props.item) load({ quiet: true })
  else if (readOwed && !taps.queued) readAgain()
}

// Every write of this page waits in one ordered queue: it shows at the tap,
// its own answer paints the record (no read of it follows), and a refusal
// puts back what the tap showed, with the reason in the sheet that asked.
const taps = useTapWrites()
// A read that a write overtook, owed once the queue is idle.
let readOwed = false
let left = false
onBeforeUnmount(() => (left = true))
// A lost answer goes again as the same request (Doco answers what it did).
const RESEND_MS = [1000, 3000]
// A change announced while a write of the product (its price, data or a
// minimum) is saving, or this soon after, is that write's echo: the live
// watch below runs at most every 10 s, so an echo can wait that long.
const OWN_ECHO_MS = 12000
let echoing = 0
let lastWrite = 0

const here = (item) => !left && props.item === item && Boolean(data.value)

function readAgain() {
  setTimeout(() => {
    if (taps.queued || !readOwed) return
    readOwed = false
    load({ quiet: true })
  }, 0)
}

/** A write the tap already showed: `keys` are what it saves (a second tap on them waits for it, `afterSaving`); `apply(answer, keys)` paints its answer and `said` speaks it; a refusal runs `undo`, then `refused` speaks it, or the call rejects for the sheet that asked. A lost answer, sent again as the same request (`resend: false` for a call without one), is settled by a fresh read of the record: `kept(record)` says whether Doco has it, and the call resolves with `keptAnswer(record)` (the record itself by default). `echo`: the write changes the product, which the live watch announces. */
function write(
  keys,
  call,
  {
    apply,
    undo,
    kept,
    said,
    refused,
    keptAnswer = (record) => record,
    resend: again = true,
    echo = false,
  },
) {
  const item = props.item
  const saving = [keys].flat().map((key) => savingKey(key, item))
  for (const key of saving) taps.pending.add(key)
  if (echo) echoing++
  return taps.run(
    async () => {
      // The record as Doco has it replaced what the tap showed.
      let reread = false
      try {
        let answer
        try {
          answer = await (again ? resend(call) : call())
        } catch (error) {
          const fresh =
            outcomeUnknown(error) && here(item) ? await readNow(item) : null
          if (fresh && here(item)) {
            data.value = fresh
            reread = true
          }
          if (!fresh || !kept(fresh)) throw error
          said?.()
          return keptAnswer(fresh)
        }
        if (here(item)) {
          apply(answer, saving)
          said?.(answer)
        }
        return answer
      } catch (error) {
        if (!here(item)) toastFailure(error)
        else {
          if (!reread) undo()
          refused?.(error)
        }
        if (!refused) throw error
      } finally {
        if (echo) {
          echoing--
          lastWrite = Date.now()
        }
        for (const key of saving) taps.pending.delete(key)
        settled(item)
      }
    },
    { settle: false },
  )
}

async function resend(call) {
  for (const pause of [...RESEND_MS, null])
    try {
      return await call()
    } catch (error) {
      if (pause === null || !outcomeUnknown(error)) throw error
      await new Promise((resolve) => setTimeout(resolve, pause))
    }
}

async function readNow(item) {
  try {
    return await productosApi('record', { item })
  } catch {
    return null
  }
}

// A write ended: no kept read of the record is handed back from before it,
// and once nothing is saving a revisit paints what the page shows now.
function settled(item) {
  const idle = !savingAny(item)
  recordWritten('Producto', { item }, idle && here(item) ? data.value : null)
  if (idle && readOwed && here(item)) readAgain()
}

// What a write is still saving, per product: the page is reused for the next
// one, which shows none of it and opens its dialogs at once (the last
// product's answer or refusal is a toast).
const savingKey = (key, item = props.item) => `${item}:${key}`
const isSaving = (key) => taps.pending.has(savingKey(key))
const savingAny = (item = props.item) =>
  [...taps.pending].some((key) => key.startsWith(savingKey('', item)))
const busy = (...keys) => keys.some(isSaving)
/** A tap on what is still saving (`busy`) waits for it and acts on Doco's answer; with nothing saving, a tap acts in its own frame. */
const afterSaving = () => taps.enqueue(() => null)
/** A dialog or sheet that saves the product opens once the writes still saving have answered, since each moves the version it sends; false when a refusal opened one again meanwhile, which stays the only one open. */
async function afterWrites() {
  if (!savingAny()) return true
  await afterSaving()
  return !(priceOpen.value || editOpen.value || minimo.open)
}

// A write's answer replaces the parts of the record it carries (its version
// included): the price rows come with every save of the product, since their
// revision follows the item's `modified`. An answer without them (an older
// server) leaves the record to one read once nothing is saving.
const PARTS = ['prices', 'price_history', 'cost', 'actions', 'reorder']
function patchFrom(answer, own = []) {
  const record = data.value
  const keepWatches = watchesTapped(answer, own)
  if (answer?.header) record.item = answer.header
  for (const part of PARTS)
    if (answer?.[part] !== undefined) record[part] = answer[part]
  keepWatches()
  // Pieces still leaving a store (a merma queued behind) stay out of it.
  if (answer?.reorder)
    for (const entry of taking)
      shiftRow(storeOf(entry.warehouse), -entry.pieces)
  stamp(answer?.modified)
  if (!answer?.prices) readOwed = true
}

// The item's version after a write: the next save of the product or of a
// store's minimum compares against it.
function stamp(modified) {
  if (!modified || !data.value) return
  data.value.item.modified = modified
  if (data.value.reorder) data.value.reorder.modified = modified
}

function action(key) {
  return (data.value?.actions || []).find((a) => a.key === key)
}
async function run(entry) {
  if (copy.value) return
  if (['price', 'edit'].includes(entry.key) && !(await afterWrites())) return
  if (!entry.enabled && entry.resolve?.kind === 'request')
    return ask(entry.resolve.request, entry.reason)
  if (!entry.enabled) {
    problem.value = {
      kind: 'permission',
      title: __('Not available'),
      detail: entry.reason || '',
    }
    return
  }
  if (entry.key === 'quote')
    return router.push(
      quoteRoute(product.value.item_code || product.value.name),
    )
  if (entry.key === 'price') {
    focusList.value = ''
    priceOpen.value = true
  } else if (entry.key === 'edit') editOpen.value = true
  else if (entry.key === 'purchase')
    router.push(
      purchaseRoute(product.value.name, {
        warehouse: entry.warehouse,
        qty: entry.qty,
      }),
    )
  else if (entry.key === 'count') {
    countStore.value = ''
    countOpen.value = true
  } else if (entry.key === 'labels') labelOpen.value = true
  else if (entry.key === 'merma') openMerma()
  else if (entry.key === 'equipo') openEquipo()
  else if (entry.key === 'avisame') openAvisame()
  else if (entry.key === 'variants')
    // The grid mounts with the record: on an `accion` it is not painted yet.
    nextTick(() =>
      document
        .getElementById('variantes')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    )
  else if (entry.key === 'scanner')
    leaveTo(scannerItemUrl(product.value.name, { back: recordBack.value }))
}
function ask(kind, reason = '', proposal = {}) {
  const fallback = action(kind === 'data' ? 'edit' : 'price')
  Object.assign(request, {
    open: true,
    kind,
    reason: reason || fallback?.reason || '',
    priceList:
      proposal.price_list ||
      (kind === 'price' ? data.value?.prices?.default_price_list || '' : ''),
    proposed: proposal.proposed_rate || '',
    note: proposal.note || '',
  })
}
async function openPrice() {
  if (!(await afterWrites())) return
  focusList.value =
    typeof route.query.lista === 'string' ? route.query.lista : ''
  priceOpen.value = true
}
function askUnitPrice() {
  const list = typeof route.query.lista === 'string' ? route.query.lista : ''
  ask('price', action('price')?.reason, {
    price_list: list,
    note: __('Price per {0}, please.', [unit.value.requested]),
  })
}
function askPrice(proposal) {
  priceOpen.value = false
  ask('price', action('price')?.reason, proposal)
}

// «Confirmar precio»: the new price shows in its rows at the tap; the answer
// brings the rows with their revision, the history and the margin.
function sendPrice(args) {
  const rates = args.prices || {}
  const lists = Object.keys(rates)
  const shown = (data.value?.prices?.rows || []).filter(
    (row) => row.price_list in rates,
  )
  const before = Object.fromEntries(
    shown.map((row) => [row.price_list, row.rate]),
  )
  const paint = (values) => {
    for (const row of data.value?.prices?.rows || [])
      if (row.price_list in values) row.rate = values[row.price_list]
  }
  paint(rates)
  return write(
    lists.map((list) => `precio:${list}`),
    () => productosApi('change_price', args),
    {
      echo: true,
      apply: patchFrom,
      undo: () => paint(before),
      kept: (record) =>
        lists.every((list) =>
          (record.prices?.rows || []).some(
            (row) =>
              row.price_list === list &&
              Number(row.rate) === Number(rates[list]),
          ),
        ),
      said: () => priceSaved(lists),
    },
  )
}
function priceSaved(lists) {
  // A variant with no price of its own shows the template's: the grid reads
  // its rows again (the product record is not read).
  if (isTemplate.value) variantGrid.value?.refresh()
  toast.success(__('Price saved'))
  notice.value = {
    priced: true,
    // The lists as the shop reads them («Precio de venta»), never their stored names.
    text: __('New price saved in {0}.', [lists.map(priceListLabel).join(', ')]),
  }
  notifyPriceOpener(route.query, boot.value?.user, product.value.name)
}
const pricesSaving = computed(() =>
  (data.value?.prices?.rows || [])
    .map((row) => row.price_list)
    .filter((list) => isSaving(`precio:${list}`)),
)
// «Editar datos» › «Guardar»: the typed name, group, brand, description,
// status and barcodes show at the tap; the answer is the saved product.
function sendEdit(args) {
  const typed = { ...args.data }
  if ('disabled' in typed) typed.disabled = Number(typed.disabled)
  // The group's path comes with the answer; until then, the group alone.
  if ('item_group' in typed) typed.item_group_path = []
  const before = data.value.item
  data.value.item = { ...before, ...typed }
  // The page's own copy (reactive): an answer or a read replaces it.
  const painted = data.value.item
  return write('datos', () => productosApi('save_item', args), {
    echo: true,
    apply: patchFrom,
    undo: () => {
      if (data.value?.item === painted) data.value.item = before
    },
    kept: (record) =>
      Object.entries(args.data).every(([field, value]) =>
        sameValue(field, record.item?.[field], value),
      ),
    said: () => toast.success(__('Product saved')),
  })
}
function sameValue(field, saved, sent) {
  if (field === 'barcodes')
    return (
      JSON.stringify((saved || []).map((row) => row.barcode)) ===
      JSON.stringify((sent || []).map((row) => row.barcode))
    )
  if (field === 'disabled') return Number(saved || 0) === Number(sent || 0)
  const words = (value) =>
    String(value ?? '')
      .replace(/\s+/g, ' ')
      .trim()
  return words(saved) === words(sent)
}
function requested(result) {
  notice.value = {
    text: __('Asked of {0}.', [result.assigned.join(', ')]),
  }
}
// «Pedir conteo»: the dialog closes at the tap with «Pedido a …» here; the
// answer names who was asked of this product in its store, so the store's
// line says it without a read of the record.
function sendCount(asked) {
  const item = props.item
  const wh = asked.args.warehouse
  const storeRow = () =>
    data.value?.stock?.rows?.find((r) => r.warehouse === wh)
  notice.value = { text: asked.said, request: asked.args.request_id }
  const shown = notice.value
  // The store's line says who was asked, where the worker tapped.
  const before = storeRow()?.counts_pending
  const asking =
    asked.kind === 'count' && storeRow()
      ? {
          task: `pedido:${asked.args.request_id}`,
          assigned_to: asked.name,
          assigned_date: asked.day,
        }
      : null
  if (asking) storeRow().counts_pending = [...(before || []), asking]
  // An answer that asked nothing is a refusal: the line and the notice go.
  const call = () =>
    productosApi(asked.method, asked.args).then((answer) => {
      const refusal = nothingAsked(asked, answer)
      if (refusal) throw refusal
      return answer
    })
  return write(`conteo:${wh}`, call, {
    apply: (answer) => {
      if (asked.kind !== 'count') return
      const row = storeRow()
      // An older server's answer names no counts: the record is read once.
      if (!answer.requested) readOwed = true
      else if (row)
        row.counts_pending = (answer.requested[item] || []).map((r) => ({
          task: r.task,
          assigned_to: r.assigned_to_name || r.assigned_to,
          assigned_date: r.assigned_date,
        }))
    },
    undo: () => {
      if (notice.value === shown) notice.value = null
      // By its key: the record hands back its own copies of the lines.
      const row = storeRow()
      if (asking && row?.counts_pending)
        row.counts_pending = row.counts_pending.filter(
          (p) => p.task !== asking.task,
        )
    },
    // A count asked of that person shows on the store's line.
    kept: (record) =>
      asked.kind === 'count' &&
      Boolean(
        record.stock?.rows
          ?.find((r) => r.warehouse === wh)
          ?.counts_pending?.some((p) =>
            [asked.args.assignee, asked.name].includes(p.assigned_to),
          ),
      ),
    // Kept, read back: the store's line already says it; no answer to add.
    keptAnswer: () => null,
  }).catch(saidHere(item))
}
// Doco's answer in place of «Pedido a …» while that notice still shows, or
// when it adds something (a list kept as it was, a product it could not ask).
function counted(result) {
  if (!result.adds && notice.value?.request !== result.request_id) return
  notice.value = {
    text: [result.text, ...(result.lines || [])].join(' '),
    request: result.request_id,
  }
}
function purchaseRecord(row) {
  return row.doctype === 'Material Request'
    ? { name: 'CompraSolicitud', params: { name: row.name } }
    : { name: 'CompraOrden', params: { name: row.name } }
}

function goBack() {
  const href = back.value.href
  // A way back into this app stays in the router (no page reload).
  if (href?.startsWith('/crm/')) return router.push(href.slice(4))
  if (href) return window.location.assign(href)
  router.push(back.value.to)
}

// The hero buttons say their key (aria-keyshortcuts, and the letters' tags).
const HERO_KEYS = Object.freeze({ edit: 'e', price: 'p' })
// ── keys: e edits, p changes a price, Esc goes back to the list. Over a
// dialog or sheet they wait: its own Esc closes it, never the record.
const heroAction = (key) => heroActions.value.find((entry) => entry.key === key)
const usable = (entry) =>
  !!entry && (entry.enabled || entry.resolve?.kind === 'request')
const overLayer = () => !!document.querySelector(OPEN_LAYER)
useFormKeys({
  page: 'producto',
  edit: () => run(heroAction('edit')),
  close: () => goBack(),
  when: {
    edit: () => usable(heroAction('edit')) && !overLayer(),
    close: () => !overLayer(),
  },
  extra: () =>
    usable(heroAction('price')) && !overLayer()
      ? [
          {
            id: 'producto.price',
            keys: ['p'],
            description: 'Change price',
            run: () => run(heroAction('price')),
          },
        ]
      : [],
})

/** Arrived with `accion=` (a link from Desk, Mercado or a refusal): open it. */
function openRequested() {
  const wanted = requestedAction(route.query)
  if (!wanted || !data.value) return
  const key = {
    precio: 'price',
    editar: 'edit',
    conteo: 'count',
    variantes: 'variants',
  }[wanted]
  const entry = action(key)
  if (entry) {
    if (key === 'price')
      focusList.value =
        typeof route.query.lista === 'string' ? route.query.lista : ''
    if (key === 'price' && unit.value.mismatch) {
      // The banner above offers the stock-unit price or a request.
      if (!entry.enabled) askUnitPrice()
    } else if (entry.enabled && key === 'price') priceOpen.value = true
    else if (!entry.enabled && entry.resolve?.request === 'price')
      ask('price', entry.reason, { price_list: focusList.value })
    else run(entry)
  }
  const query = { ...route.query }
  delete query.accion
  router.replace({ query })
}
function handleDone() {
  const done = parseDone(route.query.done)
  const scanned = done ? null : escanerDone(route.query.done)
  if (scanned) {
    // Back from Escáner: say what changed; the record reloads right after.
    toast.success(scanned.text)
    notice.value = { text: scanned.text }
    router.replace(withoutDone(route.fullPath))
    return
  }
  if (!done) {
    if (route.query.done) router.replace(withoutDone(route.fullPath))
    return
  }
  notice.value = {
    text:
      done.doctype === 'Purchase Order'
        ? __('Purchase {0} saved.', [done.name])
        : __('{0} saved.', [done.name]),
    to:
      done.doctype === 'Purchase Order'
        ? { name: 'CompraOrden', params: { name: done.name } }
        : { name: 'CompraSolicitud', params: { name: done.name } },
    link: __('Open in Compras'),
  }
  router.replace(withoutDone(route.fullPath))
}
// Just created from «Nuevo producto» (`creado=1`): say so, offer its minimum
// first (who keeps the catalog: one store opens it, several lead to them),
// then the next product in the same group, and drop the flag so a reload
// stays quiet.
function handleCreated() {
  if (route.query.creado !== '1') return
  const grupo = product.value?.item_group || ''
  const stores =
    minimos.value && reorderInfo.value?.can_edit ? reorderStores.value : []
  notice.value = {
    text: __(
      'Product created. Next, add its photo, labels or stock.',
      null,
      'Productos',
    ),
    action: stores.length
      ? {
          label: __('Set minimum', null, 'Productos'),
          run: () =>
            stores.length === 1
              ? openMinimum(stores[0].warehouse)
              : scrollToStores(),
        }
      : null,
    to: { name: 'ProductoNuevo', query: grupo ? { grupo } : {} },
    link: __('Create another', null, 'Productos'),
  }
  const query = { ...route.query }
  delete query.creado
  router.replace({ name: 'Producto', params: route.params, query })
}

watch(
  () => props.item,
  async () => {
    // A read owed to the last product: this one reads anew below.
    readOwed = false
    data.value = null
    notice.value = null
    minimo.open = false
    minimo.warehouse = ''
    minimo.avisame = false
    avisameStore.value = ''
    photoBroken.value = false
    salesAll.value = false
    unitsAll.value = false
    // The stand-in became the real product: it opens as a visit would.
    if (standIn) {
      standIn = false
      return opened()
    }
    await load()
  },
)
// A price, a sale or an edit by someone else shows up without a reload;
// never under the worker's hands (an open dialog or sheet keeps its input).
const socket = getCurrentInstance()?.appContext.config.globalProperties.$socket
useLiveWatch(
  hoyLive(socket),
  ['Item', 'Item Price', 'Stock Ledger Entry'],
  (batch) => {
    // The echo of this page's own write (announced, or found by the hub's
    // minute check): its answer already painted it, so the page counts as read.
    if (
      (!batch || ['change', 'reconcile'].includes(batch.reason)) &&
      (echoing || Date.now() - lastWrite < OWN_ECHO_MS)
    )
      return true
    if (!boot.value?.enabled || !readGate.admit(batch)) return
    if (!data.value) return
    if (
      priceOpen.value ||
      editOpen.value ||
      countOpen.value ||
      ajustarOpen.value ||
      mermaOpen.value ||
      avisameOpen.value ||
      minimo.open ||
      request.open
    )
      return
    load({ quiet: true })
    if (isTemplate.value) variantGrid.value?.refresh()
  },
  { minIntervalMs: 10000 },
)
onMounted(() => {
  if (!standIn) opened()
})
async function opened() {
  await loadProductosBoot()
  if (!boot.value?.enabled) {
    guard.value = {
      title: __('Productos is not available'),
      detail:
        boot.value?.reason ||
        __('Ask your manager for permission to read items, then retry.'),
    }
    return
  }
  handleDone()
  await load()
  handleCreated()
  openRequested()
}
</script>
