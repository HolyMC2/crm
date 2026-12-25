<template>
  <!-- Storefront Profile settings (doco storefront_profile_settings): home shelf,
       checkout reassurance note, campaign style, home categories, and public price
       policy. Own independent read so it never blocks the address or steps; hidden
       where there is no shop or read permission. -->
  <div
    v-if="view"
    id="cuenta-tienda-perfil"
    class="scroll-mt-16 space-y-5 border-t border-outline-gray-1 py-4"
    data-testid="tienda-perfil"
  >
    <div class="space-y-1.5">
      <label
        for="tienda-fila-origen"
        class="block text-base font-semibold text-ink-gray-9"
      >
        {{ __('Home page shelf', null, 'Cuenta') }}
      </label>
      <p class="text-sm text-ink-gray-7">
        {{
          __(
            'Choose what fills the main product row on your store’s home page.',
            null,
            'Cuenta',
          )
        }}
      </p>
      <div class="flex max-w-lg flex-wrap gap-2 pt-1">
        <select
          id="tienda-fila-origen"
          v-model="source"
          :disabled="!view.canChange || saving"
          class="h-11 min-w-0 flex-1 basis-48 rounded-6 border-0 bg-surface-gray-2 px-3 text-base text-ink-gray-9 focus:ring-0"
          data-testid="tienda-fila-origen"
        >
          <option value="featured">
            {{ __('Featured items', null, 'Cuenta') }}
          </option>
          <option value="item_group">
            {{ __('A category', null, 'Cuenta') }}
          </option>
        </select>
        <select
          v-if="source === 'item_group'"
          id="tienda-fila-categoria"
          v-model="group"
          :disabled="!view.canChange || saving"
          :aria-label="__('Category for the home shelf', null, 'Cuenta')"
          class="h-11 min-w-0 flex-1 basis-48 rounded-6 border-0 bg-surface-gray-2 px-3 text-base text-ink-gray-9 focus:ring-0"
          data-testid="tienda-fila-categoria"
        >
          <option value="">
            {{ __('Choose a category', null, 'Cuenta') }}
          </option>
          <option v-for="item in view.groups" :key="item" :value="item">
            {{ item }}
          </option>
        </select>
      </div>
    </div>

    <div class="space-y-1.5">
      <label
        for="tienda-nota-pago"
        class="block text-base font-semibold text-ink-gray-9"
      >
        {{ __('Checkout and order-status note', null, 'Cuenta') }}
      </label>
      <p class="text-sm text-ink-gray-7">
        {{
          __(
            'Optional short note buyers see at checkout and on their order status.',
            null,
            'Cuenta',
          )
        }}
      </p>
      <textarea
        id="tienda-nota-pago"
        v-model="note"
        rows="2"
        maxlength="280"
        :disabled="!view.canChange || saving"
        :placeholder="
          __(
            'For example: discreet packaging or delivery warranty',
            null,
            'Cuenta',
          )
        "
        class="w-full max-w-lg rounded-6 border-0 bg-surface-gray-2 px-3 py-2 text-base text-ink-gray-9 focus:ring-0"
        data-testid="tienda-nota-pago"
      />
      <p class="text-xs text-ink-gray-6">{{ note.length }}/280</p>
    </div>

    <div class="space-y-1.5 border-t border-outline-gray-1 pt-4">
      <label
        for="tienda-estilo-campana"
        class="block text-base font-semibold text-ink-gray-9"
      >
        {{ __('Campaign style', null, 'Cuenta') }}
      </label>
      <p class="text-sm text-ink-gray-7">
        {{
          __(
            'Optional visual look for your home page and storefront.',
            null,
            'Cuenta',
          )
        }}
      </p>
      <select
        id="tienda-estilo-campana"
        v-model="campaignTheme"
        :disabled="!view.canChange || saving"
        class="h-11 w-full max-w-xs rounded-6 border-0 bg-surface-gray-2 px-3 text-base text-ink-gray-9 focus:ring-0"
        data-testid="tienda-estilo-campana"
      >
        <option value="">
          {{ __('Standard', null, 'Cuenta') }}
        </option>
        <option value="azul">
          {{ __('Blue campaign', null, 'Cuenta') }}
        </option>
      </select>
    </div>

    <div class="space-y-3 border-t border-outline-gray-1 pt-4">
      <div class="space-y-1.5">
        <label
          for="tienda-titulo-categorias"
          class="block text-base font-semibold text-ink-gray-9"
        >
          {{ __('Home categories heading', null, 'Cuenta') }}
        </label>
        <p class="text-sm text-ink-gray-7">
          {{
            __(
              'Optional title above the category grid on your home page.',
              null,
              'Cuenta',
            )
          }}
        </p>
        <input
          id="tienda-titulo-categorias"
          v-model="categoriesTitle"
          type="text"
          maxlength="80"
          :disabled="!view.canChange || saving"
          :placeholder="__('Shop by category', null, 'Cuenta')"
          class="h-11 w-full max-w-lg rounded-6 border-0 bg-surface-gray-2 px-3 text-base text-ink-gray-9 focus:ring-0"
          data-testid="tienda-titulo-categorias"
        />
      </div>

      <div class="space-y-1.5">
        <label
          for="tienda-categorias-inicio"
          class="block text-base font-semibold text-ink-gray-9"
        >
          {{ __('Featured home categories', null, 'Cuenta') }}
        </label>
        <p class="text-sm text-ink-gray-7">
          {{
            __(
              'Categories shown first on your home page, one per line (up to 8). Leave empty for automatic order.',
              null,
              'Cuenta',
            )
          }}
        </p>
        <textarea
          id="tienda-categorias-inicio"
          v-model="featuredCategoriesText"
          rows="3"
          :disabled="!view.canChange || saving"
          class="w-full max-w-lg rounded-6 border-0 bg-surface-gray-2 px-3 py-2 text-base text-ink-gray-9 focus:ring-0"
          data-testid="tienda-categorias-inicio"
        />
      </div>
    </div>

    <div class="space-y-3 border-t border-outline-gray-1 pt-4">
      <label class="flex min-h-11 items-start gap-3">
        <input
          id="tienda-precios-restringidos"
          v-model="restrictPublicPrices"
          type="checkbox"
          :disabled="!view.canChange || saving"
          class="mt-1 size-5 rounded border-outline-gray-3"
          data-testid="tienda-precios-restringidos"
        />
        <span class="min-w-0 flex-1">
          <span class="block text-base font-semibold text-ink-gray-9">
            {{ __('Show prices only in selected categories', null, 'Cuenta') }}
          </span>
          <span class="block text-sm text-ink-gray-7">
            {{
              __(
                'Only chosen categories show prices and allow online checkout; everything else asks for a WhatsApp quote.',
                null,
                'Cuenta',
              )
            }}
          </span>
        </span>
      </label>

      <div v-if="restrictPublicPrices" class="space-y-3 pl-8">
        <div class="space-y-1.5">
          <label
            for="tienda-categorias-precio"
            class="block text-sm font-semibold text-ink-gray-9"
          >
            {{ __('Categories with public prices', null, 'Cuenta') }}
          </label>
          <textarea
            id="tienda-categorias-precio"
            v-model="retailPriceGroupsText"
            rows="3"
            :disabled="!view.canChange || saving"
            :placeholder="__('One category per line', null, 'Cuenta')"
            class="w-full max-w-lg rounded-6 border-0 bg-surface-gray-2 px-3 py-2 text-base text-ink-gray-9 focus:ring-0"
            data-testid="tienda-categorias-precio"
          />
        </div>

        <div class="space-y-1.5">
          <label
            for="tienda-categorias-cotizacion"
            class="block text-sm font-semibold text-ink-gray-9"
          >
            {{ __('Quote-only categories', null, 'Cuenta') }}
          </label>
          <textarea
            id="tienda-categorias-cotizacion"
            v-model="quoteOnlyGroupsText"
            rows="3"
            :disabled="!view.canChange || saving"
            :placeholder="__('One category per line', null, 'Cuenta')"
            class="w-full max-w-lg rounded-6 border-0 bg-surface-gray-2 px-3 py-2 text-base text-ink-gray-9 focus:ring-0"
            data-testid="tienda-categorias-cotizacion"
          />
        </div>

        <label class="flex min-h-11 items-start gap-3">
          <input
            id="tienda-solo-precio-lista"
            v-model="hidePublicDiscounts"
            type="checkbox"
            :disabled="!view.canChange || saving"
            class="mt-1 size-5 rounded border-outline-gray-3"
            data-testid="tienda-solo-precio-lista"
          />
          <span class="min-w-0 flex-1">
            <span class="block text-sm font-semibold text-ink-gray-9">
              {{ __('Show list prices only online', null, 'Cuenta') }}
            </span>
            <span class="block text-sm text-ink-gray-7">
              {{
                __(
                  'Hides automatic discounts and crossed-out prices in your online store.',
                  null,
                  'Cuenta',
                )
              }}
            </span>
          </span>
        </label>
      </div>
    </div>

    <div v-if="view.canChange" class="flex flex-wrap items-center gap-2">
      <Button
        variant="solid"
        class="min-h-11 max-sm:w-full"
        :label="__('Save', null, 'Cuenta')"
        :loading="saving"
        :disabled="!canSave"
        data-testid="tienda-perfil-guardar"
        @click="save"
      />
    </div>
    <p
      v-else
      class="text-sm text-ink-gray-6"
      data-testid="tienda-perfil-solo-ver"
    >
      {{ __('Whoever runs the system can change it.', null, 'Cuenta') }}
    </p>
  </div>
