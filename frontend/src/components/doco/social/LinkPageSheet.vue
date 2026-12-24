<!--
  LinkPageSheet — the public page of the shop's links, arranged beside how it
  looks: order, hide and add links, turn it on, copy its address or its QR. One
  page for the business and, with several branches, one per branch. Every change
  is kept as it is made. Server: doco_marketing api/link_page.
-->
<template>
  <BottomSheet
    v-model:open="open"
    :title="__('Página de enlaces')"
    :fullscreen="full"
    layer="link-page"
    @update:fullscreen="(on) => (full = on)"
  >
    <template v-if="tool.pages.value.length > 1" #header>
      <FilterChips
        :class="full && !isMobile ? '-mx-9' : '-mx-4'"
        :model-value="tool.shop.value"
        :chips="chips"
        :deselectable="false"
        :label="__('Página')"
        data-testid="link-pages"
        @update:model-value="tool.read"
      />
    </template>

    <EmptyState
      v-if="tool.problem.value"
      state="error"
      :title="tool.problem.value"
      :action="__('Volver a intentar')"
      @action="tool.open(tool.shop.value)"
    />
    <EmptyState v-else-if="!page" state="loading" />
    <div
      v-else
      class="grid gap-3 pb-2 transition-opacity sm:grid-cols-[minmax(0,1fr)_minmax(0,17rem)] sm:gap-x-6"
      :class="tool.loading.value ? 'opacity-60' : ''"
    >
      <!-- On a phone the drawing stays in sight while the list scrolls under it. -->
      <div class="ui-link-head sticky top-0 z-10 flex gap-3 pb-1 sm:contents">
        <div
          class="relative h-44 w-[7rem] flex-none sm:sticky sm:top-0 sm:col-start-2 sm:row-span-3 sm:row-start-1 sm:h-[min(34rem,64dvh)] sm:w-full"
        >
          <LinkPagePreview :html="page.html" class="size-full" />
          <button
            type="button"
            class="press absolute inset-0 rounded-6 sm:hidden"
            :aria-label="__('Verla en grande')"
            :title="__('Verla en grande')"
            data-testid="link-preview-open"
            @click="big = true"
          />
        </div>
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <Switch
            :model-value="page.enabled"
            :label="page.enabled ? __('Encendida') : __('Apagada')"
            data-testid="link-page-on"
            @update:model-value="turn"
          />
          <a
            v-if="page.url"
            :href="page.enabled ? page.url : undefined"
            target="_blank"
            rel="noopener"
            class="line-clamp-2 break-words text-sm"
            :class="
              page.enabled ? 'text-ink-gray-9 underline' : 'text-ink-gray-6'
            "
            data-testid="link-page-url"
            >{{ addressText(page.url) }}</a
          >
          <div v-if="page.url" class="-ml-2 mt-auto flex sm:mt-0">
            <button
              v-for="way in ways"
              :key="way.icon"
              type="button"
              class="press flex size-11 items-center justify-center rounded-full text-ink-gray-7"
              :aria-label="way.label"
              :title="way.label"
              :data-testid="`link-page-${way.id}`"
              @click="way.run"
            >
              <span :class="[way.icon, 'size-5']" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div ref="scroller" class="min-w-0 sm:col-start-1">
        <ArrangeList
          list="links"
          :keys="keys"
          :item-of="itemOf"
          :hidden="hidden"
          hideable
          @update:keys="tool.order"
          @toggle="tool.toggle"
          @edit="edit"
        />
        <Button
          class="mt-2 min-h-11 w-full sm:w-auto"
          :label="
            page.room < 1 ? __('Ya no caben más enlaces') : __('Agregar enlace')
          "
          :disabled="page.room < 1"
          data-testid="link-add"
          @click="edit('')"
        >
          <template #prefix
            ><span class="lucide-plus size-4" aria-hidden="true"
          /></template>
        </Button>
      </div>
    </div>
  </BottomSheet>

  <BottomSheet v-model:open="editing" :title="form.title" layer="link-edit">
    <form id="link-edit" class="grid gap-3 pt-1" @submit.prevent="saveForm">
      <template v-if="form.custom">
        <Field
          v-model="form.label"
          :label="__('Qué dice')"
          :error="form.tried && !form.label.trim() ? __('Escríbelo') : ''"
          maxlength="60"
          data-testid="link-label"
        />
        <Field
          v-model="form.url"
          :label="__('Página que abre')"
          inputmode="url"
          autocapitalize="off"
          :placeholder="__('ejemplo.com/pagina')"
          :error="
            form.tried && !webAddress(form.url) ? __('No abre una página') : ''
          "
          data-testid="link-url"
        />
      </template>
      <Field
        v-else
        v-model="form.value"
        :label="FACTS[form.key]?.label"
        :inputmode="FACTS[form.key]?.phone ? 'tel' : undefined"
        data-testid="link-fact"
      />
      <template v-if="form.key === 'location'">
        <Field
          v-model="form.map"
          :label="__('Tu enlace del mapa')"
          inputmode="url"
          autocapitalize="off"
          :placeholder="__('Opcional')"
          :error="
            form.map.trim() && !webAddress(form.map)
              ? __('No abre una página')
              : ''
          "
          data-testid="link-map"
        />
        <a
          v-if="goes"
          :href="goes"
          target="_blank"
          rel="noopener"
          class="press inline-flex min-h-11 items-center gap-2 text-base text-ink-gray-9 underline"
          data-testid="link-goes"
        >
          <span class="lucide-external-link size-4" aria-hidden="true" />
          {{ __('Ver a dónde lleva') }}
        </a>
      </template>
    </form>
    <template #actions>
      <Button
        v-if="form.custom && form.key"
        :label="sure ? __('Quitar de la página') : __('Quitar')"
        data-testid="link-remove"
        @click="removeLink"
      />
      <Button
        variant="solid"
        type="submit"
        form="link-edit"
        :label="__('Guardar')"
        :loading="tool.saving.value"
        data-testid="link-save"
      />
    </template>
  </BottomSheet>

  <BottomSheet
    v-model:open="checking"
    :title="__('¿Aquí llegan tus clientes?')"
    layer="link-places"
  >
    <ListGroup tag="ul" data-testid="link-places">
      <li v-for="place in places" :key="place.name">
        <a
          :href="place.href"
          target="_blank"
          rel="noopener"
          class="state-layer flex min-h-14 items-center gap-3 px-4 py-2"
          :aria-label="__('Ver en el mapa: {0}', [place.where])"
        >
          <span class="min-w-0 flex-1">
            <span class="block text-base text-ink-gray-9">{{
              place.name
            }}</span>
            <span
              class="block break-words text-sm text-[var(--muelle-on-surface-variant)]"
              >{{ place.where }}</span
            >
          </span>
          <span
            class="lucide-external-link size-5 flex-none text-ink-gray-7"
            aria-hidden="true"
          />
        </a>
      </li>
    </ListGroup>
    <template #actions>
      <Button
        v-if="typeof byKey('location')?.fact === 'string'"
        :label="__('Corregir')"
        data-testid="link-places-fix"
        @click="fixPlace"
      />
      <Button
        variant="solid"
        :label="__('Encender la página')"
        data-testid="link-places-on"
        @click="turnOn"
      />
    </template>
  </BottomSheet>

  <BottomSheet
    v-model:open="big"
    :title="__('Así se ve')"
    :fullscreen="true"
    layer="link-preview"
  >
    <LinkPagePreview
      v-if="big && page"
      :html="page.html"
      class="mx-auto h-[calc(100dvh-9rem)] w-full max-w-[24.375rem]"
    />
  </BottomSheet>

  <BottomSheet v-model:open="showQr" :title="__('Código QR')" layer="link-qr">
    <div class="mx-auto w-full max-w-64 rounded-6 bg-white p-3">
      <img v-if="qrSrc" :src="qrSrc" :alt="page?.url" class="w-full" />
    </div>
    <template #actions>
      <Button
        variant="solid"
        :label="__('Guardar imagen')"
        :disabled="!qrSrc"
        data-testid="link-qr-save"
        @click="saveQr"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { toast } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  EmptyState,
  Field,
  FilterChips,
  ListGroup,
  Switch,
} from '@/components/ui'
import LinkPagePreview from '@/components/doco/social/LinkPagePreview.vue'
import ArrangeList from '@/components/shell/ArrangeList.vue'
import { isMobile } from '@/composables/breakpoint'
import { LINK_ICONS, mapSearch, useLinkPage } from '@/composables/linkPage'
import { handOver } from '@/composables/socialResults'
import { useReorder } from '@/composables/useReorder'
import { copyToClipboard } from '@/utils'
import { errorText } from '@/utils/errorText'
import { webAddress } from '@/utils/webAddress'

