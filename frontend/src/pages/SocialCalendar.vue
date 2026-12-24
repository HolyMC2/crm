<!--
  Social — content calendar + composer (MA-23, S5). Page SHELL after the W6 B0
  decompose: toolbar + view switch + the manager-only AI composer and branch-onboarding
  modals, delegating the month grid to CalendarGrid, the métricas view to MetricsPanel
  and the create/edit dialog to SocialComposer. Shared calendar data (resources, month
  nav, shop selector) lives in the useSocialCalendar composable. Behavior is unchanged
  from the former 1121-line monolith — this is a pure structural refactor.
  Data: doco_marketing.api.social.* + services/social.publish.
-->
<template>
  <div
    class="scb flex min-h-0 w-full flex-1 flex-col overflow-y-auto bg-surface-gray-2"
  >
    <!-- toolbar -->
    <div
      class="flex min-h-13 flex-none flex-wrap items-center justify-between gap-y-2 border-b border-outline-gray-1 bg-surface-base px-5 py-2"
    >
      <div class="flex flex-wrap items-center gap-3 gap-y-2">
        <span class="text-[0.9375rem] font-bold text-ink-gray-9">{{
          __('Social')
        }}</span>
        <div
          class="flex overflow-hidden rounded-6 border border-outline-gray-2 text-[0.71875rem] font-semibold"
        >
          <button
            class="px-2.5 py-1"
            :class="
              view === 'calendar'
                ? 'bg-surface-gray-10 text-ink-base'
                : 'text-ink-gray-6'
            "
            @click="view = 'calendar'"
          >
            {{ __('Calendario') }}
          </button>
          <button
            class="px-2.5 py-1"
            :class="
              view === 'metrics'
                ? 'bg-surface-gray-10 text-ink-base'
                : 'text-ink-gray-6'
            "
            @click="showMetrics"
          >
            {{ __('Métricas') }}
          </button>
        </div>
        <select
          v-if="isManager || shopOptions.length > 1"
          v-model="shop"
          class="fld rounded-6 border border-outline-gray-2 px-2 py-1 text-[0.75rem] font-semibold"
          :title="__('Filtrar por sucursal')"
          @change="onShopChange"
        >
          <option v-if="isManager" value="">
            {{ __('Todas las sucursales') }}
          </option>
          <option v-for="s in shopOptions" :key="s.name" :value="s.name">
            {{ s.shop_name }}
          </option>
        </select>
        <template v-if="view === 'calendar'">
          <div
            v-if="!isMobile"
            class="flex overflow-hidden rounded-6 border border-outline-gray-2 text-[0.6875rem] font-semibold"
          >
            <button
              v-for="cv in CAL_VIEWS"
              :key="cv.key"
              class="px-2 py-1"
              :class="
                calView === cv.key
                  ? 'bg-surface-gray-10 text-ink-base'
                  : 'text-ink-gray-6'
              "
              @click="calView = cv.key"
            >
              {{ cv.label }}
            </button>
          </div>
          <div class="flex items-center gap-1">
            <button
              class="rounded-5 px-1.5 py-1 text-ink-gray-6 hover:bg-surface-gray-2"
              @click="shift(-1)"
            >
              ‹
            </button>
            <span
              class="min-w-[140px] text-center text-[0.8125rem] font-semibold capitalize text-ink-gray-8"
              >{{ rangeLabel }}</span
            >
            <button
              class="rounded-5 px-1.5 py-1 text-ink-gray-6 hover:bg-surface-gray-2"
              @click="shift(1)"
            >
              ›
            </button>
          </div>
        </template>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <router-link
          to="/social/evergreen"
          class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.78125rem] font-semibold text-ink-gray-7 hover:bg-surface-gray-2"
          :title="__('Publicaciones evergreen reutilizables')"
        >
          🌲 {{ __('Biblioteca') }}
        </router-link>
        <router-link
          to="/social/mentions"
          class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.78125rem] font-semibold text-ink-gray-7 hover:bg-surface-gray-2"
          :title="__('Menciones entrantes de clientes')"
        >
          💬 {{ __('Menciones') }}
        </router-link>
        <button
          v-if="isManager"
          class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.78125rem] font-semibold text-ink-gray-7 hover:bg-surface-gray-2"
          :title="__('Un post del taller cada día, revisado por tu equipo')"
          data-testid="open-taller-daily"
          @click="openDaily"
        >
          🔧 {{ __('Post diario') }}
        </button>
        <button
          v-if="isManager"
          class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.78125rem] font-semibold text-ink-gray-7 hover:bg-surface-gray-2"
          :title="__('Asignar empleados a sucursales')"
          @click="openShops"
        >
          🏪 {{ __('Sucursales') }}
        </button>
        <LinkPageDoor v-if="isManager" :shop="shop" />
        <button
          v-if="isManager"
          class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.78125rem] font-semibold text-ink-gray-7 disabled:opacity-50"
          :disabled="bulkBusy"
          :title="__('Un borrador IA por cada sucursal, desde su inventario')"
          @click="bulkDraft"
        >
          {{ bulkBusy ? __('✨ generando…') : __('✨ IA · todas') }}
        </button>
        <button
          class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.78125rem] font-semibold text-ink-gray-7 disabled:opacity-50"
          :disabled="composeBusy"
          :title="__('Compositor IA: tipo, temporada, brief y ejemplo')"
          @click="openAiComposer"
        >
          {{ composeBusy ? __('✨ generando…') : __('✨ Borrador IA') }}
        </button>
        <button
          class="rounded-6 px-3 py-1.5 text-[0.78125rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]"
          @click="openNewPost()"
        >
          + {{ __('Nueva publicación') }}
        </button>
      </div>
    </div>

    <!-- posts in my Pendientes (post diario, «Pedir revisión») — what I do first -->
    <div
      v-if="myReviews.length"
      class="flex flex-none flex-wrap items-center gap-1.5 border-b border-outline-gray-1 bg-surface-base px-4 py-2"
      role="status"
      data-testid="my-reviews"
    >
      <span class="text-[0.75rem] font-bold text-ink-gray-9"
        >{{ __('Te toca') }} ({{ myReviews.length }}):</span
      >
      <button
        v-for="p in myReviews.slice(0, 6)"
        :key="p.name"
        class="press min-h-8 max-w-[220px] truncate rounded-6 bg-surface-gray-2 px-2.5 text-[0.75rem] font-medium text-ink-gray-8"
        @click="openEditPost(p)"
      >
        {{ p.title || p.name }}
      </button>
    </div>
    <!-- ⏳ pendientes de aprobación — surfaced instead of buried in the grid -->
    <div
      v-if="pendingPosts.length"
      class="flex flex-none flex-wrap items-center gap-1.5 border-b border-outline-gray-1 bg-surface-amber-1 px-4 py-2 dark:bg-amber-300/10"
      role="status"
    >
      <span
        class="text-[0.71875rem] font-bold text-ink-amber-9 dark:text-amber-200"
        >⏳ {{ __('Por aprobar') }} ({{ pendingPosts.length }}):</span
      >
      <button
        v-for="p in pendingPosts.slice(0, 6)"
        :key="p.name"
        class="press max-w-[180px] truncate rounded-5 bg-surface-base px-2 py-0.5 text-[0.6875rem] font-medium text-ink-gray-8"
        @click="openEditPost(p)"
      >
        {{ p.title || p.name }}
      </button>
      <span
        v-if="pendingPosts.length > 6"
        class="text-[0.6875rem] text-ink-amber-9"
        >+{{ pendingPosts.length - 6 }}</span
      >
    </div>

    <!-- filter chips (pillar / status / channel family) — client-side, combinable -->
    <div
      v-if="
        view === 'calendar' &&
        (visiblePillars.length || visibleStatuses.length || hasFamilies)
      "
      class="flex flex-none flex-wrap items-center gap-1.5 border-b border-outline-gray-1 bg-surface-base px-4 py-2 text-[0.6875rem]"
    >
      <button
        v-for="pl in visiblePillars"
        :key="'k' + pl.kind"
        class="rounded-full border px-2 py-0.5 font-medium"
        :class="
          filterKinds.includes(pl.kind)
            ? pl.chip +
              ' border-transparent ring-1 ring-gray-400 dark:ring-gray-500'
            : 'border-outline-gray-2 text-ink-gray-6'
        "
        @click="toggleFilter('kind', pl.kind)"
      >
        {{ pl.emoji }} {{ pl.kind }} · {{ filterCounts.kinds[pl.kind] }}
      </button>
      <span
        v-if="visiblePillars.length && visibleStatuses.length"
        class="text-ink-gray-3"
        >|</span
      >
      <button
        v-for="st in visibleStatuses"
        :key="'s' + st"
        class="rounded-full border px-2 py-0.5 font-medium"
        :class="
          filterStatuses.includes(st)
            ? chip(st) +
              ' border-transparent ring-1 ring-gray-400 dark:ring-gray-500'
            : 'border-outline-gray-2 text-ink-gray-6'
        "
        @click="toggleFilter('status', st)"
      >
        {{ statusLabel(st) }} · {{ filterCounts.statuses[st] }}
      </button>
      <span v-if="visibleStatuses.length && hasFamilies" class="text-ink-gray-3"
        >|</span
      >
      <button
        v-for="fam in CHANNEL_FAMILIES.filter(
          (f) => filterCounts.families[f.key],
        )"
        :key="'f' + fam.key"
        class="rounded-full border px-2 py-0.5 font-medium"
        :class="
          filterFamilies.includes(fam.key)
            ? 'border-transparent bg-surface-gray-3 text-ink-gray-8 ring-1 ring-gray-400 dark:ring-gray-500'
            : 'border-outline-gray-2 text-ink-gray-6'
        "
        @click="toggleFilter('family', fam.key)"
      >
        {{ fam.emoji }} {{ fam.label }} · {{ filterCounts.families[fam.key] }}
      </button>
      <button
        v-if="activeFilterCount"
        class="ml-auto rounded-full px-2 py-0.5 font-semibold text-ink-gray-5 hover:text-ink-gray-8"
        @click="clearFilters"
      >
        ✕ {{ __('Limpiar') }} ({{ activeFilterCount }})
      </button>
    </div>

    <!-- fetch robustness: a failed load gets a visible banner + retry, never a silently empty grid -->
    <div
      v-if="view === 'calendar' && cal.error"
      class="flex flex-none items-center gap-2 border-b border-outline-gray-1 bg-surface-red-1 px-4 py-2 text-[0.75rem] text-ink-red-8"
      role="alert"
    >
      <span>⚠ {{ __('No se pudo cargar el calendario.') }}</span>
      <button
        class="rounded-5 border border-outline-gray-2 bg-surface-base px-2 py-0.5 text-[0.6875rem] font-semibold text-ink-gray-7"
        @click="cal.reload()"
      >
        {{ __('Reintentar') }}
      </button>
    </div>
    <div
      v-else-if="view === 'calendar' && cal.loading && !cal.data"
      class="flex flex-none items-center gap-1.5 px-4 py-2 text-[0.75rem] text-ink-gray-5"
    >
      <LoadingIndicator class="size-3.5" /> {{ __('Cargando calendario…') }}
    </div>

    <!-- calendar (grid + tray) OR métricas -->
    <CalendarGrid
      v-if="view === 'calendar'"
      :days="days"
      :posts-by-day="postsByDay"
      :agenda-days="agendaDays"
      :drafts="visibleDrafts"
      :cal-view="effectiveView"
      :season-by-day="seasonByDay"
      :today-key="todayKey"
      :shop-label="!shop && shopOptions.length > 1 ? shopLabel : null"
      @open-new="openNewPost"
      @open-edit="openEditPost"
      @plan="planPost"
      @reschedule="onReschedule"
    />
    <MetricsPanel v-else :shop="shop" />

    <!-- AI composer (MA-31 W4): full brief-driven menu replacing the old
         signal dropdown. Generates a Pending-Approval draft and drops the
         operator into the normal edit/Aprobar modal below. -->
    <component
      :is="isMobile ? BottomSheet : Dialog"
      v-model:open="showAiComposer"
      v-bind="isMobile ? {} : { bare: true, size: '2xl' }"
    >
      <div
        class="flex flex-col bg-surface-base"
        :class="
          isMobile ? 'h-full min-h-0' : 'max-h-[86vh] overflow-hidden rounded-7'
        "
      >
        <div
          class="flex items-center justify-between border-b border-outline-gray-1 px-4 py-3"
        >
          <span class="text-[0.875rem] font-bold text-ink-gray-9"
            >✨ {{ __('Compositor IA') }}</span
          >
          <!-- brand kit mini-panel: the palette + rules the generator is bound to -->
          <div
            v-if="composeOpts?.brand_kit"
            class="flex items-center gap-1.5 text-[0.6875rem] text-ink-gray-6"
          >
            <span
              v-for="c in [
                composeOpts.brand_kit.brand_primary_color,
                composeOpts.brand_kit.brand_secondary_color,
                composeOpts.brand_kit.brand_accent_color,
              ].filter(Boolean)"
              :key="c"
              class="inline-block size-3.5 rounded-full border border-outline-gray-2"
              :style="{ background: c }"
              :title="c"
            />
            <span
              v-if="composeOpts.brand_kit.brand_tagline"
              class="max-w-[180px] truncate italic"
              >«{{ composeOpts.brand_kit.brand_tagline }}»</span
            >
          </div>
        </div>
        <div class="flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5">
          <!-- pillar -->
          <div class="flex gap-2">
            <button
              class="rounded-6 border px-3 py-2 text-sm"
              :class="
                composeMode === 'editorial'
                  ? 'border-blue-500'
                  : 'border-outline-gray-2'
              "
              @click="composeMode = 'editorial'"
            >
              {{ __('Publicación editorial') }}
            </button>
            <button
              class="rounded-6 border px-3 py-2 text-sm"
              :class="
                composeMode === 'catalog'
                  ? 'border-blue-500'
                  : 'border-outline-gray-2'
              "
              @click="composeMode = 'catalog'"
            >
              {{ __('Catálogo / muchas fotos') }}
            </button>
          </div>
          <SocialCatalogGenerator
            v-if="composeMode === 'catalog'"
            :shop="shop"
            :options="composeOpts"
            @created="catalogCreated"
          />
          <template v-else>
            <div>
              <div
                class="mb-1 text-[0.71875rem] font-bold uppercase tracking-wide text-ink-gray-5"
              >
                {{ __('Tipo de publicación') }}
              </div>
              <div class="flex flex-wrap gap-1.5">
                <button
                  v-for="k in composeOpts?.kinds || []"
                  :key="k"
                  type="button"
                  class="rounded-full border px-3 py-1 text-[0.75rem] font-semibold"
                  :class="
                    composeForm.post_kind === k
                      ? 'border-transparent bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)]'
                      : 'border-outline-gray-2 text-ink-gray-7 hover:bg-surface-gray-2'
                  "
                  @click="composeForm.post_kind = k"
                >
                  {{ KIND_EMOJI[k] || '' }} {{ k }}
                </button>
              </div>
            </div>
            <!-- season: auto-suggested, clearable -->
            <div>
              <div
                class="mb-1 text-[0.71875rem] font-bold uppercase tracking-wide text-ink-gray-5"
              >
                {{ __('Temporada') }}
              </div>
              <div class="flex flex-wrap items-center gap-1.5">
                <button
                  v-if="
                    suggestedSeason &&
                    composeForm.season !== suggestedSeason.name
                  "
                  type="button"
                  class="rounded-full border border-dashed border-outline-gray-3 px-3 py-1 text-[0.75rem] text-ink-gray-6 hover:bg-surface-gray-2"
                  @click="composeForm.season = suggestedSeason.name"
                >
                  {{ suggestedSeason.emoji }} {{ suggestedSeason.name }} ·
                  {{ suggestedSeasonLabel }}
                </button>
                <select
                  v-model="composeForm.season"
                  class="fld rounded-6 border border-outline-gray-2 px-2 py-1 text-[0.78125rem]"
                >
                  <option :value="null">{{ __('Sin temporada') }}</option>
                  <option
                    v-for="s in composeOpts?.seasons || []"
                    :key="s.name"
                    :value="s.name"
                  >
                    {{ s.emoji }} {{ s.name }}
                  </option>
                </select>
              </div>
            </div>
            <div
              v-if="
                composeForm.post_kind === 'Producto' &&
                composeOpts?.collections?.length
              "
            >
              <label
                class="mb-1 block text-[0.71875rem] font-bold uppercase tracking-wide text-ink-gray-5"
                >{{ __('Colección de productos') }}</label
              >
              <select
                v-model="composeForm.collection"
                class="fld w-full rounded-6 border border-outline-gray-2 px-2 py-1.5 text-[0.78125rem]"
              >
                <option :value="null">
                  {{ __('Elegir un tema coherente del catálogo') }}
                </option>
                <option
                  v-for="c in composeOpts.collections"
                  :key="c.name"
                  :value="c.name"
                >
                  {{ c.title || c.name }}
                </option>
              </select>
              <p class="mt-1 text-[0.6875rem] text-ink-gray-5">
                {{
                  __(
                    'Solo productos de esta colección con stock en la sucursal. El brief puede precisar el tema.',
                  )
                }}
              </p>
            </div>
            <!-- brief -->
            <div>
              <div
                class="mb-1 text-[0.71875rem] font-bold uppercase tracking-wide text-ink-gray-5"
              >
                {{ __('Brief') }}
                <span
                  v-if="
                    ['Noticia', 'Testimonio'].includes(composeForm.post_kind)
                  "
                  class="text-ink-red-7"
                  >*</span
                >
              </div>
              <textarea
                v-model="composeForm.brief"
                rows="3"
                class="fld w-full rounded-6 border border-outline-gray-2 px-2.5 py-1.5 text-[0.8125rem]"
                :placeholder="briefPlaceholder"
              />
            </div>
            <!-- reference post few-shot picker -->
            <div v-if="(composeOpts?.recent_posts || []).length">
              <div
                class="mb-1 text-[0.71875rem] font-bold uppercase tracking-wide text-ink-gray-5"
              >
                {{ __('Imitar estilo de…') }}
                <span class="font-normal normal-case"
                  >({{ __('opcional') }})</span
                >
              </div>
              <div class="flex gap-2 overflow-x-auto pb-1">
                <button
                  v-for="p in composeOpts.recent_posts"
                  :key="p.name"
                  type="button"
                  class="w-[104px] flex-none overflow-hidden rounded-6 border text-left"
                  :class="
                    composeForm.reference_post === p.name
                      ? 'border-blue-500 dark:border-blue-400 ring-1 ring-blue-500 dark:ring-blue-400'
                      : 'border-outline-gray-2 hover:border-outline-gray-3'
                  "
                  @click="
                    composeForm.reference_post =
                      composeForm.reference_post === p.name ? null : p.name
                  "
                >
                  <img
                    v-if="p.thumb"
                    :src="p.thumb"
                    class="h-16 w-full object-cover"
                    loading="lazy"
                  />
                  <div
                    v-else
                    class="flex h-16 w-full items-center justify-center bg-surface-gray-2 text-[1.125rem]"
                  >
                    📝
                  </div>
                  <div
                    class="truncate px-1.5 py-1 text-[0.65625rem] leading-tight text-ink-gray-7"
                  >
                    {{ p.title || p.caption_head || p.name }}
                  </div>
                </button>
              </div>
            </div>
            <!-- media source -->
            <div>
              <div
                class="mb-1 text-[0.71875rem] font-bold uppercase tracking-wide text-ink-gray-5"
              >
                {{ __('Imagen') }}
              </div>
              <div
                class="flex flex-wrap gap-x-4 gap-y-1 text-[0.78125rem] text-ink-gray-8"
              >
                <label class="flex items-center gap-1.5"
                  ><input
                    v-model="composeForm.media_mode"
                    type="radio"
                    value="products"
                  />
                  {{ __('Fotos de productos') }}</label
                >
                <label
                  class="flex items-center gap-1.5"
                  :class="{ 'opacity-40': !composeForm.reference_post }"
                >
                  <input
                    v-model="composeForm.media_mode"
                    type="radio"
                    value="reference"
                    :disabled="!composeForm.reference_post"
                  />
                  {{ __('Reusar las del ejemplo') }}
                </label>
                <label class="flex items-center gap-1.5"
                  ><input
                    v-model="composeForm.media_mode"
                    type="radio"
                    value="none"
                  />
                  {{ __('Sin imagen (la agrego después / Canva)') }}</label
                >
              </div>
            </div>
            <label
              class="flex items-center gap-1.5 text-[0.78125rem] text-ink-gray-8"
            >
              <input v-model="composeForm.evergreen" type="checkbox" /> 🌲
              {{ __('Marcar como evergreen (rotable si rinde bien)') }}
            </label>
          </template>
        </div>
        <div
          class="flex items-center justify-end gap-2 border-t border-outline-gray-1 px-4 py-3"
        >
          <button
            class="rounded-6 border border-outline-gray-2 px-3 py-1.5 text-[0.78125rem] font-semibold text-ink-gray-7"
            @click="showAiComposer = false"
          >
            {{ __('Cancelar') }}
          </button>
          <button
            v-if="composeMode === 'editorial'"
            class="rounded-6 px-4 py-1.5 text-[0.78125rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)] disabled:opacity-50"
            :disabled="
              composeBusy ||
              (['Noticia', 'Testimonio'].includes(composeForm.post_kind) &&
                !composeForm.brief.trim())
            "
            @click="generateCompose"
          >
            {{ composeBusy ? __('✨ Generando…') : __('✨ Generar borrador') }}
          </button>
        </div>
      </div>
    </component>

    <TallerDailySheet
      v-if="dailyMounted"
      v-model:open="showDaily"
      :shop-options="shopOptions"
      :initial-shop="shop"
      @saved="cal.reload()"
      @open-post="(name) => openEditPost({ name })"
    />

    <PostPlanSheet
      v-if="planned"
      v-model:open="showPlan"
      :post="planned"
      :shop-options="shopOptions"
      :duplicate="duplicatePost"
      @move="({ post, when }) => movePost(post, when)"
      @duplicated="onDuplicated"
    />

    <!-- composer modal (create/edit) -->
    <SocialComposer
      ref="composerRef"
      :shop="shop"
      :shop-options="shopOptions"
      :is-manager="isManager"
      :channels="channels"
      @reload="cal.reload()"
      @decided="paintPost"
    />

    <!-- sucursales / onboarding modal (D6, manager) -->
    <component
      :is="isMobile ? BottomSheet : Dialog"
      v-model:open="showShops"
      v-bind="isMobile ? {} : { bare: true, size: 'lg' }"
    >
      <div
        :class="
          isMobile
            ? 'flex h-full min-h-0 flex-col bg-surface-base'
            : 'overflow-hidden rounded-7 bg-surface-base'
        "
      >
        <div
          class="flex items-center justify-between border-b border-outline-gray-1 px-4 py-3"
        >
          <span class="text-[0.875rem] font-bold text-ink-gray-9">{{
            __('Sucursales y empleados')
          }}</span>
          <button
            class="text-ink-gray-5 hover:text-ink-gray-8"
            @click="showShops = false"
          >
            ✕
          </button>
        </div>
        <div
          class="overflow-y-auto p-4"
          :class="isMobile ? 'min-h-0 flex-1' : 'max-h-[68vh]'"
        >
          <label
            class="mb-1 block text-[0.6875rem] font-semibold text-ink-gray-6"
            >{{ __('Sucursal') }}</label
          >
          <select
            v-model="onbShop"
            class="fld mb-4 w-full rounded-5 border border-outline-gray-2 px-2 py-1.5 text-[0.8125rem]"
            @change="onOnbShopChange"
          >
            <option v-for="s in shopOptions" :key="s.name" :value="s.name">
              {{ s.shop_name }}
            </option>
          </select>

          <label
            class="mb-1 block text-[0.6875rem] font-semibold text-ink-gray-6"
            >{{ __('Empleados asignados') }}</label
          >
          <div
            v-if="!(employeesRes.data || []).length"
            class="mb-3 text-[0.75rem] text-ink-gray-4"
          >
            {{
              employeesRes.loading
                ? __('Cargando…')
                : __('Nadie asignado todavía.')
            }}
          </div>
          <div
            v-for="u in employeesRes.data || []"
            :key="u"
            class="mb-1.5 flex items-center justify-between rounded-5 bg-surface-gray-1 px-2.5 py-1.5"
          >
            <span class="text-[0.78125rem] text-ink-gray-8">{{ u }}</span>
            <button
              class="text-[0.6875rem] font-semibold text-ink-red-7 hover:underline disabled:opacity-50"
              :disabled="onbBusy"
              @click="unassignEmp(u)"
            >
              {{ __('Quitar') }}
            </button>
          </div>

          <label
            class="mb-1 mt-4 block text-[0.6875rem] font-semibold text-ink-gray-6"
            >{{ __('Agregar empleado') }}</label
          >
          <div class="flex items-center gap-2">
            <select
              v-model="newEmp"
              class="fld flex-1 rounded-5 border border-outline-gray-2 px-2 py-1.5 text-[0.8125rem]"
            >
              <option value="">{{ __('Elegir Marketing User…') }}</option>
              <option v-for="u in availableToAssign" :key="u" :value="u">
                {{ u }}
              </option>
            </select>
            <button
              class="rounded-6 px-3 py-1.5 text-[0.75rem] font-semibold bg-[var(--muelle-accent)] text-[var(--muelle-accent-ink)] disabled:opacity-50"
              :disabled="onbBusy || !newEmp"
              @click="assignEmp"
            >
              {{ __('Asignar') }}
            </button>
          </div>
          <p class="mt-3 text-[0.6875rem] text-ink-gray-4">
            {{
              __(
                'Solo aparecen usuarios con rol Marketing User. El gestor (Marketing Manager) ve todas las sucursales.',
              )
            }}
          </p>
        </div>
      </div>
    </component>
  </div>
