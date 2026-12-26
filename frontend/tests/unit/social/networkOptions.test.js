// «Más opciones» of a post: only what the chosen networks take, on the form at the tap,
// and «Borrar de las redes», where the post is gone only when each network says so.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

const state = vi.hoisted(() => ({ call: vi.fn(), done: vi.fn() }))
vi.mock('frappe-ui', async () => ({
  ...(await (
    await import('../helpers/frappeUi.js')
  ).frappeUi(['call', 'createResource', 'toast'])),
  call: (...args) => state.call(...args),
  toast: { success: (...args) => state.done(...args), error: vi.fn() },
}))
// The sheet's own behaviour is the kit's: here its content is on screen while it is open.
vi.mock('@/components/ui', async (importOriginal) => {
  const { h } = await import('vue')
  return {
    ...(await importOriginal()),
    BottomSheet: {
      props: ['open', 'title'],
      emits: ['update:open', 'closed'],
      watch: {
        open(on) {
          if (!on) this.$emit('closed')
        },
      },
      render() {
        if (!this.open) return null
        const { default: body, actions } = this.$slots
        return h('section', { 'data-sheet': this.title }, [
          body?.(),
          actions?.(),
        ])
      },
    },
  }
})

import NetworkOptions from '@/components/doco/social/composer/NetworkOptions.vue'
import SocialPlaces from '@/components/Settings/SocialPlaces.vue'
import {
  accountOf,
  groupsFor,
  missingIn,
  noOptions,
} from '@/composables/postOptions'
import { buildPayload, channelName } from '@/composables/socialCalendar'
import { videos } from '@/composables/socialVideo'

const API = 'doco_marketing.api.social_options.'
const PHOTO = { media_file: '/files/a.jpg', media_type: 'Image' }
const VIDEO = { media_file: '/files/v.mp4', media_type: 'Video', video: 'v1' }
const PLACE = { name: 'Celulares Centro', can_set: true }

let app
let root
let form
let changed
let answers

