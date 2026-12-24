<template>
  <div class="flex min-h-0 min-w-0 flex-1 flex-col" data-producto-nuevo>
    <!-- Heading, fields and buttons share one column, so on a wide screen
         nothing sits at the far edges. -->
    <div class="w-full px-4 sm:px-6">
      <PageHeader
        class="mx-auto max-w-xl !px-0"
        :title="__('New product', null, 'Productos')"
        :level="1"
      />
    </div>
    <p v-if="!boot" role="status" class="px-6 py-8 text-sm text-ink-gray-6">
      {{ __('Loading products…') }}
    </p>
    <section
      v-else-if="guard"
      role="alert"
      class="mx-auto w-full max-w-xl space-y-4 p-6"
    >
      <h1 class="text-xl font-semibold">
        {{ __('Productos is not available') }}
      </h1>
      <p class="text-base text-ink-gray-7">{{ guard }}</p>
      <div class="flex flex-wrap gap-2">
        <Button
          :label="__('Retry permissions')"
          @click="loadProductosBoot({ refresh: true })"
        />
        <Button :label="__('Back', null, 'Productos')" @click="leave" />
      </div>
    </section>
    <section
      v-else-if="!canCreate"
      role="status"
      class="mx-auto w-full max-w-xl space-y-4 p-6"
      data-nuevo-sin-permiso
    >
      <h1 class="text-xl font-semibold">
        {{ __('You cannot add products here', null, 'Productos') }}
      </h1>
      <p class="text-base text-ink-gray-7">{{ refusal }}</p>
      <div class="flex flex-wrap gap-2">
        <Button
          :label="__('Copy request', null, 'Productos')"
          @click="copyRequest"
        />
        <Button :label="__('Back', null, 'Productos')" @click="leave" />
      </div>
      <p v-if="copied" role="status" class="text-sm text-ink-gray-6">
        {{ copied }}
      </p>
    </section>
    <form
      v-else
      class="flex min-h-0 flex-1 flex-col"
      novalidate
      @submit.prevent="save"
    >
      <div class="min-h-0 flex-1 overflow-y-auto px-4 pb-6 sm:px-6">
        <div class="mx-auto w-full max-w-xl space-y-5">
          <div data-field="item_name">
            <FormControl
              v-model="form.item_name"
              type="text"
              maxlength="140"
              required
              :label="__('Name', null, 'Productos')"
              :placeholder="
                __('For example: pink silicone case', null, 'Productos')
              "
              :error="problems.item_name"
            />
          </div>
          <div data-field="item_group" class="space-y-1">
            <Link
              v-model="form.item_group"
              doctype="Item Group"
              :filters="{ is_group: 0 }"
              :label="__('Group', null, 'Productos')"
            />
            <p v-if="problems.item_group" class="text-sm text-ink-red-7">
              {{ problems.item_group }}
            </p>
          </div>
          <div data-field="rate">
            <FormControl
              v-model="form.rate"
              type="text"
              inputmode="decimal"
              required
              :label="priceLabel"
              :description="priceHint"
              :error="problems.rate"
            />
          </div>
          <div data-field="barcode">
            <FormControl
              v-model="form.barcode"
              type="text"
              maxlength="40"
              :label="__('Barcode (optional)', null, 'Productos')"
              :error="problems.barcode"
            />
          </div>
          <section
            v-if="similar.length"
            role="status"
            class="rounded-6 bg-surface-amber-1 p-3 text-sm text-ink-amber-7"
            data-nuevo-parecidos
          >
            <p class="font-medium">
              {{
                __(
                  'Products like this already exist. Check them before you add one.',
                  null,
                  'Productos',
                )
              }}
            </p>
            <!-- A new tab: the entry on this page stays as it is. -->
            <ul class="mt-1 space-y-1">
              <li v-for="row in similar" :key="row.key || row.name">
                <RouterLink
                  :to="productRoute(row)"
                  target="_blank"
                  rel="noopener"
                  class="underline"
                  >{{ row.title }}</RouterLink
                >
              </li>
            </ul>
          </section>
          <div class="border-t border-outline-gray-1 pt-2">
            <button
              type="button"
              class="press -mx-2 flex min-h-11 w-[calc(100%+16px)] items-center gap-2 rounded-6 px-2 text-left text-base font-medium text-ink-gray-8 hover:bg-surface-gray-2 sm:min-h-9"
              :aria-expanded="showMore ? 'true' : 'false'"
              aria-controls="nuevo-mas-detalles"
              data-nuevo-mas
              @click="showMore = !showMore"
            >
              <span class="flex-1">{{
                showMore
                  ? __('Hide details', null, 'Productos')
                  : __('More details (optional)', null, 'Productos')
              }}</span>
              <span
                class="lucide-chevron-down size-4 text-ink-gray-5 transition-transform motion-reduce:transition-none"
                :class="showMore ? 'rotate-180' : ''"
                aria-hidden="true"
              />
            </button>
            <ExpandTransition>
              <div
                v-if="showMore"
                id="nuevo-mas-detalles"
                class="space-y-5 pb-1 pt-3"
              >
                <Link
                  v-model="form.brand"
                  doctype="Brand"
                  :label="__('Brand', null, 'Productos')"
                />
                <FormControl
                  v-model="form.description"
                  type="textarea"
                  :label="__('Description', null, 'Productos')"
                />
              </div>
            </ExpandTransition>
          </div>
          <div
            v-if="problem"
            role="alert"
            class="rounded-6 bg-surface-red-1 p-3 text-sm text-ink-red-7"
            data-nuevo-error
          >
            <p class="font-medium">{{ problem.title }}</p>
            <p>{{ problem.detail }}</p>
            <Button
              v-if="problem.action"
              class="mt-2 min-h-11 sm:min-h-8"
              :label="problem.action"
              @click="problem.kind === 'permission' ? copyRequest() : save()"
            />
            <p v-if="copied" role="status" class="mt-2">{{ copied }}</p>
          </div>
        </div>
      </div>
      <footer
        class="shrink-0 border-t border-outline-gray-2 bg-surface-base px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 sm:px-6"
      >
        <div
          class="mx-auto flex w-full max-w-xl items-center justify-between gap-2"
        >
          <Button
            class="min-h-11 sm:min-h-8"
            :label="__('Cancel', null, 'Productos')"
            @click="leave"
          />
          <Button
            class="min-h-11 flex-1 sm:min-h-8 sm:flex-none"
            variant="solid"
            type="submit"
            :label="__('Save product', null, 'Productos')"
          />
        </div>
      </footer>
    </form>
  </div>
