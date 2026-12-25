<template>
  <!-- Ajustes del negocio › Envíos (/crm/negocio/envios): shop origins and boxes
       via crm.api.envios.page and envia_connector.api.cuentas.*. Leaves a clear
       placeholder for carrier account connection (pending owner decision). -->
  <div
    class="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden"
    data-envios-ajustes
  >
    <AppBar
      :back="{ name: 'AjustesNegocio' }"
      :back-label="__('Business settings')"
      :context="__('Business settings')"
      :title="__('Shipping', null, 'Ajustes del negocio')"
      :bell="isPhone"
    />

    <div class="min-h-0 flex-1 overflow-y-auto pb-28">
      <EmptyState
        v-if="failure"
        v-bind="failure"
        data-envios-ajustes-error
        @action="load"
      />
      <EmptyState
        v-else-if="!page"
        state="loading"
        :title="__('Loading shipping settings…', null, 'Envios')"
      />
      <EmptyState
        v-else-if="setup"
        :title="__('Your shop has no shipping app yet', null, 'Envios')"
        :message="setup.message"
        :data-envios-falta="page.setup"
      >
        <Button
          v-if="setup.action"
          variant="solid"
          class="min-h-11"
          :label="setup.action"
          data-envios-siguiente
          @click="setup.go"
        />
      </EmptyState>

      <div v-else class="mx-auto w-full max-w-3xl space-y-6 px-4 pt-2 sm:px-6">
        <!-- Carrier accounts placeholder (connect sheet intentionally deferred) -->
        <section
          class="rounded-6 bg-surface-gray-1 p-4 space-y-2"
          data-envios-cuentas-espacio
        >
          <div class="flex items-center justify-between gap-2">
            <span class="text-base font-semibold text-ink-gray-9">{{
              __('Carrier accounts', null, 'Envios')
            }}</span>
            <StatusChip
              :label="
                accounts.length
                  ? __('{0} connected', [accounts.length], 'Envios')
                  : __('Coming soon', null, 'Envios')
              "
              :tone="accounts.length ? 'success' : 'neutral'"
            />
          </div>
          <p class="text-sm text-[var(--muelle-on-surface-variant)]">
            {{
              __(
                'Carrier account connection will be enabled once the billing method is chosen.',
                null,
                'Envios',
              )
            }}
          </p>
        </section>

        <!-- Shop origins -->
        <section class="space-y-2" data-envios-origenes>
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-base font-semibold text-ink-gray-9">
              {{ __('Shop locations', null, 'Envios') }}
            </h2>
            <Button
              class="min-h-11"
              :label="__('Add location', null, 'Envios')"
              data-envios-agregar-origen
              @click="openOrigin()"
            />
          </div>
          <ListGroup v-if="origins.length" tag="ul">
            <li
              v-for="orig in origins"
              :key="orig.name"
              :data-envios-origen="orig.name"
            >
              <button
                type="button"
                class="state-layer flex min-h-14 w-full items-center justify-between gap-2 px-4 py-3 text-left"
                @click="openOrigin(orig)"
              >
                <span class="min-w-0 flex-1">
                  <span class="flex flex-wrap items-center gap-2">
                    <span class="text-base font-medium text-ink-gray-9">{{
                      orig.title
                    }}</span>
                    <StatusChip
                      :label="
                        orig.ready
                          ? __('Ready', null, 'Envios')
                          : __('Incomplete', null, 'Envios')
                      "
                      :tone="orig.ready ? 'success' : 'warning'"
                    />
                  </span>
                  <span
                    class="block text-sm text-[var(--muelle-on-surface-variant)]"
                    >{{
                      [
                        orig.address?.street,
                        orig.address?.city,
                        orig.address?.postal_code,
                      ]
                        .filter(Boolean)
                        .join(', ')
                    }}</span
                  >
                </span>
                <span
                  class="lucide-chevron-right size-5 flex-none text-ink-gray-7"
                  aria-hidden="true"
                />
              </button>
            </li>
          </ListGroup>
        </section>

        <!-- Boxes -->
        <section class="space-y-2" data-envios-cajas>
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-base font-semibold text-ink-gray-9">
              {{ __('Boxes', null, 'Envios') }}
            </h2>
            <Button
              class="min-h-11"
              :label="__('Add box', null, 'Envios')"
              data-envios-agregar-caja
              @click="openBox()"
            />
          </div>
          <ListGroup v-if="boxes.length" tag="ul">
            <li
              v-for="box in boxes"
              :key="box.name"
              :data-envios-caja="box.name"
            >
              <button
                type="button"
                class="state-layer flex min-h-14 w-full items-center justify-between gap-2 px-4 py-3 text-left"
                @click="openBox(box)"
              >
                <span class="min-w-0 flex-1">
                  <span class="block text-base font-medium text-ink-gray-9">{{
                    box.name
                  }}</span>
                  <span
                    class="num block text-sm text-[var(--muelle-on-surface-variant)]"
                    >{{ box.length }}×{{ box.width }}×{{ box.height }} ·
                    {{ box.weight }}</span
                  >
                </span>
                <span
                  class="lucide-chevron-right size-5 flex-none text-ink-gray-7"
                  aria-hidden="true"
                />
              </button>
            </li>
          </ListGroup>
        </section>
      </div>
    </div>

    <!-- Origin editor sheet -->
    <BottomSheet
      v-if="originSheetOpen"
      :open="originSheetOpen"
      :title="__('Shop location', null, 'Envios')"
      data-envios-origen-hoja
      @update:open="originSheetOpen = $event"
    >
      <div class="grid grid-cols-1 gap-3 pb-4 sm:grid-cols-2">
        <Field
          v-model="originForm.title"
          :label="__('Name', null, 'Envios')"
          data-envios-origen-titulo
        />
        <Field
          v-model="originForm.contact_name"
          :label="__('Contact', null, 'Envios')"
        />
        <Field
          v-model="originForm.phone"
          :label="__('Phone', null, 'Envios')"
        />
        <Field
          v-model="originForm.street"
          :label="__('Street', null, 'Envios')"
        />
        <Field
          v-model="originForm.number"
          :label="__('Exterior number', null, 'Envios')"
        />
        <Field
          v-model="originForm.postal_code"
          :label="__('Postal code', null, 'Envios')"
        />
        <Field v-model="originForm.city" :label="__('City', null, 'Envios')" />
        <Field
          v-model="originForm.state"
          :label="__('State', null, 'Envios')"
        />
        <Field
          v-model="originForm.country"
          :label="__('Country', null, 'Envios')"
        />
        <p
          v-if="saveError"
          role="alert"
          class="col-span-full text-sm text-ink-red-7"
        >
          {{ saveError }}
        </p>
      </div>
      <template #actions>
        <Button
          class="min-h-11"
          :label="__('Back', null, 'Envios')"
          @click="originSheetOpen = false"
        />
        <Button
          variant="solid"
          class="min-h-11"
          :loading="saving"
          :label="__('Save location', null, 'Envios')"
          data-envios-origen-guardar
          @click="saveOrigin"
        />
      </template>
    </BottomSheet>

    <!-- Box editor sheet -->
    <BottomSheet
      v-if="boxSheetOpen"
      :open="boxSheetOpen"
      :title="__('Box', null, 'Envios')"
      data-envios-caja-hoja
      @update:open="boxSheetOpen = $event"
    >
      <div class="grid grid-cols-2 gap-3 pb-4">
        <Field
          v-model="boxForm.name"
          class="col-span-2"
          :label="__('Name', null, 'Envios')"
          data-envios-caja-nombre
        />
        <Field
          v-model="boxForm.length"
          type="number"
          :label="__('Length', null, 'Envios')"
        />
        <Field
          v-model="boxForm.width"
          type="number"
          :label="__('Width', null, 'Envios')"
        />
        <Field
          v-model="boxForm.height"
          type="number"
          :label="__('Height', null, 'Envios')"
        />
        <Field
          v-model="boxForm.weight"
          type="number"
          :label="__('Weight', null, 'Envios')"
        />
        <p
          v-if="saveError"
          role="alert"
          class="col-span-2 text-sm text-ink-red-7"
        >
          {{ saveError }}
        </p>
      </div>
      <template #actions>
        <Button
          class="min-h-11"
          :label="__('Back', null, 'Envios')"
          @click="boxSheetOpen = false"
        />
        <Button
          variant="solid"
          class="min-h-11"
          :loading="saving"
          :label="__('Save box', null, 'Envios')"
          data-envios-caja-guardar
          @click="saveBox"
        />
      </template>
    </BottomSheet>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { call } from 'frappe-ui'