</template>

<script setup>
import SocialCatalogGenerator from '@/components/doco/social/SocialCatalogGenerator.vue'
import {
  ref,
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  BottomSheet,
  Dialog,
  LoadingIndicator,
  createResource,
  call as frappeCall,
  toast,
} from 'frappe-ui'
import { isMobile } from '@/composables/breakpoint'
import { registerPageShortcuts } from '@/composables/shellKeyboard'
import {
  useSocialCalendar,
  KIND_EMOJI,
  PILLARS,
  STATUSES,
  STATUS_LABEL,
  CHANNEL_FAMILIES,
  chip,
} from '@/composables/socialCalendar'
import CalendarGrid from '@/components/doco/social/CalendarGrid.vue'
import LinkPageDoor from '@/components/doco/social/LinkPageDoor.vue'
import MetricsPanel from '@/components/doco/social/MetricsPanel.vue'
import SocialComposer from '@/components/doco/social/SocialComposer.vue'

// ── shared calendar data core (resources, month/week nav, filters, shop selector) ──
const sc = useSocialCalendar()
const {
  calView,
  rangeLabel,
  days,
  shift,
  todayKey,
  view,
  showMetrics,
  cal,
  postsByDay,
  pendingPosts,
  agendaDays,
  visibleDrafts,
  reschedulePost,
  movePost,
  duplicatePost,
  paintPost,
  seasonByDay,
  filterKinds,
  filterStatuses,
  filterFamilies,
  toggleFilter,
  clearFilters,
  activeFilterCount,
  filterCounts,
  channels,
  isManager,
  shopOptions,
  shopLabel,
  shop,
  onShopChange,
} = sc

