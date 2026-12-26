// @vitest-environment node
import { expect, it } from 'vitest'
import { channelName } from '@/utils/channelName'

it.each([
  ['Doco Ventas', 'Doco Ventas'],
  ['  Casa Matriz · Instagram ', 'Casa Matriz · Instagram'],
  ['0123456789abcdef'.repeat(4), ''],
  // A short code or a phone number is a name the shop chose.
  ['5512345678', '5512345678'],
  [undefined, ''],
])('%s reads as «%s»', (label, name) => {
  expect(channelName({ label })).toBe(name)
})
