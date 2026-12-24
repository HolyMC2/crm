<!--
  SocialPlaces — the place each branch shows on its posts in Instagram and Facebook. Opened
  from Ajustes › Social (redes); the composer's «Más opciones» opens the same sheet.
  Server: doco_marketing api/social_options.py place_settings.
-->
<template>
  <section v-if="shops.length" data-testid="social-places">
    <h3 class="mb-2 text-base-medium text-ink-gray-8">
      {{ __('Ubicación en las publicaciones') }}
    </h3>
    <ListGroup>
      <ListRow
        v-for="s in shops"
        :key="s.name"
        :title="s.shop_name || s.name"
        :subtitle="s.place_name || __('Sin ubicación')"
        :data-testid="`place-of-${s.name}`"
        v-on="canEdit ? { click: () => (editing = s) } : {}"
      >
        <template v-if="canEdit" #trailing>
          <span
            class="lucide-pencil size-5 text-ink-gray-6"
            aria-hidden="true"
          />
        </template>
      </ListRow>
    </ListGroup>
    <PlaceSheet
      v-if="editing"
      :key="editing.name"
      open
      :shop="editing.name"
      :current="editing.place_name || ''"
      @chosen="(place) => (editing.place_name = place.name)"
      @update:open="(on) => on || (editing = null)"
    />
  </section>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { call } from 'frappe-ui'
import { ListGroup, ListRow } from '@/components/ui'
import PlaceSheet from '@/components/doco/social/composer/PlaceSheet.vue'

const shops = ref([])
const canEdit = ref(false)
const editing = ref(null)

onMounted(async () => {
  try {
    const out = await call('doco_marketing.api.social_options.place_settings')
    canEdit.value = Boolean(out?.can_edit)
    shops.value = out?.shops || []
  } catch {
    // An older server has no places: the rest of the page is still useful.
    shops.value = []
  }
})
</script>
