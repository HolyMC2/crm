<template>
  <!-- What Meta said the last time about each page of the branch, in «Conexión con Meta». -->
  <div>
    <p class="text-sm text-ink-gray-7">
      {{
        __(
          'Meta no avisa de todo: las menciones en grupos de Facebook no están garantizadas.',
        )
      }}
    </p>
    <p v-if="loading" class="mt-2 text-sm text-ink-gray-7" role="status">
      {{ __('Consultando configuración…') }}
    </p>
    <p v-if="error" class="mt-2 text-sm text-ink-red-7" role="alert">
      {{ error }}
    </p>
    <p
      v-if="!loading && !error && !connections.length"
      class="mt-2 text-sm text-ink-gray-7"
    >
      {{ __('No hay páginas configuradas para esta vista.') }}
    </p>
    <ul class="mt-2 space-y-3">
      <li
        v-for="(connection, index) in connections"
        :key="`${connection.page_id}-${index}`"
        class="text-sm"
      >
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-medium text-ink-gray-8">{{
            connection.label
          }}</span>
          <span class="text-ink-gray-7">{{
            __(
              captureHealthLabel(
                verified[connection.page_id]?.state || connection.state,
              ),
            )
          }}</span>
          <Button
            v-if="canVerify"
            size="lg"
            class="ml-auto min-h-11"
            :disabled="!!checking && checking !== connection.page_id"
            :loading="checking === connection.page_id"
            :label="__('Verificar en Meta')"
            @click="verify(connection.page_id)"
          />
        </div>
        <p class="mt-1 text-sm text-ink-gray-7">
          {{ __('Última mención que llegó:') }}
          {{ said(connection.last_stored_mention_at) }}
        </p>
        <p class="text-sm text-ink-gray-7">
          {{ __('Último comentario que llegó:') }}
          {{ said(connection.last_stored_comment_at) }}
        </p>
        <p
          v-if="verified[connection.page_id]?.checked_at"
          class="text-sm text-ink-gray-7"
        >
          {{ __('Comprobado:') }}
          {{ said(verified[connection.page_id].checked_at) }}
        </p>
      </li>
    </ul>
    <p v-if="truncated" class="mt-2 text-sm text-ink-gray-7">
      {{ __('Hay más páginas. Filtra por sucursal para verlas.') }}
    </p>
    <Button
      v-if="error"
      size="lg"
      class="mt-2 min-h-11"
      :label="__('Reintentar diagnóstico')"
      @click="reload"
    />
  </div>
</template>

<script setup>
import { onBeforeUnmount, ref, watch } from 'vue'
import { call } from 'frappe-ui'
import Button from '@/components/ui/Button.vue'
import { whenWords } from '@/composables/socialCalendar'
import { sessionStore } from '@/stores/session'
import {
  captureHealthLabel,
  newCaptureHealthRequests,
} from '@/utils/socialCaptureHealth'

const said = (when) => (when ? whenWords(String(when)) : __('ninguno'))

const props = defineProps({ shop: { type: String, default: '' } })
const session = sessionStore()
const requests = newCaptureHealthRequests()
const connections = ref([])
const verified = ref({})
const canVerify = ref(false)
const loading = ref(false)
const checking = ref('')
const error = ref('')
const truncated = ref(false)

async function reload() {
  const request = requests.invalidate()
  connections.value = []
  verified.value = {}
  checking.value = ''
  canVerify.value = false
  error.value = ''
  loading.value = !!session.user
  if (!session.user) return
  try {
    const result = await call(
      'doco_marketing.services.social.capture_health.get_capture_health',
      { shop: props.shop || null },
    )
    if (!requests.current(request)) return
    connections.value = result.connections || []
    canVerify.value = result.can_verify === true
    truncated.value = result.truncated === true
  } catch {
    if (requests.current(request)) {
      error.value = __(
        'El diagnóstico no está disponible. Revisa el acceso y la versión de la integración. La captura manual sigue disponible.',
      )
    }
  } finally {
    if (requests.current(request)) loading.value = false
  }
}

async function verify(pageId) {
  if (checking.value || !canVerify.value) return
  const request = requests.invalidate()
  checking.value = pageId
  error.value = ''
  try {
    const result = await call(
      'doco_marketing.services.social.capture_health.inspect_page',
      { page_id: pageId },
    )
    if (requests.current(request)) verified.value[pageId] = result
  } catch {
    if (requests.current(request))
      error.value = __(
        'No se pudo verificar la página. Revisa el acceso e intenta de nuevo.',
      )
  } finally {
    if (requests.current(request)) checking.value = ''
  }
}

watch([() => props.shop, () => session.user], reload, { immediate: true })
onBeforeUnmount(() => requests.invalidate())
</script>