// On a phone the month grid has no room: the agenda list is the calendar there.
const effectiveView = computed(() => (isMobile.value ? 'list' : calView.value))
// Posts in my Pendientes (post diario, «Pedir revisión»), any date.
const myReviews = computed(() => cal.data?.mine || [])

// «Post diario del taller» settings (managers); the sheet loads on its first open.
const TallerDailySheet = defineAsyncComponent(
  () => import('@/components/doco/social/TallerDailySheet.vue'),
)
const showDaily = ref(false)
const dailyMounted = ref(false)
function openDaily() {
  dailyMounted.value = true
  showDaily.value = true
}

// ?post=SP-… (Hoy, Pendientes, the Agenda, a notice) opens that post, then leaves
// the URL clean so back and a reload do not open it again.
const route = useRoute()
const router = useRouter()
async function followPost() {
  const name = route.query.post
  if (typeof name !== 'string' || !name) return
  const query = { ...route.query }
  delete query.post
  await router.replace({ query }).catch(() => {})
  await nextTick()
  openEditPost({ name })
}
onMounted(followPost)
watch(() => route.query.post, followPost)

// calendar sub-view toggle + filter-chip helpers (only surface values with posts)
const CAL_VIEWS = [
  { key: 'month', label: __('Mes') },
  { key: 'week', label: __('Semana') },
  { key: 'list', label: __('Lista') },
]
const statusLabel = (s) => STATUS_LABEL[s] || s
const visiblePillars = computed(() =>
  PILLARS.filter((p) => filterCounts.value.kinds[p.kind]),
)
const visibleStatuses = computed(() =>
  STATUSES.filter((s) => filterCounts.value.statuses[s]),
)
const hasFamilies = computed(() =>
  CHANNEL_FAMILIES.some((f) => filterCounts.value.families[f.key]),
)

