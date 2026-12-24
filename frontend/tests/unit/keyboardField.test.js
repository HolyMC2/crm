import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { watchKeyboard } from '@/composables/keyboard'

// A phone's keyboard over the field being written (composables/keyboard.js).

const viewport = new EventTarget()
Object.assign(viewport, { offsetTop: 0, height: 865 })
vi.stubGlobal('visualViewport', viewport)
window.innerWidth = 601
window.innerHeight = 865
watchKeyboard()

let field
const at = (top, bottom) => {
  field.getBoundingClientRect = () => ({ top, bottom })
}
const keyboard = (height) => {
  viewport.height = height
  viewport.dispatchEvent(new Event('resize'))
  vi.advanceTimersByTime(400)
}
beforeEach(() => {
  vi.useFakeTimers()
  field = document.createElement('textarea')
  field.scrollIntoView = vi.fn()
  document.body.append(field)
  field.focus()
})
afterEach(() => {
  field.remove()
  keyboard(865)
  vi.useRealTimers()
})

it('brings back the field the keyboard came up over', () => {
  at(696, 740)
  keyboard(548)
  expect(field.scrollIntoView).toHaveBeenCalledWith({ block: 'center' })
})

it('leaves alone a field in sight, and one taller than what is left', () => {
  at(361, 409)
  keyboard(548)
  at(60, 900)
  keyboard(500)
  expect(field.scrollIntoView).not.toHaveBeenCalled()
})

it('leaves the page alone when nothing is being written', () => {
  at(696, 740)
  field.blur()
  keyboard(548)
  expect(field.scrollIntoView).not.toHaveBeenCalled()
})

it('lets the browser scroll first', () => {
  at(696, 740)
  viewport.height = 548
  viewport.dispatchEvent(new Event('resize'))
  vi.advanceTimersByTime(200)
  at(286, 330)
  vi.advanceTimersByTime(400)
  expect(field.scrollIntoView).not.toHaveBeenCalled()
})