const props = defineProps({
  // The branch of the page's own picker: its page opens first.
  shop: { type: String, default: '' },
})
const open = defineModel('open', { type: Boolean, default: false })

const tool = useLinkPage()
const page = computed(() => tool.page.value)
// The list and its drawing need the whole screen; the sheet still shrinks.
const full = ref(true)

watch(open, (on) => on && tool.open(props.shop), { immediate: true })

const chips = computed(() =>
  tool.pages.value.map((p) => ({ value: p.shop, label: p.label })),
)

const FACTS = {
  whatsapp: {
    label: __('Número de WhatsApp'),
    missing: __('Falta el número'),
    phone: true,
  },
  location: { label: __('Dirección'), missing: __('Falta la dirección') },
  call: {
    label: __('Teléfono'),
    missing: __('Falta el teléfono'),
    phone: true,
  },
  hours: { label: __('Horario'), missing: __('Falta el horario') },
}
const byKey = (key) => tool.links.value.find((link) => link.key === key)
const keys = computed(() => tool.links.value.map((link) => link.key))
const hidden = computed(
  () => new Set(tool.links.value.filter((l) => l.hidden).map((l) => l.key)),
)
function itemOf(key) {
  const link = byKey(key)
  if (!link) return null
  const missing =
    link.empty &&
    (FACTS[key]?.missing || __('Salen de tus publicaciones con producto'))
  return {
    label: link.label,
    icon: link.custom ? 'lucide-link' : LINK_ICONS[key],
    note: missing || link.note,
    edit:
      link.custom || typeof link.fact === 'string'
        ? __('Editar {0}', [link.label])
        : '',
  }
}

