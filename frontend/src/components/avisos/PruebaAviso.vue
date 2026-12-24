<template>
  <!-- The test's verdict on this phone: how late it showed the notice and, when
       it held it, what to do on a phone of this maker. -->
  <div class="px-4 py-2" role="status" data-como-prueba :data-paso="test.step">
    <div class="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
      <span
        class="size-5 flex-none"
        :class="ICONS[test.step]"
        aria-hidden="true"
      />
      <span class="min-w-0 flex-1 text-base text-ink-gray-9">{{
        testLine(test, kind === 'computer')
      }}</span>
      <Button
        v-if="canLock && done"
        class="min-h-11"
        :label="__('Test it locked', null, 'Avisos del equipo')"
        data-como-prueba-bloqueado
        @click="$emit('locked')"
      />
    </div>
    <p
      v-if="held && worth"
      class="pb-1 pl-8 text-base text-ink-gray-8"
      data-como-prueba-alcance
    >
      {{ worth }}
    </p>
    <ol
      v-if="held"
      class="list-decimal space-y-1 pb-2 pl-12 text-base text-ink-gray-8"
      data-como-prueba-pasos
    >
      <li v-for="step in steps" :key="step">{{ step }}</li>
    </ol>
    <div v-if="held && offer" class="pb-2 pl-8" data-como-prueba-oferta>
      <Button
        v-if="offer.kind"
        class="min-h-11"
        icon-left="lucide-message-circle"
        :label="offer.label"
        :data-como-prueba-avisar="offer.kind"
        @click="$emit('offer', offer.kind)"
      />
      <p v-else class="text-base text-ink-gray-8">{{ offer.line }}</p>
    </div>
  </div>
</template>
<script setup>
import { computed, onMounted, ref } from 'vue'
import { Button } from 'frappe-ui'
import {
  browserName,
  makerOf,
  phoneModel,
  phoneSteps,
  stepsWorth,
  testLine,
} from '@/utils/avisoTelefono'
import { isAppleMobile } from '@/utils/avisosEquipo'
import { isMobile as isPhone } from '@/composables/breakpoint'

const props = defineProps({
  test: { type: Object, required: true },
  // a phone can be locked; a computer cannot run that test
  canLock: { type: Boolean, default: false },
  // what to offer a person whose phone held it (avisosEquipo customersOffer)
  offer: { type: Object, default: null },
})
defineEmits(['locked', 'offer'])

const ICONS = {
  sending: 'lucide-bell-ring text-ink-gray-7',
  lock: 'lucide-lock text-ink-gray-7',
  shown: 'lucide-circle-check text-ink-green-7',
  late: 'lucide-triangle-alert text-ink-amber-7',
  missing: 'lucide-triangle-alert text-ink-amber-7',
}
const held = computed(() => ['late', 'missing'].includes(props.test.step))
const done = computed(() => held.value || props.test.step === 'shown')

const model = ref('')
onMounted(async () => (model.value = await phoneModel()))
const kind = isAppleMobile() ? 'apple' : isPhone.value ? 'android' : 'computer'
const worth = computed(() => stepsWorth({ maker: makerOf(model.value), kind }))
const steps = computed(() =>
  phoneSteps({
    maker: makerOf(model.value),
    browser: browserName(),
    kind,
  }),
)
</script>
