// A clip shared from the phone, on its way to its publication: the copy that
// «Compartir» left here goes on being sent when Muelle opens again, and leaves
// the phone once the server has every byte.
import { effectScope, watch } from 'vue'
import { call } from 'frappe-ui'
import {
  refreshVideos,
  resumeVideo,
  sentPercent,
  videos,
} from '@/composables/socialVideo'
import { answerLost } from '@/utils/undoWindow'
import { asFile, clipDone } from '@/utils/recibido'

const followed = new Set()
// The upload outlives the page that started it, and so does this.
const scope = effectScope(true)

/** Lets the phone's copy go when the upload of `record` ends. */
export function followClip(record) {
  if (followed.has(record.clip)) return
  followed.add(record.clip)
  scope.run(() => {
    const stop = watch(
      () => videos[record.clip]?.state,
      (state) => {
        // Taken off the composer, it may still be on the saved post: the next
        // visit asks (resumeClip).
        if (!state || state === 'Uploading') return
        followed.delete(record.clip)
        clipDone(record.id)
        queueMicrotask(() => stop())
      },
      { immediate: true },
    )
  })
}

/** Whether the publication still waits for this clip. An answer that did not come is not a «no». */
async function wanted(record) {
  try {
    const post = await call('doco_marketing.api.social.get_post', {
      name: record.post.name,
    })
    return (
      post.status !== 'Cancelado' &&
      (post.media || []).some(({ video }) => video === record.clip)
    )
  } catch (error) {
    if (answerLost(error)) throw error
    return false
  }
}

/** Goes on with an upload that closing Muelle cut. */
export async function resumeClip(record) {
  // The composer may already know the video by its state alone; one with a
  // signal is being sent by this visit.
  if (videos[record.clip]?.signal) return followClip(record)
  const [file] = record.files
  if (!file || !(await wanted(record))) return clipDone(record.id)
  await refreshVideos([record.clip])
  if (videos[record.clip]?.state === 'Uploading')
    resumeVideo(record.clip, asFile(file))
  if (videos[record.clip]) followClip(record)
}

/** How an upload goes: {percent, signal}, or null once this phone has nothing left to send. */
export function clipOnItsWay(name) {
  const video = videos[name]
  if (video?.state !== 'Uploading' || !video.signal) return null
  return { percent: sentPercent(video), signal: video.signal }
}

// The composer's upload asks before the page closes. One whose clip is kept here
// goes on by itself later, and the question would stop the next share.
globalThis.addEventListener?.(
  'beforeunload',
  (event) => {
    const sending = Object.values(videos).filter(
      (video) => video.state === 'Uploading' && video.signal,
    )
    if (sending.length && sending.every(({ name }) => followed.has(name)))
      event.stopImmediatePropagation()
  },
  { capture: true },
)