const scroller = ref(null)
useReorder(scroller, { onDrop: ({ keys: order }) => tool.order(order) })

const editing = ref(false)
const sure = ref(false)
const form = reactive({
  title: '',
  key: '',
  custom: true,
  tried: false,
  value: '',
  map: '',
})
function edit(key) {
  const link = byKey(key)
  sure.value = false
  Object.assign(form, {
    key,
    tried: false,
    custom: !link || link.custom,
    title: link ? link.label : __('Enlace nuevo'),
    label: link?.label || '',
    url: link?.url || '',
    value: link?.fact || '',
    map: link?.map || '',
  })
  editing.value = true
}
async function saveForm() {
  if (!form.custom) {
    const map = webAddress(form.map)
    if (form.map.trim() && !map) return
    const facts = { [form.key]: form.value }
    if (form.key === 'location') facts.map = map
    if (await tool.fill(facts)) editing.value = false
    return
  }
  form.tried = true
  const url = webAddress(form.url)
  const label = form.label.trim()
  if (!url || !label) return
  const kept = form.key
    ? tool.edit(form.key, { label, url, note: url })
    : tool.add({ label, url, note: url })
  if (await kept) editing.value = false
}
// Where the map would take a customer with what is on the form: the shop's own
// link, else the address being written, else what the page has today.
const goes = computed(() => {
  const link = byKey('location')
  const address = form.value.trim()
  const mine = webAddress(form.map)
  if (mine) return mine
  if (address && address !== link?.fact) return mapSearch(address, link?.city)
  const same = form.map.trim() === (link?.map || '')
  return same || !address
    ? page.value?.places?.[0]?.href
    : mapSearch(address, link?.city)
})

// A map that sends people to the wrong door is seen before the page is public.
const checking = ref(false)
const places = computed(() =>
  (page.value?.places || []).filter((place) => !byKey(place.key)?.hidden),
)
function turn(on) {
  if (on && places.value.length) checking.value = true
  else tool.turn(on)
}
async function turnOn() {
  if (await tool.turn(true)) checking.value = false
}
function fixPlace() {
  checking.value = false
  edit('location')
}
async function removeLink() {
  if (!sure.value) return (sure.value = true)
  if (await tool.remove(form.key)) editing.value = false
}

/** The address as people say it; a narrow phone breaks it after a slash, not inside a word. */
const addressText = (url) =>
  url.replace(/^https?:\/\//, '').replaceAll('/', '/\u200b')

const big = ref(false)
const ways = computed(() => [
  {
    id: 'copy',
    icon: 'lucide-copy',
    label: __('Copiar dirección'),
    run: () => copyToClipboard(page.value.url),
  },
  { id: 'qr', icon: 'lucide-qr-code', label: __('Código QR'), run: openQr },
  ...(navigator.share
    ? [
        {
          id: 'share',
          icon: 'lucide-share-2',
          label: __('Compartir'),
          // Closing the phone's sheet is an answer, not a failure.
          run: () => navigator.share({ url: page.value.url }).catch(() => {}),
        },
      ]
    : []),
])

const showQr = ref(false)
const qrSrc = ref('')
async function openQr() {
  qrSrc.value = ''
  showQr.value = true
  try {
    qrSrc.value = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await tool.qr())}`
  } catch (error) {
    showQr.value = false
    toast.error(errorText(error, __('No se pudo hacer el código QR.')))
  }
}
/** A PNG big enough to print on a poster. */
function saveQr() {
  const image = new Image()
  image.onload = () => {
    const side = 1024
    const canvas = Object.assign(document.createElement('canvas'), {
      width: side,
      height: side,
    })
    const ink = canvas.getContext('2d')
    ink.fillStyle = '#ffffff'
    ink.fillRect(0, 0, side, side)
    ink.imageSmoothingEnabled = false
    ink.drawImage(image, 0, 0, side, side)
    canvas.toBlob((blob) =>
      handOver(new File([blob], 'enlaces-qr.png', { type: 'image/png' })),
    )
  }
  image.src = qrSrc.value
}
</script>

<style scoped>
/* The sheet's own tone, so the list passes under it unseen. */
.ui-link-head {
  background: var(--muelle-surface-container-low);
}
</style>