async function settle(n = 12) {
  for (let i = 0; i < n; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
const at = (id) => root.querySelector(`[data-testid="${id}"]`)
async function tap(target) {
  const element = typeof target === 'string' ? at(target) : target
  element.click()
  await vi.dynamicImportSettled()
  await settle()
}
async function type(id, text) {
  const input = at(id).matches('input') ? at(id) : at(id).querySelector('input')
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await settle()
}

async function mount(values, editable = true, component = NetworkOptions) {
  form = ref({
    name: 'SP-1',
    shop: 'Centro',
    source: 'Manual',
    channels: ['IG Feed', 'IG Story'],
    captions: { 'IG Feed': '¿Cuál te gusta más?' },
    media: [PHOTO, VIDEO],
    ...values,
  })
  changed = vi.fn()
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({
    render: () =>
      h(component, {
        modelValue: form.value,
        editable,
        onChanged: changed,
      }),
  })
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
  await settle()
}

beforeEach(() => {
  answers = {
    get: { options: noOptions(), place: PLACE },
    networks: { status: 'Published', can_delete: true, channels: [] },
  }
  state.done.mockReset()
  state.call.mockReset().mockImplementation(async (url) => {
    const answer = answers[url.replace(API, '')]
    if (answer instanceof Error) throw answer
    return answer
  })
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  app = null
  for (const name of Object.keys(videos)) delete videos[name]
})

describe('which options a post has', () => {
  it('depends on the networks and the pieces', () => {
    const on = (channels, media, place = PLACE) =>
      Object.entries(groupsFor(channels, media, place))
        .filter(([, shown]) => shown)
        .map(([key]) => key)
    expect(on(['FB Story'], [PHOTO])).toEqual([])
    expect(on(['FB Story'], [PHOTO, VIDEO])).toEqual(['story'])
    expect(on(['FB Feed'], [PHOTO, VIDEO])).toEqual(['place'])
    expect(on(['FB Feed'], [PHOTO], { name: '', can_set: false })).toEqual([])
    expect(on(['IG Feed'], [PHOTO, VIDEO])).toEqual([
      'carousel',
      'place',
      'people',
    ])
  })

  it('knows an Instagram account and what a poll still needs', () => {
    expect(accountOf(' @Ana.Repara ')).toBe('ana.repara')
    expect(accountOf('ana repara')).toBe('')
    expect(accountOf('x'.repeat(31))).toBe('')
    const post = { channels: ['IG Reel'], captions: { 'IG Reel': '¿Cuál?' } }
    const poll = { ...noOptions(), addon: 'Encuesta', poll: ['Negra'] }
    expect(missingIn(poll, post)).toContain('dos opciones')
    expect(missingIn({ ...poll, poll: ['a', 'b'] }, post)).toBe('')
    expect(missingIn(poll, { ...post, captions: {} })).toContain('la pregunta')
    expect(missingIn(poll, { ...post, channels: ['FB Feed'] })).toBe('')
  })

  it('names each network in words', () => {
    expect(
      ['FB Feed', 'FB Story', 'IG Reel', 'TikTok'].map(channelName),
    ).toEqual([
      'Facebook',
      'Historia de Facebook',
      'Reel de Instagram',
      'TikTok',
    ])
  })
})

describe('«Más opciones»', () => {
  it('is not there when no network takes any', async () => {
    await mount({ channels: ['FB Story'], media: [PHOTO] })
    expect(at('network-options')).toBe(null)
  })

  it('sends nothing until somebody touches an option', async () => {
    await mount()
    expect(state.call).toHaveBeenCalledWith(API + 'get', { name: 'SP-1' })
    expect(at('more-options').textContent).toContain('Celulares Centro')
    expect(buildPayload(form.value, 'Draft').options).toBeUndefined()
  })

  it('the piece of the story and the video of the carousel go on the pictures', async () => {
    await mount()
    await tap('more-options')
    expect(at('story-1').getAttribute('aria-checked')).toBe('true')
    await tap('story-0')
    expect(form.value.media.map((m) => m.to_story)).toEqual([1, 0])
    await tap('in-carousel')
    expect(form.value.media[1].in_carousel).toBe(1)
    expect(at('more-options').textContent).toContain('historia con la foto')
  })

  it('says why the video does not go to the story', async () => {
    videos.v1 = { name: 'v1', networks: { 'IG Story': 'Dura 1:20.' } }
    await mount()
    await tap('more-options')
    expect(at('story-0').getAttribute('aria-checked')).toBe('true')
    expect(at('options-sheet').textContent).toContain(
      'El video no cabe en la historia. Dura 1:20.',
    )
  })

  it('collaborators, place and poll travel with the save', async () => {
    await mount()
    await tap('more-options')
    await tap('use-place')
    await type('person', 'ana repara')
    await tap('invite')
    expect(root.textContent).toContain('Así no se escribe una cuenta')
    for (const name of ['@Ana.Repara', 'luis', 'fundas.mx']) {
      await type('person', name)
      await tap('invite')
    }
    expect(at('person')).toBe(null)
    await tap('person-luis')
    await tap(
      [...root.querySelectorAll('[role="radio"]')].find(
        (b) => b.textContent.trim() === 'Encuesta',
      ),
    )
    expect(at('question').textContent).toContain('¿Cuál te gusta más?')
    await type('choice-0', 'Negra')
    expect(at('more-options').textContent).toContain('dos opciones')
    await type('choice-1', 'Azul rey')
    expect(at('choice-2')).not.toBe(null)
    expect(buildPayload(form.value, 'Draft').options).toEqual({
      place: false,
      collaborators: ['ana.repara', 'fundas.mx'],
      addon: 'Encuesta',
      poll: ['Negra', 'Azul rey'],
    })
  })

  it('a manager puts the place of the branch from here', async () => {
    answers.get.place = { name: '', can_set: true }
    answers.find_places = {
      places: [{ id: '9', name: 'Centro', address: 'Calle 5' }],
      why: '',
    }
    answers.set_place = { name: 'Centro', can_set: true }
    await mount()
    await tap('more-options')
    await tap('choose-place')
    expect(at('save-place').disabled).toBe(true)
    await tap('place')
    await tap('save-place')
    expect(state.call).toHaveBeenCalledWith(API + 'set_place', {
      shop: 'Centro',
      page: '9',
      query: '',
    })
    expect(at('use-place').getAttribute('aria-checked')).toBe('true')
    expect(at('more-options').textContent).toContain('Centro')
  })

  it('an older server leaves the composer as it was', async () => {
    answers.get = new Error('404')
    await mount({ channels: ['FB Feed'], media: [PHOTO] })
    expect(at('network-options')).toBe(null)
  })
})

describe('«Borrar de las redes»', () => {
  const row = (channel, over) => ({
    channel,
    state: 'live',
    left_out: [],
    why: '',
    next: '',
    permission: '',
    by_hand: false,
    ...over,
  })

  it('stays open with the reason while a network keeps its copy', async () => {
    const told = 'Salió sin la ubicación: Instagram no la aceptó.'
    answers.networks.channels = [
      row('FB Feed'),
      row('IG Feed', { left_out: [told] }),
      row('IG Reel', { left_out: [told] }),
      row('IG Story', { state: 'ended' }),
    ]
    answers.delete = {
      status: 'Published',
      can_delete: true,
      channels: [
        row('FB Feed', { state: 'gone' }),
        row('IG Feed', {
          why: 'A la conexión con Instagram le falta el permiso para borrar.',
          next: 'Bórrala en la app.',
        }),
        row('IG Reel'),
      ],
    }
    await mount({ status: 'Published' }, false)
    expect(root.querySelectorAll('[data-testid="left-out"]')).toHaveLength(1)
    await tap('open-delete')
    expect(at('delete-go').textContent).toContain('Borrar de 3 redes')
    await tap(root.querySelector('[data-red="IG Reel"] input'))
    await tap('delete-go')
    expect(state.call).toHaveBeenLastCalledWith(API + 'delete', {
      name: 'SP-1',
      channels: '["FB Feed","IG Feed"]',
    })
    expect(root.querySelector('[data-red="FB Feed"]').textContent).toContain(
      'Borrada',
    )
    expect(root.querySelector('[data-red="IG Feed"]').textContent).toContain(
      'le falta el permiso para borrar',
    )
    expect(state.done).not.toHaveBeenCalled()
    expect(changed).not.toHaveBeenCalled()
  })

  it('closes and reads the post again once none has it', async () => {
    answers.networks.channels = [row('IG Feed')]
    answers.delete = {
      status: 'Cancelado',
      can_delete: true,
      channels: [row('IG Feed', { state: 'gone' })],
    }
    await mount({ status: 'Published' }, false)
    await tap('open-delete')
    await tap('delete-go')
    expect(state.done).toHaveBeenCalledWith('Borrada de las redes')
    expect(changed).toHaveBeenCalledOnce()
    expect(at('delete-sheet')).toBe(null)
  })

  it('is not offered to who may not, nor for what was published by hand or on TikTok', async () => {
    answers.networks = {
      can_delete: false,
      channels: [row('IG Feed')],
    }
    await mount({ status: 'Published' }, false)
    expect(at('open-delete')).toBe(null)
    app.unmount()
    root.remove()
    answers.networks = {
      can_delete: true,
      channels: [row('IG Feed', { by_hand: true })],
    }
    await mount({ status: 'Published' }, false)
    expect(at('open-delete')).toBe(null)
    app.unmount()
    root.remove()
    state.call.mockClear()
    await mount({ status: 'Published', source: 'TikTok' }, false)
    expect(state.call).not.toHaveBeenCalled()
  })
})

describe('Ajustes › Social: the place of each branch', () => {
  it('shows it and only a manager opens it', async () => {
    const shops = [{ name: 'Centro', shop_name: 'Centro', place_name: '' }]
    answers.place_settings = { can_edit: false, shops }
    await mount({}, true, SocialPlaces)
    expect(at('place-of-Centro').textContent).toContain('Sin ubicación')
    expect(at('place-of-Centro').tagName).toBe('DIV')
    app.unmount()
    root.remove()
    answers.place_settings = { can_edit: true, shops }
    answers.find_places = { places: [], why: 'Tu página no tiene dirección.' }
    await mount({}, true, SocialPlaces)
    await tap('place-of-Centro')
    expect(at('place-said').textContent).toContain('no tiene dirección')
  })
})
