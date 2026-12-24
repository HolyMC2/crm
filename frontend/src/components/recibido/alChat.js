// A share into the composer of one chat, as the catálogo's «Enviar» does: the
// inbox opens on it and the draft waits there with its file. Nothing is sent;
// that tap is the person's.
import { toast } from 'frappe-ui'
import {
  activeDeal,
  composerDraft,
  setComposerDraft,
} from '@/composables/inbox'

export const LOOK_MS = 200
export const GIVE_UP_MS = 20000

const pause = () => new Promise((resolve) => setTimeout(resolve, LOOK_MS))

async function offer(router, chat, draft) {
  const until = Date.now() + GIVE_UP_MS
  let looks = 0
  while (Date.now() < until) {
    await pause()
    const { name, query } = router.currentRoute.value
    if (looks > 1 && !composerDraft.value) return true
    if (name !== 'Inbox' || query.deal !== chat.name) break
    // A look after the chat is the open one: the composer there is that chat's.
    // One that mounts later takes the draft the next time it is offered.
    looks = activeDeal.value === chat.name ? looks + 1 : 0
    if (looks > 1) setComposerDraft(draft)
  }
  composerDraft.value = null
  return false
}

/**
 * Opens `chat` and answers true once its composer took the draft (it clears
 * composerDraft), or false when it did not in time or the person went elsewhere.
 */
export async function openChatWith(router, chat, draft) {
  await router.push({
    name: 'Inbox',
    query: { deal: chat.name, doctype: chat.doctype },
  })
  const taken = await offer(router, chat, draft)
  if (!taken)
    toast.error(
      __(
        'The chat did not take it. It is still in Received.',
        null,
        'Recibido',
      ),
    )
  return taken
}
