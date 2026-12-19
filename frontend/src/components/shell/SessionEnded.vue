<template>
  <!-- The server said this browser is Guest after a refusal: the way on is to
       sign in again, never to ask for access (utils/sessionGuard.js). -->
  <EmptyState
    state="denied"
    :title="__('Your session ended')"
    :message="__('Sign in again and you come back to this same screen.')"
    data-testid="session-ended"
  >
    <Button
      variant="solid"
      class="min-h-11"
      :label="__('Sign in')"
      @click="signIn"
    />
  </EmptyState>
</template>
<script setup>
import { Button } from 'frappe-ui'
import EmptyState from '@/components/ui/EmptyState.vue'
import { signInHref } from '@/utils/sessionGuard'

const props = defineProps({
  // The /crm route to come back to, as a router fullPath («/hoy», «/compras/…»).
  back: { type: String, default: '/' },
})
function signIn() {
  window.location.assign(signInHref(props.back))
}
</script>
