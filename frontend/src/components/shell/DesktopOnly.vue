<template>
  <!-- Shell D3: a set-up screen built for a desk (campaigns, forms, social,
       automations, score rules, webshop) opened on a phone or a narrow
       window. Say so, and give the way back. -->
  <EmptyState
    state="empty"
    :title="__('Open it on a computer')"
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

function goBack() {
  if (window.history.state?.back) router.back()
  else router.replace({ name: 'Home' })
}
</script>
