<!--
  The quote as the customer's own page, before it goes out: the page itself (whole in
  one tap), how the last link went, and the shop's switches where they are off. The
  dialog around it holds the message and sends it.
-->
<template>
  <section class="space-y-2" data-testid="page-to-sign">
    <p
      v-if="page.error.value"
      role="alert"
      class="rounded-6 bg-surface-amber-2 px-3 py-2 text-sm text-ink-amber-9"
    >
      {{ page.error.value }}
      <button
        type="button"
        class="font-semibold underline"
        @click="page.load()"
      >
        {{ __('Reintentar') }}
      </button>
    </p>

    <!-- switched off: why, and the fix for who may make it -->
    <div
      v-else-if="sheet?.off"
      class="flex flex-wrap items-center gap-3 rounded-6 bg-surface-gray-2 px-4 py-3"
      data-testid="page-off"
    >
      <p class="min-w-0 flex-1 basis-56 text-sm text-ink-gray-8">
        {{ sheet.off.message }}
      </p>
      <Button
        v-if="sheet.off.actions?.includes('enable')"
        :label="__('Encenderla')"
        :loading="page.acting.value === 'enable'"
        data-testid="page-enable"
        @click="page.enable()"
      />
    </div>

    <template v-else>
      <p
        v-if="page.problem.value && !page.open.value"
        class="rounded-6 bg-surface-gray-2 px-4 py-3 text-sm text-ink-gray-8"
        data-testid="page-problem"
      >
        {{ page.problem.value }}
      </p>

      <div
        v-if="page.canSend.value || page.loading.value"
        class="relative h-80 w-full overflow-hidden rounded-6 bg-surface-gray-2"
        :aria-busy="page.html.value ? undefined : 'true'"
        data-testid="page-preview"
      >
        <span
          v-if="!page.html.value"
          class="skel absolute inset-y-4 left-1/2 w-60 -translate-x-1/2 rounded-6"
        />
        <!-- a phone's width, drawn small: no script runs in it -->
        <iframe
          v-else
          :srcdoc="page.html.value"
          sandbox=""
          tabindex="-1"
          :title="__('Lo que verá el cliente')"
          class="pointer-events-none absolute left-1/2 top-4 h-[640px] w-[390px] origin-top -translate-x-1/2 scale-[0.72] rounded-6 border-0 max-[359px]:scale-[0.6]"
        />
        <button
          type="button"
          class="absolute inset-0 flex items-end justify-center pb-2"
          :aria-label="__('Ver completa')"
          data-testid="page-whole"
          @click="whole = wanted = full = true"
        >
          <span
            class="ui-inverse inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-medium"
            aria-hidden="true"
          >
            <span class="lucide-maximize-2 size-4" />
            {{ __('Ver completa') }}
          </span>
        </button>
      </div>

      <!-- the shop signs online but takes no payment there yet -->
      <div
        v-if="offersPayment"
        class="flex min-h-14 items-center gap-3 rounded-6 bg-surface-gray-2 px-4 py-2"
      >
        <span class="min-w-0 flex-1 text-sm text-ink-gray-9">
          {{ __('Que también pague ahí') }}
          <span class="block text-xs text-ink-gray-6">{{
            sheet.ways.join(', ')
          }}</span>
        </span>
        <Switch
          :model-value="false"
          :disabled="!!page.acting.value"
          :aria-label="__('Que también pague ahí')"
          data-testid="page-pay"
          @update:model-value="page.enablePayment()"
        />
      </div>

      <div v-if="line || page.canSend.value" class="flex items-center gap-2">
        <p
          class="min-w-0 flex-1 text-sm text-ink-gray-7"
          data-testid="page-state"
        >
          {{ line }}
          <span
            v-if="paid"
            class="block font-medium"
            :class="
              sheet.payment?.state === 'paid'
                ? 'text-ink-green-7'
                : 'text-ink-gray-8'
            "
            >{{ paid }}</span
          >
        </p>
        <div class="flex flex-none rounded-full bg-surface-gray-2">
          <button
            v-if="page.canSend.value"
            type="button"
            class="press flex size-11 items-center justify-center rounded-full text-ink-gray-8"
            :aria-label="__('Copiar enlace')"
            :title="__('Copiar enlace')"
            :aria-busy="page.acting.value === 'copy' ? 'true' : undefined"
            data-firma-copy
            @click="page.copy()"
          >
            <span
              class="size-5"
              :class="
                page.acting.value === 'copy'
                  ? 'lucide-loader-circle animate-spin'
                  : 'lucide-copy'
              "
              aria-hidden="true"
            />
          </button>
          <a
            v-if="sheet?.share?.url"
            :href="sheet.share.url"
            target="_blank"
            rel="noopener noreferrer"
            class="press flex size-11 items-center justify-center rounded-full text-ink-gray-8"
            :aria-label="__('Abrir la página')"
            :title="__('Abrir la página')"
          >
            <span class="lucide-external-link size-5" aria-hidden="true" />
          </a>
          <template v-if="page.open.value">
            <button
              v-if="!sure"
              type="button"
              class="press flex size-11 items-center justify-center rounded-full text-ink-gray-8"
              :aria-label="__('Cancelar enlace')"
              :title="__('Cancelar enlace')"
              data-firma-cancel
              @click="sure = true"
            >
              <span class="lucide-trash-2 size-5" aria-hidden="true" />
            </button>
            <button
              v-else
              type="button"
              class="press min-h-11 rounded-full px-3 text-sm font-semibold text-ink-red-7"
              data-firma-cancel-sure
              @click="cancel"
            >
              {{ __('Cancelar enlace') }}
            </button>
          </template>
        </div>
      </div>
    </template>
    <p
      v-if="page.refusal.value"
      role="alert"
      class="text-sm text-ink-red-7"
      data-firma-reason
    >
      {{ page.refusal.value }}
    </p>

    <BottomSheet
      v-if="wanted"
      v-model:open="whole"
      v-model:fullscreen="full"
      :title="__('Lo que verá el cliente')"
      flush
    >
      <iframe
        :srcdoc="page.html.value"
        sandbox=""
        :title="__('Lo que verá el cliente')"
        class="mx-auto block h-[calc(100dvh-11rem)] w-full max-w-[36rem] border-0"
      />
      <template #actions>
        <Button :label="__('Cerrar')" @click="whole = false" />
      </template>
    </BottomSheet>
  </section>
</template>

<script setup>
import { computed, ref } from 'vue'
import { Button, Switch } from 'frappe-ui'
import { BottomSheet } from '@/components/ui'
import { formatMoney } from '@/composables/crmFormat'
import { firmaLine, paymentLine } from '@/utils/quoteFirma'

const props = defineProps({
  /** usePageToSign's answer. */
  page: { type: Object, required: true },
})

const whole = ref(false)
const wanted = ref(false)
const full = ref(true)
const sure = ref(false)

const sheet = computed(() => props.page.sheet.value)
const line = computed(() => firmaLine(props.page.request.value))
const paid = computed(() =>
  paymentLine(sheet.value?.payment, (n) =>
    formatMoney(n, sheet.value?.payment?.currency || sheet.value?.currency),
  ),
)
const offersPayment = computed(
  () =>
    props.page.on.value &&
    !sheet.value.payment_enabled &&
    sheet.value.can_enable &&
    sheet.value.ways?.length > 0,
)
function cancel() {
  sure.value = false
  props.page.cancel()
}
</script>