const composerRef = ref(null)
function openNewPost(day) {
  composerRef.value?.openNew(day)
}
function openEditPost(p) {
  composerRef.value?.openEdit(p)
}
function onReschedule({ post, dayKey }) {
  reschedulePost(post, dayKey)
}

// «Mover a…» and «Duplicar» of one post; the sheet loads on its first open.
const PostPlanSheet = defineAsyncComponent(
  () => import('@/components/doco/social/PostPlanSheet.vue'),
)
const planned = ref(null)
const showPlan = ref(false)
function planPost(post) {
  planned.value = post
  showPlan.value = true
}
function onDuplicated(made) {
  if (made.length > 1) {
    toast.success(__('{0} borradores creados, sin fecha', [made.length]))
    return
  }
  const [draft] = made
  const several = shopOptions.value.length > 1
  toast.success(
    several
      ? __('Borrador creado en {0}, sin fecha', [shopLabel(draft.shop)])
      : __('Borrador creado, sin fecha'),
    { action: { label: __('Abrir'), onClick: () => openEditPost(draft) } },
  )
}
registerPageShortcuts(null, [
  { id: 'social.plan', keys: ['m'], description: __('Mover o duplicar') },
  {
    id: 'social.carry',
    keys: ['shift+←', 'shift+→', 'shift+↑', 'shift+↓'],
    description: __('Llevar la publicación a otro día'),
  },
])

