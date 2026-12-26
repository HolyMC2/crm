// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  campaignState,
  enrollmentState,
  operatorWord,
  ruleText,
} from '@/utils/marketingWords'

const ES = {
  'Completed:Campaign': 'Terminada',
  'Completed:Enrollment': 'Terminó',
  'is:Score rule': 'es',
  'has a value:Score rule': 'tiene valor',
  'Status:CRM Lead': 'Estado',
  'Contacted:CRM Lead': 'Contactado',
}
beforeEach(() =>
  vi.stubGlobal(
    '__',
    (text, _args, context) => ES[`${text}:${context}`] || text,
  ),
)
afterEach(() => vi.unstubAllGlobals())

it('a campaign and a person in it finish with their own word', () => {
  expect(campaignState('Completed')).toBe('Terminada')
  expect(enrollmentState('Completed')).toBe('Terminó')
})

it('a score rule reads as a sentence, with the field by its label', () => {
  const fields = [{ fieldname: 'status', label: 'Status' }]
  const rule = { field: 'status', operator: 'equals', value: 'Contacted' }
  expect(ruleText(rule, fields)).toBe('Estado es Contactado')
  expect(ruleText({ field: 'status', operator: 'is set' }, fields)).toBe(
    'Estado tiene valor',
  )
})

it('says what it does not know as it is stored', () => {
  expect(campaignState('Archived')).toBe('Archived')
  expect(operatorWord('between')).toBe('between')
  expect(ruleText({ field: 'source', operator: 'equals', value: 'Web' })).toBe(
    'source es Web',
  )
})