</template>
<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import { Button, toast } from 'frappe-ui'
import { errorText } from '@/utils/errorText'
import { saveStorefrontProfileSettings, storefrontProfileSettings } from './api'
import { parseCategoryLines, profileSettingsView } from './tiendaEnLinea'

const view = ref(null)
const source = ref('featured')
const group = ref('')
const note = ref('')
const campaignTheme = ref('')
const categoriesTitle = ref('')
const featuredCategoriesText = ref('')
const restrictPublicPrices = ref(false)
const retailPriceGroupsText = ref('')
const quoteOnlyGroupsText = ref('')
const hidePublicDiscounts = ref(false)
const saving = ref(false)
let alive = true
onBeforeUnmount(() => {
  alive = false
})

function sameList(a, b) {
  return a.length === b.length && a.every((item, idx) => item === b[idx])
}

function sync(parsed) {
  view.value = parsed
  if (!parsed) return
  source.value = parsed.source
  group.value = parsed.group
  note.value = parsed.note
  campaignTheme.value = parsed.campaignTheme
  categoriesTitle.value = parsed.categoriesTitle
  featuredCategoriesText.value = parsed.featuredCategories.join('\n')
  restrictPublicPrices.value = parsed.restrictPublicPrices
  retailPriceGroupsText.value = parsed.retailPriceGroups.join('\n')
  quoteOnlyGroupsText.value = parsed.quoteOnlyGroups.join('\n')
  hidePublicDiscounts.value = parsed.hidePublicDiscounts
}

