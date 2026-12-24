<!--
  RecurringSheet — «Publicaciones que se repiten», for the managers of Redes: each rule
  prepares a draft every day or every week, and the draft waits for approval like any
  other. The list turns them on and off; one opens in the same sheet to change it.
  Server: doco_marketing api/social_recurring.py.
-->
<template>
  <BottomSheet
    :open="open"
    :title="
      !form
        ? __('Publicaciones que se repiten')
        : form.name
          ? __('Cambiar la regla')
          : __('Nueva regla')
    "
    :dismissible="!busy"
    @update:open="(on) => emit('update:open', on)"
  >
    <p v-if="problem" role="alert" class="pb-3 text-base text-ink-red-7">
      {{ problem }}
    </p>
    <template v-if="!form">
      <p v-if="!data && !problem" class="py-6 text-base text-ink-gray-7">
        {{ __('Cargando…') }}
      </p>
      <p
        v-else-if="data && !rules.length"
        class="py-2 text-base text-ink-gray-8"
      >
        {{
          __(
            'Muelle puede preparar un borrador cada día o cada semana. Tú lo apruebas.',
          )
        }}
      </p>
      <ListGroup v-else-if="data">
        <div
          v-for="rule in rules"
          :key="rule.name"
          class="flex items-center gap-1 pr-3"
          :data-rule="rule.name"
        >
          <button
            type="button"
            class="state-layer min-h-14 min-w-0 flex-1 px-4 py-2 text-left"
            @click="edit(rule)"
          >
            <span class="block text-base font-medium text-ink-gray-9">{{
              ruleWords(rule)
            }}</span>
            <span class="block truncate text-sm text-ink-gray-7">{{
              [shopName(rule.shop), ...rule.channels.map(channelName)]
                .filter(Boolean)
                .join(', ')
            }}</span>
          </button>
          <Switch
            :model-value="Boolean(rule.enabled)"
            :aria-label="ruleWords(rule)"
            :disabled="busy"
            data-testid="rule-on"
            @update:model-value="(on) => turn(rule, on)"
          />
        </div>
      </ListGroup>
    </template>

    <div v-else class="space-y-4">
      <ChipGroup
        v-model="form.rule_type"
        :options="RULE_KINDS.map((k) => ({ value: k.value, label: k.label() }))"
        :allow-empty="false"
        :label="__('De qué trata')"
        testid="rule-kind"
      />
      <Field
        v-if="shopOptions.length > 1"
        v-model="form.shop"
        type="select"
        :label="__('Sucursal')"
        :options="
          shopOptions.map((s) => ({ value: s.name, label: s.shop_name }))
        "
      />
      <ChipGroup
        v-model="form.cadence"
        :options="[
          { value: 'Daily', label: __('Cada día') },
          { value: 'Weekly', label: __('Cada semana') },
        ]"
        :allow-empty="false"
        :label="__('Cada cuándo')"
        testid="rule-cadence"
      />
      <div class="grid grid-cols-2 gap-2">
        <Field
          v-if="form.cadence === 'Weekly'"
          v-model="form.weekday"
          type="select"
          :label="__('Día')"
          :options="weekdays()"
        />
        <Field
          v-model="form.at_time"
          type="time"
          :label="__('A qué hora sale')"
          data-testid="rule-time"
        />
      </div>
      <ChipGroup
        v-model="form.channels"
        multiple
        :options="
          (data?.channels || []).map((c) => ({
            value: c,
            label: channelName(c),
          }))
        "
        :label="__('Dónde sale')"
        testid="rule-channel"
      />
      <template v-if="form.rule_type === 'Evergreen Recycle'">
        <Field
          v-model="form.post_kind_filter"
          type="select"
          :label="__('Tipo de publicación')"
          :options="[
            { value: '', label: __('Cualquiera') },
            ...KINDS.map((kind) => ({ value: kind, label: kind })),
          ]"
        />
        <Field
          v-model="form.min_gap_days"
          type="number"
          :label="__('Días antes de repetir la misma')"
        />
      </template>
      <template v-else>
        <Field
          v-model="form.item_group"
          type="select"
          :label="__('Grupo de productos')"
          :options="[
            { value: '', label: __('Todos') },
            ...(data?.item_groups || []).map((g) => ({ value: g, label: g })),
          ]"
        />
        <Field
          v-model="form.max_items"
          type="number"
          :label="__('Cuántos productos')"
        />
      </template>
    </div>

    <template v-if="data" #actions>
      <template v-if="form">
        <Button
          v-if="form.name"
          size="lg"
          class="min-h-11"
          variant="ghost"
          theme="red"
          :label="asked ? __('Borrar la regla') : __('Borrar')"
          :disabled="busy"
          data-testid="rule-delete"
          @click="asked ? remove() : (asked = true)"
        />
        <Button
          size="lg"
          class="min-h-11"
          variant="ghost"
          :label="__('Cancelar')"
          :disabled="busy"
          @click="form = null"
        />
        <Button
          size="lg"
          class="min-h-12"
          variant="solid"
          :label="__('Guardar la regla')"
          :loading="busy"
          :disabled="!form.channels.length || !form.at_time"
          data-testid="rule-save"
          @click="save"
        />
      </template>
      <Button
        v-else
        size="lg"
        class="min-h-12"
        variant="solid"
        :label="__('Nueva regla')"
        data-testid="rule-new"
        @click="edit(blankRule(start || shopOptions[0]?.name))"
      />
    </template>
  </BottomSheet>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { call, toast } from 'frappe-ui'