import {
  AppBar,
  BottomSheet,
  Button,
  EmptyState,
  Field,
  ListGroup,
  StatusChip,
} from '@/components/ui'
import { openHelpSheet } from '@/components/shell/helpDoor'
import { isMobile as isPhone } from '@/composables/breakpoint'
import { newRequestId } from '@/composables/useTapWrites'
import { errorText } from '@/utils/errorText'
import { readFailure } from '@/utils/readFailure'
import { cuentasApi, forgetShippingChoices } from '@/components/envios/api'

const router = useRouter()
const page = ref(null)
const failure = ref(null)
const saving = ref(false)
const saveError = ref('')
const originSheetOpen = ref(false)
const boxSheetOpen = ref(false)
let sheetReqId = ''

const originForm = reactive({
  name: '',
  title: '',
  contact_name: '',
  phone: '',
  street: '',
  number: '',
  postal_code: '',
  city: '',
  state: '',
  country: '',
})
const boxForm = reactive({
  name: '',
  length: '',
  width: '',
  height: '',
  weight: '',
})

const accounts = computed(() => page.value?.accounts || [])
const origins = computed(() => page.value?.origins || [])
const boxes = computed(() => page.value?.boxes || [])

const setup = computed(
  () =>
    ({
      me: {
        message: __(
          'Turn on the «Shipping» app to set up locations and boxes.',
          null,
          'Envios',
        ),
        action: __('Open Apps', null, 'Envios'),
        go: () => router.push({ name: 'Cuenta', query: { tab: 'tienda' } }),
      },
      owner: {
        message: __(
          'Ask whoever manages the Muelle account to turn on the «Shipping» app.',
          null,
          'Envios',
        ),
      },
      muelle: {
        message: __(
          'We turn it on with you, and you set up your locations here.',
          null,
          'Envios',
        ),
        action: __('Ask for help', null, 'Envios'),
        go: openHelpSheet,
      },
    })[page.value?.setup],
)

