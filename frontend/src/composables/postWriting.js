// What a person writes on a publication that came from «Compartir», kept on the
// phone while it is not saved: a reload, a phone that closes Muelle or a step
// back do not lose it. It comes back when that publication opens again, unless
// the server's copy changed meanwhile (it was saved, or somebody else wrote).
import { onScopeDispose, ref, watch } from 'vue'
import { call, toast } from 'frappe-ui'
import { sessionUser } from '@/composables/liveList'
import { changes, forget, note, posts } from '@/utils/recibido'

const FIELDS = [
  'title',
  'channels',
  'captions',
  'media',
  'scheduled_time',
  'cta_type',
  'cta_link',
  'first_comment',
  'options',
]

/** The publication whose writing is on screen now, '' with none. */
export const writingOn = ref('')

const copy = (value) => JSON.parse(JSON.stringify(value))
const written = (form) =>
  copy(Object.fromEntries(FIELDS.map((key) => [key, form[key]])))
// A clip gets its address when the server ends preparing it: nobody wrote that.
const mark = (values) =>
  JSON.stringify(values, (key, value) =>
    value?.video ? { ...value, media_file: '' } : value,
  )
function write(form, values) {
  const clips = new Map(
    form.media.filter((m) => m.video).map((m) => [m.video, m.media_file]),
  )
  const kept = copy(values)
  // A clip added and not saved went away when the composer closed.
  kept.media = kept.media.filter((m) => !m.video || clips.has(m.video))
  for (const row of kept.media)
    if (row.video) row.media_file = clips.get(row.video)
  for (const key of FIELDS) form[key] = kept[key]
}

/** The share a publication came from, while it is on this phone. */
async function shareOf(name) {
  // Nothing was ever shared on most devices: their database is not made here.
  const made = await window.indexedDB?.databases?.()
  if (!made?.some((one) => one.name === 'muelle-recibido')) return null
  return (await posts(sessionUser())).find((share) => share.post.name === name)
}

/** When the server's copy last changed, '' with no answer. */
const savedAt = (name) =>
  call('frappe.client.get_value', {
    doctype: 'Social Post',
    filters: name,
    fieldname: 'modified',
  }).then(
    (row) => row?.modified || '',
    () => '',
  )

/** Follows the composer: `form` is its post and `open` whether it is on screen. */
export function keepWriting(form, open) {
  // {share, name, form, base, at}: the publication on screen, when it came from a share.
  let now = null
  let asked = null

  async function begin(shown) {
    asked = shown
    const base = written(shown)
    const share = await shareOf(shown.name).catch(() => null)
    // Another post took its place while the phone looked.
    if (!share || asked !== shown) return
    now = { share, name: shown.name, form: shown, base }
    now.at = savedAt(shown.name)
    writingOn.value = shown.name
    const { kept } = share
    if (!kept) return
    if (mark(kept.base) !== mark(base)) return note(share.id, { kept: null })
    write(shown, kept.written)
    toast.info(__('What you had written is back', null, 'Recibido'), {
      action: {
        label: __('Discard it', null, 'Recibido'),
        onClick: () => discard(share, shown, base),
      },
    })
  }

  async function discard(share, shown, base) {
    if (now?.form !== shown) return
    await note(share.id, { kept: null })
    const clean = { ...shown }
    write(clean, base)
    // Another object, as when the composer reads the post again: its panels follow.
    form.value = clean
  }

  // One write at a time, and always the last words.
  let writing = false
  let again = false
  async function keep() {
    again = true
    if (writing) return
    writing = true
    while (again && now) {
      again = false
      const values = written(now.form)
      const changed = mark(values) !== mark(now.base)
      await note(now.share.id, {
        kept: changed ? { base: now.base, written: values } : null,
      }).catch(() => {})
    }
    writing = false
  }

  /** `left`: another post took its place, and the composer had asked first. */
  async function end(left = false) {
    asked = null
    if (!now) return
    const { share, name, form: last, base, at } = now
    now = null
    writingOn.value = ''
    const waits = !left && mark(written(last)) !== mark(base)
    if (waits) {
      const [before, after] = await Promise.all([at, savedAt(name)])
      if (!before || before === after || !after) return (changes.value += 1)
    }
    if (share.clip) await note(share.id, { kept: null })
    else await forget(share.id)
  }

  watch(
    [form, open],
    ([shown, isOpen]) => {
      if (!isOpen) return void end()
      if (asked === shown) return
      if (now && now.name !== shown.name) end(true)
      if (shown.name) begin(shown)
    },
    { immediate: true },
  )
  watch(form, () => now?.form === form.value && keep(), { deep: true })
  onScopeDispose(() => end())
}