const bulkBusy = ref(false)
async function bulkDraft() {
  bulkBusy.value = true
  try {
    const r = await frappeCall('doco_marketing.api.social.bulk_draft', {
      signal: 'new_arrivals',
      channels: JSON.stringify(['FB Feed']),
    })
    toast.success(__('Borradores IA creados') + ': ' + (r.drafted || []).length)
    if ((r.skipped || []).length)
      toast.info(__('Sin stock/IA') + ': ' + r.skipped.join(', '))
    cal.reload()
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudieron generar los borradores'))
  } finally {
    bulkBusy.value = false
  }
}

const showShops = ref(false)
const onbShop = ref('')
const onbBusy = ref(false)
const newEmp = ref('')
const assignableRes = createResource({
  url: 'doco_marketing.api.social.get_assignable_users',
  auto: false,
})
const employeesRes = createResource({
  url: 'doco_marketing.api.social.get_shop_employees',
  makeParams: () => ({ shop: onbShop.value }),
  auto: false,
})
const availableToAssign = computed(() =>
  (assignableRes.data || []).filter(
    (u) => !(employeesRes.data || []).includes(u),
  ),
)
function openShops() {
  onbShop.value = shopOptions.value[0]?.name || ''
  newEmp.value = ''
  showShops.value = true
  assignableRes.reload()
  if (onbShop.value) employeesRes.reload()
}
function onOnbShopChange() {
  newEmp.value = ''
  if (onbShop.value) employeesRes.reload()
}
async function assignEmp() {
  if (!newEmp.value || !onbShop.value) return
  onbBusy.value = true
  try {
    await frappeCall('doco_marketing.api.social.assign_employee', {
      user: newEmp.value,
      shop: onbShop.value,
    })
    toast.success(__('Asignado'))
    newEmp.value = ''
    employeesRes.reload()
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo asignar'))
  } finally {
    onbBusy.value = false
  }
}
async function unassignEmp(user) {
  onbBusy.value = true
  try {
    await frappeCall('doco_marketing.api.social.unassign_employee', {
      user,
      shop: onbShop.value,
    })
    toast.success(__('Quitado'))
    employeesRes.reload()
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo quitar'))
  } finally {
    onbBusy.value = false
  }
}

