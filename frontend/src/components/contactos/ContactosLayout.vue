<template>
  <ModuleLayout class="c-workspace" title="Contactos" :aside="false">
    <slot />
  </ModuleLayout>
</template>
<script setup>
import './contactos.css'
import ModuleLayout from '@/components/shell/ModuleLayout.vue'

defineOptions({ inheritAttrs: false })
</script>