</template>
<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import { Button, FormControl, toast } from 'frappe-ui'
import Link from '@/components/Controls/Link.vue'
import { ExpandTransition, PageHeader } from '@/components/ui'
import {
  keepRefusal,
  openOnTheWay,
  takeRefusal,
} from '@/components/productos/enCamino'
import { sendUntilAnswered } from '@/composables/useTapWrites'
import { errorText } from '@/utils/errorText'
import { ahead } from '@/utils/signal'
import { scrollWithin } from '@/utils/scrollWithin'
import {
  loadProductosBoot,
  money,
  newItemDraft,
  newItemPayload,
  newItemPriceLabel,
  newItemProblems,
  newItemRefusal,
  outcomeUnknown,
  parseRate,
  productRoute,
  productosApi,
  productosBoot,
  problemOf,
  requestId,
} from '@/composables/useProductos'

// Nuevo producto: the least needed to sell an item. One call creates the item
// and its first price; a retry with the same request id creates nothing new.
// «Guardar producto» opens the product at the tap while the call runs behind;
// a refusal comes back here as typed, with Doco's reason.
const FORM = 'producto-nuevo'
const route = useRoute()
const router = useRouter()
const boot = productosBoot
const cameBack = takeRefusal(FORM)
const form = reactive(cameBack?.draft.form || newItemDraft(route.query))
const showMore = ref(Boolean(cameBack?.draft.showMore))
const problems = ref({})
const problem = ref(cameBack ? creationProblem(cameBack.error) : null)
const copied = ref('')
const similar = ref([])
// An unknown outcome keeps its request id: the same product sent again
// creates nothing new. A refusal frees it.
let rid = cameBack && outcomeUnknown(cameBack.error) ? cameBack.draft.rid : null
let sentKey = rid ? cameBack.draft.sentKey : ''
let leaving = false
// A lost answer goes again as the same request before anything reads as failed.
const RESEND_MS = [1000, 3000]
let lookupTimer = 0
let lookupTicket = 0

// The same rule as the list: a disabled module says why, and retries.
const guard = computed(() =>
  boot.value && !boot.value.enabled
    ? boot.value.reason ||
      __('Ask your manager for permission to read items, then retry.')
    : '',
)
const canCreate = computed(() => Boolean(boot.value?.capabilities?.create_item))
// The server says why the page is closed and whom to ask, and which currency
// the shop's default selling list is in.
const refusal = computed(() => newItemRefusal(boot.value))
const currency = computed(() => boot.value?.default_currency || '')
const priceLabel = computed(() => newItemPriceLabel(currency.value))
const priceHint = computed(() => {
  const rate = parseRate(form.rate)
  return rate > 0
    ? __('Sells at {0}', [money(rate, currency.value)], 'Productos')
    : ''
})

// Opened with the shell's return protocol (Hoy's «Agregar producto»): «Cancelar»
// and the saved product both go back there. Loaded on the tap: the page itself
// does not carry the return helpers.
const returns = () => import('@/composables/useAprobaciones')

async function leave() {
  const { goTo, ownerReturn } = await returns()
  const back = ownerReturn(route.query)
  if (back) return goTo(router, back.to)
  router.push({ name: 'Productos' })
}

