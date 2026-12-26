<template>
  <EmptyState
    :title="__('Your shop has no shipping app yet', null, 'Envios')"
    :message="setup.message"
    :data-envios-falta="who"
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
</template>

<script setup>
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { Button, EmptyState } from '@/components/ui'
import { openHelpSheet } from '@/components/shell/helpDoor'

const props = defineProps({
  // Who adds the app, as crm.api.envios.page says it: «me», «owner» or «muelle».
  who: { type: String, required: true },
})
const router = useRouter()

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
    })[props.who],
)
</script>
