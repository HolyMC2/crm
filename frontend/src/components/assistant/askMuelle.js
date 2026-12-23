// The Muelle button, wherever the shell draws it (the phone's command bar, the
// desktop rail): a tap opens the chat; held, it records a note that is sent on
// letting go, without opening anything first.
import { computed } from 'vue'
import { assistantVoice, loadAssistant } from './assistantDoor'
import { primeSound } from './readAloud'
import { holdToTalk, recordable } from './voiceNote'

const canTalk = computed(() =>
  Boolean(assistantVoice.value?.enabled && recordable()),
)

export const askLabel = computed(() =>
  canTalk.value ? __('Ask Muelle, or hold to talk') : __('Ask Muelle'),
)

/** The button's handlers, for `v-on`. */
export function askMuelleButton(tap) {
  return holdToTalk({
    tap,
    can: () => canTalk.value,
    note: () => {
      primeSound()
      return {
        maxSeconds: assistantVoice.value?.max_seconds,
        deliver: (blob, about) =>
          loadAssistant().then((module) => module.sendVoice(blob, about)),
      }
    },
  })
}