const showAiComposer = ref(false)
const composeBusy = ref(false)
const composeMode = ref('editorial')
const composeOpts = ref(null)
const composeForm = ref({
  post_kind: 'Producto',
  season: null,
  brief: '',
  collection: null,
  reference_post: null,
  media_mode: 'products',
  evergreen: false,
})

const suggestedSeason = computed(
  () =>
    composeOpts.value?.current_season ||
    composeOpts.value?.upcoming_season ||
    null,
)
const suggestedSeasonLabel = computed(() =>
  composeOpts.value?.current_season ? __('ahora') : __('se acerca'),
)
const briefPlaceholder = computed(
  () =>
    ({
      Producto: __(
        'Ej: baterías para iPhone; ayudar a consultar compatibilidad, sin prometer instalación',
      ),
      Servicio: __('Ej: destacar garantía por escrito en reparaciones'),
      Temporada: __('Ej: promo de temporada en accesorios seleccionados'),
      Noticia: __(
        'Obligatorio: el hecho a anunciar (nuevo horario, servicio, sucursal…)',
      ),
      Testimonio: __(
        'Obligatorio: la historia real del cliente, con sus palabras',
      ),
      Aviso: __('Ej: cerramos el lunes 3 por inventario'),
    })[composeForm.value.post_kind] || '',
)