const featuredCategories = computed(() =>
  parseCategoryLines(featuredCategoriesText.value, 8),
)
const retailPriceGroups = computed(() =>
  parseCategoryLines(retailPriceGroupsText.value, 50),
)
const quoteOnlyGroups = computed(() =>
  parseCategoryLines(quoteOnlyGroupsText.value, 50),
)

const dirty = computed(() => {
  if (!view.value) return false
  return (
    source.value !== view.value.source ||
    group.value.trim() !== view.value.group ||
    note.value.trim() !== view.value.note ||
    campaignTheme.value !== view.value.campaignTheme ||
    categoriesTitle.value.trim() !== view.value.categoriesTitle ||
    !sameList(featuredCategories.value, view.value.featuredCategories) ||
    restrictPublicPrices.value !== view.value.restrictPublicPrices ||
    !sameList(retailPriceGroups.value, view.value.retailPriceGroups) ||
    !sameList(quoteOnlyGroups.value, view.value.quoteOnlyGroups) ||
    hidePublicDiscounts.value !== view.value.hidePublicDiscounts
  )
})

const canSave = computed(() => {
  if (!view.value?.canChange || saving.value || !dirty.value) return false
  if (source.value === 'item_group' && !group.value.trim()) return false
  return true
})

async function load() {
  try {
    const out = await storefrontProfileSettings()
    if (alive) sync(profileSettingsView(out))
  } catch {
    // Hidden when this user does not read storefront settings or the cell predates it.
  }
}
load()

async function save() {
  if (!canSave.value) return
  saving.value = true
  try {
    const out = await saveStorefrontProfileSettings({
      featured_source: source.value,
      featured_group: source.value === 'item_group' ? group.value.trim() : '',
      checkout_note: note.value.trim(),
      campaign_theme: campaignTheme.value,
      categories_title: categoriesTitle.value.trim(),
      featured_categories: featuredCategories.value,
      restrict_public_prices: restrictPublicPrices.value ? 1 : 0,
      retail_price_groups: retailPriceGroups.value,
      quote_only_groups: quoteOnlyGroups.value,
      hide_public_discounts: hidePublicDiscounts.value ? 1 : 0,
    })
    if (!alive) return
    const parsed = profileSettingsView(out)
    if (parsed) sync(parsed)
    toast.success(__('Store settings saved.', null, 'Cuenta'))
  } catch (error) {
    if (!alive) return
    toast.error(
      errorText(error, __('It did not change. Try again.', null, 'Cuenta')),
    )
  } finally {
    saving.value = false
  }
}
</script>
