<template>
  <div class="flex h-full flex-col gap-6 px-6 py-8">
    <!-- Header -->
    <div class="flex justify-between px-2 text-ink-gray-8">
      <div class="flex flex-col gap-1 w-9/12">
        <h2
          class="flex gap-2 text-2xl-semibold leading-none h-5 text-ink-gray-8"
        >
          {{ __('Telephony Settings') }}
          <Badge
            v-if="isDirty"
            :label="__('Not Saved')"
            variant="subtle"
            theme="orange"
          />
        </h2>
        <p class="text-p-base text-ink-gray-6">
          {{ __('Configure telephony settings for your CRM') }}
        </p>
      </div>
      <div class="flex item-center space-x-2 w-3/12 justify-end">
        <Button
          v-if="isDirty"
          :loading="
            isNewDoc ? insertResource.loading : telephonyAgent.save?.loading
          "
          :label="__('Update')"
          variant="solid"
          @click="update"
        />
      </div>
    </div>

    <div v-if="telephonyAgent.doc" class="flex-1 flex flex-col overflow-y-auto">
      <div class="flex items-center justify-between gap-8 py-3 pl-2 pr-1">
        <div class="flex flex-col">
          <div class="text-p-base-medium text-ink-gray-7 truncate">
            {{ __('Default Medium') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('Default calling medium for logged-in user') }}
          </div>
        </div>
        <div class="flex items-center gap-1">
          <FormControl
            v-model="telephonyAgent.doc.default_medium"
            type="select"
            class="w-44 p-1"
            :options="mediumOptions"
            :placeholder="__('Select Medium')"
          />
          <Button
            v-if="telephonyAgent.doc.default_medium"
            icon="lucide-x"
            :tooltip="__('Clear')"
            @click="telephonyAgent.doc.default_medium = ''"
          />
        </div>
      </div>
      <template v-for="medium in enabledMedia" :key="medium.key">
        <div class="h-px border-t mx-2 border-outline-elevation-2" />
        <div class="flex items-center justify-between gap-8 py-3 pl-2 pr-1">
          <div class="flex flex-col">
            <div class="text-p-base-medium text-ink-gray-7 truncate">
              {{ __('{0} number', [medium.medium]) }}
            </div>
            <div class="text-p-sm text-ink-gray-5">
              {{
                __('The {0} number your calls go out from.', [medium.medium])
              }}
            </div>
          </div>
          <div>
            <FormControl
              v-model="telephonyAgent.doc[medium.numberField]"
              class="flex-1 truncate w-44 p-1"
              :aria-label="__('{0} number', [medium.medium])"
              :placeholder="__('Enter the {0} number', [medium.medium])"
            />
          </div>
        </div>
      </template>
      <div
        v-if="isEnabled('exotel')"
        class="flex items-center justify-between gap-8 py-3 pl-2 pr-1"
      >
        <div class="flex flex-col">
          <div class="text-p-base-medium text-ink-gray-7 truncate">
            {{ __('Personal Mobile Number') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{
              __(
                'Enter your personal mobile number used by Exotel to make calls',
              )
            }}
          </div>
        </div>
        <div>
          <FormControl
            v-model="telephonyAgent.doc.mobile_no"
            class="flex-1 truncate w-44 p-1"
            :placeholder="__('Enter Personal Mobile Number')"
            placement="bottom-end"
          />
        </div>
      </div>

      <div
        v-if="isManager()"
        class="flex items-center justify-between text-lg-semibold text-ink-gray-8 mt-4 py-3 px-2"
      >
        {{ __('Integrations') }}
      </div>

      <template v-if="isManager()">
        <template v-for="(medium, index) in configurable" :key="medium.key">
          <div
            v-if="index"
            class="h-px border-t mx-2 border-outline-elevation-2"
          />
          <div class="flex items-center justify-between py-3 px-2">
            <div class="flex flex-col gap-1">
              <span class="text-base-medium text-ink-gray-8">
                {{ medium.medium }}
              </span>
              <span class="text-p-sm text-ink-gray-6">
                {{ __("The shop's calls through {0}", [medium.medium]) }}
              </span>
            </div>
            <Button
              :label="
                isEnabled(medium.key)
                  ? __('Update Configuration')
                  : __('Configure')
              "
              @click="emit('updateStep', medium.settingsStep)"
            />
          </div>
        </template>
      </template>
    </div>
    <ErrorMessage
      :message="isNewDoc ? insertResource.error : telephonyAgent.save?.error"
    />
  </div>
</template>
<script setup>
import {
  discardSettingsDocument,
  useSettingsDraft,
} from '@/composables/settingsSession'
import {
  FormControl,
  Badge,
  ErrorMessage,
  createResource,
  toast,
} from 'frappe-ui'
import { useTelephony } from '@/composables/telephony'
import { callingMedia } from '@/telephony/media'
import { useDocument } from '@/data/document'
import { usersStore } from '@/stores/users'
import { ref, computed } from 'vue'

const { isEnabled } = useTelephony()
const enabledMedia = computed(() =>
  callingMedia.filter(({ key }) => isEnabled(key)),
)
const configurable = callingMedia.filter(({ settingsStep }) => settingsStep)
const mediumOptions = [
  { label: '', value: '' },
  ...callingMedia.map(({ medium }) => ({ label: medium, value: medium })),
]

const emit = defineEmits(['updateStep'])

const { getUser, isManager } = usersStore()

const isNewDoc = ref(false)

const { document: telephonyAgent } = useDocument(
  'CRM Telephony Agent',
  getUser().name,
  {
    onError: (err) => {
      if (err.exc_type === 'DoesNotExistError') {
        isNewDoc.value = true
        telephonyAgent.doc = {}
        telephonyAgent.originalDoc = {}
      }
    },
  },
)

const insertResource = createResource({
  url: 'frappe.client.insert',
  onSuccess: (data) => {
    isNewDoc.value = false
    telephonyAgent.doc = data
    telephonyAgent.originalDoc = JSON.parse(JSON.stringify(data))
    toast.success(__('Document created successfully'))
  },
  onError: (err) => {
    err.messages?.forEach((msg) => toast.error(msg))
  },
})

function update() {
  if (!isDirty.value) return

  if (isNewDoc.value) {
    insertResource.submit({
      doc: {
        doctype: 'CRM Telephony Agent',
        user: getUser().name,
        ...telephonyAgent.doc,
      },
    })
  } else {
    telephonyAgent.save.submit()
  }
}

const isDirty = computed(() => {
  return (
    telephonyAgent.doc &&
    telephonyAgent.originalDoc &&
    JSON.stringify(telephonyAgent.doc) !==
      JSON.stringify(telephonyAgent.originalDoc)
  )
})

useSettingsDraft({
  dirty: isDirty,
  pending: () => insertResource.loading || telephonyAgent.save?.loading,
  discard: () => discardSettingsDocument(telephonyAgent),
})
</script>
