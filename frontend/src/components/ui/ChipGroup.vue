<!-- Vendored from muelle/workspace/packages/ui@0.6.0 (0fb64390ff11). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory. -->
<!-- One labelled row of toggle chips, for a search panel or a setting: the
     kit's chip (32 px in a 44 px target), wrapping, never scrolling sideways;
     the one that is on takes the secondary container and a check (shell.css,
     .ui-chip-on). `multiple` toggles values in an array; otherwise one value
     is picked (tapping it again picks `clearValue`). A setting that must keep
     one on passes :allow-empty="false": the last tap that would leave nothing
     picked does nothing. An option with `disabled` (a channel not linked) is
     greyed and takes no tap; its label says why. The option worth
     `clearValue` («Todos») leads, never behind «+N más». -->
<template>
  <section :aria-label="label">
    <p v-if="label" class="mb-0.5 text-xs font-medium text-ink-gray-6">
      {{ label }}
    </p>
    <div class="flex flex-wrap gap-x-2">
      <button
        v-for="o in shown"
        :key="o.value"
        type="button"
        :class="[
          chipClass(isOn(o.value)),
          'disabled:cursor-default disabled:opacity-50',
        ]"
        :aria-pressed="isOn(o.value)"
        :disabled="o.disabled || undefined"
        :title="o.title || undefined"
        :data-testid="testid ? `${testid}-${o.value}` : undefined"
        @click="pick(o.value)"
      >
        <span v-if="o.color" v-bind="dotBinding(o.color)" aria-hidden="true" />
        {{ o.label }}
        <span v-if="o.count != null" class="tabular-nums font-normal">{{
          o.count
        }}</span>
      </button>
      <button
        v-if="overflow"
        type="button"
        :class="chipClass(false)"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        {{
          expanded
            ? t('Ver menos')
            : t('+{0} más', [options.length - shown.length])
        }}
      </button>
    </div>
  </section>
</template>

<script setup>
import { t } from './host'
import { computed, ref } from 'vue'
import { chipClass, dotBinding } from './chipClass'

const props = defineProps({
  label: { type: String, default: '' },
  // [{ value, label, color?, count?, title?, disabled? }]
  options: { type: Array, default: () => [] },
  multiple: { type: Boolean, default: false },
  // single mode: the value a second tap on the picked chip returns to
  clearValue: { type: [String, Number, null], default: '' },
  // false: a tap never leaves nothing picked (a setting keeps one value on)
  allowEmpty: { type: Boolean, default: true },
  testid: { type: String, default: '' },
  // long lists (companies, owners) show this many, the picked ones always
  // included, and «+N más» opens the rest in place
  max: { type: Number, default: 8 },
})
const model = defineModel({ type: [Array, String, Number, null] })

// «Todas» ('') leads: the way back from any view is never past the edge.
const allFirst = (list, all = '') => {
  const at = list.findIndex((o) => o.value === all)
  return at > 0 ? [list[at], ...list.slice(0, at), ...list.slice(at + 1)] : list
}
const expanded = ref(false)
const ordered = computed(() => allFirst(props.options, props.clearValue))
const shown = computed(() => {
  if (expanded.value || ordered.value.length <= props.max) return ordered.value
  const head = ordered.value.slice(0, props.max)
  const picked = ordered.value.filter((o) => isOn(o.value) && !head.includes(o))
  return [...head, ...picked]
})
const overflow = computed(() => props.options.length > props.max)
function isOn(value) {
  return props.multiple
    ? (model.value || []).includes(value)
    : model.value === value
}
function pick(value) {
  if (props.multiple) {
    const list = model.value || []
    const next = list.includes(value)
      ? list.filter((x) => x !== value)
      : [...list, value]
    if (next.length || props.allowEmpty) model.value = next
  } else if (!isOn(value)) model.value = value
  else if (props.allowEmpty) model.value = props.clearValue
}
</script>
