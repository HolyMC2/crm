<template>
  <TextEditor
    :content="value"
    :placeholder="placeholder"
    :editable="!disabled"
    :editor-class="editorClasses"
    :fixed-menu="disabled ? false : fixedMenu"
    :bubble-menu="bubbleMenu"
    v-bind="$attrs"
    @change="onContentChange"
    @blur="onBlur"
  />
</template>

<script setup>
import { TextEditor } from 'frappe-ui/experimental'
import { computed, ref } from 'vue'

const props = defineProps({
  value: { type: String, default: '' },
  placeholder: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  editorClass: { type: String, default: '' },
  variant: {
    type: String,
    default: 'subtle',
    validator: (v) => ['outline', 'subtle', 'ghost'].includes(v),
  },
  fixedMenu: { type: Boolean, default: true },
  bubbleMenu: { type: Boolean, default: false },
})

const emit = defineEmits(['change'])

const editorClasses = computed(() => {
  const defaultClass = 'max-h-[40vh] overflow-y-auto min-w-full'

  const variantMap = {
    outline: props.disabled
      ? 'border border-t rounded-6 bg-surface-base'
      : 'border border-t-0 rounded-b-6 bg-surface-base',
    subtle: props.disabled
      ? 'border border-t rounded-6 bg-surface-gray-2'
      : 'border border-t-0 rounded-b-6 bg-surface-gray-2',
    ghost: 'bg-transparent',
  }
  const variantClass = variantMap[props.variant]

  const sizeClasses = props.disabled
    ? 'prose-sm min-h-[4rem] p-2'
    : 'prose-sm min-h-[8rem] p-2'

  const disableClass = props.disabled ? 'opacity-60' : ''

  return [
    variantClass,
    sizeClasses,
    defaultClass,
    disableClass,
    props.editorClass,
  ]
})

const latestContent = ref(props.value)
const isDirty = ref(false)

function onContentChange(val) {
  latestContent.value = val
  if (val !== (props.value ?? '')) isDirty.value = true
}

function onBlur() {
  if (!isDirty.value) return
  isDirty.value = false
  emit('change', latestContent.value)
}
</script>