async function load() {
  failure.value = null
  try {
    page.value = await call('crm.api.envios.page')
  } catch (error) {
    if (!page.value)
      failure.value = readFailure(error, {
        ask: __(
          'Shipping settings are managed by an administrator: ask them, or the owner.',
          null,
          'Envios',
        ),
      })
  }
}

function openOrigin(orig = null) {
  saveError.value = ''
  sheetReqId = newRequestId()
  Object.assign(originForm, {
    name: orig?.name || '',
    title: orig?.title || '',
    contact_name: orig?.address?.name || '',
    phone: orig?.address?.phone || '',
    street: orig?.address?.street || '',
    number: orig?.address?.number || '',
    postal_code: orig?.address?.postal_code || '',
    city: orig?.address?.city || '',
    state: orig?.address?.state || '',
    country: orig?.address?.country || '',
  })
  originSheetOpen.value = true
}

function openBox(box = null) {
  saveError.value = ''
  sheetReqId = newRequestId()
  Object.assign(boxForm, {
    name: box?.name || '',
    length: box?.length ?? '',
    width: box?.width ?? '',
    height: box?.height ?? '',
    weight: box?.weight ?? '',
  })
  boxSheetOpen.value = true
}

async function saveOrigin() {
  saving.value = true
  saveError.value = ''
  try {
    const answer = await cuentasApi('save_origin', {
      values: {
        name: originForm.name || undefined,
        title: originForm.title,
        address: {
          name: originForm.contact_name,
          phone: originForm.phone,
          street: originForm.street,
          number: originForm.number,
          postal_code: originForm.postal_code,
          city: originForm.city,
          state: originForm.state,
          country: originForm.country,
        },
      },
      request_id: sheetReqId,
    })
    if (answer?.result === 'refused') {
      saveError.value = answer.message
      return
    }
    forgetShippingChoices()
    originSheetOpen.value = false
    await load()
  } catch (error) {
    saveError.value = errorText(
      error,
      __('The location could not be saved.', null, 'Envios'),
    )
  } finally {
    saving.value = false
  }
}

async function saveBox() {
  saving.value = true
  saveError.value = ''
  try {
    const answer = await cuentasApi('save_box', {
      values: {
        name: boxForm.name,
        length: Number(boxForm.length) || 0,
        width: Number(boxForm.width) || 0,
        height: Number(boxForm.height) || 0,
        weight: Number(boxForm.weight) || 0,
      },
      request_id: sheetReqId,
    })
    if (answer?.result === 'refused') {
      saveError.value = answer.message
      return
    }
    forgetShippingChoices()
    boxSheetOpen.value = false
    await load()
  } catch (error) {
    saveError.value = errorText(
      error,
      __('The box could not be saved.', null, 'Envios'),
    )
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>