import {
  BottomSheet,
  Button,
  ChipGroup,
  Field,
  ListGroup,
  Switch,
} from '@/components/ui'
import { KINDS, channelName } from '@/composables/socialCalendar'
import {
  RULE_KINDS,
  blankRule,
  ruleWords,
  weekdays,
} from '@/composables/socialRules'
import { errorText } from '@/utils/errorText'

const props = defineProps({
  open: { type: Boolean, default: false },
  shopOptions: { type: Array, default: () => [] },
  start: { type: String, default: '' },
})
const emit = defineEmits(['update:open'])

const API = 'doco_marketing.api.social_recurring.'
const data = ref(null)
const form = ref(null)
const busy = ref(false)
const problem = ref('')
// The first tap on «Borrar» asks, the second deletes.
const asked = ref(false)
const rules = computed(() => data.value?.rules || [])
const shopName = (name) =>
  props.shopOptions.length > 1
    ? props.shopOptions.find((s) => s.name === name)?.shop_name || ''
    : ''

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    form.value = null
    problem.value = ''
    try {
      data.value = await call(`${API}get_rules`)
    } catch (error) {
      problem.value = errorText(error, __('No se pudieron leer las reglas.'))
    }
  },
  { immediate: true },
)

function edit(rule) {
  problem.value = ''
  asked.value = false
  form.value = {
    ...rule,
    item_group: rule.item_group || '',
    post_kind_filter: rule.post_kind_filter || '',
    channels: [...rule.channels],
  }
}

async function run(task) {
  busy.value = true
  problem.value = ''
  try {
    await task()
    return true
  } catch (error) {
    problem.value = errorText(error, __('No se pudo guardar.'))
    return false
  } finally {
    busy.value = false
  }
}
async function keep(rule) {
  const saved = await call(`${API}save_rule`, { payload: JSON.stringify(rule) })
  const at = rules.value.findIndex((r) => r.name === saved.name)
  if (at < 0) data.value.rules.push(saved)
  else data.value.rules.splice(at, 1, saved)
}
const turn = (rule, on) => run(() => keep({ ...rule, enabled: on ? 1 : 0 }))
const save = () =>
  run(async () => {
    await keep(form.value)
    form.value = null
    toast.success(__('Regla guardada'))
  })
const remove = () =>
  run(async () => {
    const { name } = form.value
    await call(`${API}delete_rule`, { name })
    data.value.rules = rules.value.filter((r) => r.name !== name)
    form.value = null
    toast.success(__('Regla borrada'))
  })
</script>