async function copyRequest() {
  const text = __(
    'I need permission to add products in Productos.',
    null,
    'Productos',
  )
  try {
    await navigator.clipboard.writeText(text)
    copied.value = __('Request copied.', null, 'Productos')
  } catch {
    copied.value = text
  }
}

// Once a problem is shown, each change checks the form again, so a message
// goes away as soon as its field is right.
watch(
  form,
  () => {
    if (Object.keys(problems.value).length)
      problems.value = newItemProblems(form)
  },
  { deep: true },
)

function focusFirstProblem() {
  const [field] = Object.keys(problems.value)
  nextTick(() =>
    document
      .querySelector(
        `[data-field="${field}"] input, [data-field="${field}"] textarea`,
      )
      ?.focus(),
  )
}

// A refusal is a refusal: the worker asks for the change. An unknown outcome
// keeps the request id, so «Check result» sends the same product again and the
// server answers with what it already did.
function creationProblem(error) {
  const found = problemOf(error)
  return found.kind === 'permission'
    ? { ...found, action: __('Copy request', null, 'Productos') }
    : found
}

function save() {
  if (leaving) return
  problem.value = null
  problems.value = newItemProblems(form)
  if (Object.keys(problems.value).length) return focusFirstProblem()
  const key = JSON.stringify(newItemPayload(form, '').data)
  if (!rid || key !== sentKey) rid = requestId()
  sentKey = key
  leaving = true
  const payload = newItemPayload(form, rid)
  const draft = { form: { ...form }, rid, sentKey, showMore: showMore.value }
  const query = { ...route.query }
  const create = () =>
    sendUntilAnswered(() => productosApi('create_item', payload), {
      lost: outcomeUnknown,
      waits: RESEND_MS,
    })
  // Back here as typed, with the reason; elsewhere the reason in a toast
  // whose «Abrir» brings the form back as typed.
  const refused = (error, stayed) => {
    if (!stayed)
      return toast.error(
        __(
          '«{0}» was not created: {1}',
          [payload.data.item_name, errorText(error)],
          'Productos',
        ),
        {
          action: {
            label: __('Open it'),
            onClick: () => {
              keepRefusal(FORM, { draft, error })
              router.push({ name: 'ProductoNuevo', query })
            },
          },
        },
      )
    keepRefusal(FORM, { draft, error })
    return router.replace({ name: 'ProductoNuevo', query })
  }
  const open = () =>
    openOnTheWay(router, {
      seed: { item_name: payload.data.item_name },
      create,
      query: { creado: '1' },
      refused,
    })
  // The product opens at once with its name; its notice comes with it.
  if (!query.return_to) return open()
  saveAndReturn(create, refused, open)
}

/** Opened from Hoy's «Agregar producto»: back there at the tap, and the saved product's name follows the answer. */
async function saveAndReturn(create, refused, open) {
  const helpers = await returns().catch(() => null)
  const back = helpers?.ownerReturn(route.query)
  if (!back) return open()
  const { completeTo, goTo, spaPath } = helpers
  const spa = spaPath(back.to)
  const target = spa && router.resolve(spa).path
  const there = () =>
    Boolean(target) && router.currentRoute.value.path === target
  await goTo(router, back.to, { replace: true })
  let created
  try {
    created = await create()
  } catch (error) {
    return refused(error, there())
  }
  if (there())
    goTo(router, completeTo(back.to, 'Item', created.name), { replace: true })
}

// Products that look alike, while the worker types. A hint, never a block: two
// products can share a name, and a barcode from Escáner may belong to nothing yet.
async function findSimilar(search) {
  const mine = ++lookupTicket
  try {
    const page = await productosApi('queue', {
      view: 'todos',
      search,
      store: '',
      start: 0,
      page_length: 3,
    })
    if (mine === lookupTicket) similar.value = page.rows || []
  } catch {
    if (mine === lookupTicket) similar.value = []
  }
}
watch(
  () => [form.item_name.trim(), form.barcode.trim()],
  ([name, code]) => {
    window.clearTimeout(lookupTimer)
    lookupTicket += 1
    const search = code.length >= 3 ? code : name.length >= 3 ? name : ''
    if (!search) {
      similar.value = []
      return
    }
    lookupTimer = window.setTimeout(() => findSimilar(search), 400)
  },
  { immediate: true },
)

onMounted(() => {
  loadProductosBoot()
  // The product's page and the way back load while the form is filled, so
  // «Guardar producto» opens the product at the tap.
  const idle = globalThis.requestIdleCallback || ((fn) => setTimeout(fn, 300))
  idle(() => ahead(() => import('@/pages/Producto.vue')))
  if (route.query.return_to) returns().catch(() => {})
  // Back from a refusal: its reason in sight above the buttons.
  if (problem.value)
    nextTick(() => {
      const box = document.querySelector('[data-nuevo-error]')
      if (box) scrollWithin(box, { block: 'nearest', behavior: 'auto' })
    })
})
onBeforeUnmount(() => window.clearTimeout(lookupTimer))
</script>