async function openAiComposer() {
  showAiComposer.value = true
  try {
    composeOpts.value = await frappeCall(
      'doco_marketing.api.social.get_compose_options',
      {
        shop: shop.value || undefined,
      },
    )
    // Pre-fill the live season only for a Temporada-ish moment; never force it.
    if (composeOpts.value?.current_season && !composeForm.value.season)
      composeForm.value.season = null
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudieron cargar las opciones'))
  }
}

async function catalogCreated(result) {
  toast.success(
    `${result.names.length} ${__('borradores de catálogo creados')}`,
  )
  showAiComposer.value = false
  cal.reload()
  await openEditPost({ name: result.name })
}

async function generateCompose() {
  composeBusy.value = true
  try {
    const f = composeForm.value
    const r = await frappeCall('doco_marketing.api.social.compose_draft', {
      payload: JSON.stringify({
        shop: shop.value || undefined,
        post_kind: f.post_kind,
        season: f.season || undefined,
        brief: f.brief || '',
        collection:
          f.post_kind === 'Producto' ? f.collection || undefined : undefined,
        reference_post: f.reference_post || undefined,
        media_mode: f.media_mode,
        evergreen: f.evergreen ? 1 : 0,
        channels: ['FB Feed'],
      }),
    })
    toast.success(__('Borrador IA creado'))
    showAiComposer.value = false
    cal.reload()
    await openEditPost({ name: r.name }) // straight into the normal review/Aprobar view
  } catch (e) {
    toast.error(e?.messages?.[0] || __('No se pudo generar el borrador'))
  } finally {
    composeBusy.value = false
  }
}
</script>
