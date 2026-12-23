<!-- The person's face in the shell (the account button, Más, Mi perfil): their
     photo, else the kit's initials, the same two letters as every list. -->
<template>
  <span
    class="flex flex-none items-center justify-center overflow-hidden rounded-full bg-surface-gray-3 font-semibold text-ink-gray-8"
    :class="SIZES[size]"
  >
    <img v-if="image" :src="image" alt="" class="size-full object-cover" />
    <span v-else aria-hidden="true">{{ initials(name) || '?' }}</span>
  </span>
</template>
<script setup>
import { initials } from '@/components/ui/host'

defineProps({
  name: { type: String, default: '' },
  image: { type: String, default: '' },
  /** sm: the account button; md: a sheet's first row; lg: the profile. */
  size: { type: String, default: 'md' },
})
const SIZES = Object.freeze({
  sm: 'size-8 text-xs',
  md: 'size-10 text-sm',
  lg: 'size-16 text-xl',
})
</script>
