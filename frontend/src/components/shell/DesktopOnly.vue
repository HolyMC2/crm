<template>
  <!-- Shell D3: a set-up screen built for a desk (campaigns, forms, social,
       automations, score rules, webshop) opened on a phone or a narrow
       window. Say so, and give the way back. A tablet held upright only has
       to be turned: the page opens by itself. -->
  <EmptyState
    state="empty"
    :title="turning ? __('Turn the tablet') : __('Open it on a computer')"
    :message="__('This section needs a wider screen.')"
    data-testid="desktop-only"
  >
    <Button
      variant="solid"
      class="min-h-11"
      :label="__('Go back')"
      @click="goBack"
    />
  </EmptyState>
</template>
<script setup>
import { useRouter } from 'vue-router'
import { Button } from 'frappe-ui'
import EmptyState from '@/components/ui/EmptyState.vue'

const router = useRouter()
// Its short side is more than a phone's, and its long side holds these pages.
const { width, height } = globalThis.screen
const turning = Math.min(width, height) >= 560 && Math.max(width, height) >= 768

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace({ name: 'Home' })
}
</script>
