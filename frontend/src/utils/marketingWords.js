// What Ventas' older screens store in English, in the reader's words. A value
// that is not here is shown as it is stored.

const CAMPAIGN = {
  Draft: () => __('Draft', null, 'Campaign'),
  Active: () => __('Active', null, 'Campaign'),
  Paused: () => __('Paused', null, 'Campaign'),
  Completed: () => __('Completed', null, 'Campaign'),
}
const ENROLLMENT = {
  Active: () => __('Active', null, 'Enrollment'),
  Completed: () => __('Completed', null, 'Enrollment'),
  Exited: () => __('Exited', null, 'Enrollment'),
  Suppressed: () => __('Suppressed', null, 'Enrollment'),
}
const OPERATOR = {
  equals: () => __('is', null, 'Score rule'),
  'not equals': () => __('is not', null, 'Score rule'),
  'is set': () => __('has a value', null, 'Score rule'),
  'is not set': () => __('is empty', null, 'Score rule'),
  contains: () => __('contains', null, 'Score rule'),
  'greater than': () => __('is more than', null, 'Score rule'),
  'less than': () => __('is less than', null, 'Score rule'),
  in: () => __('is one of', null, 'Score rule'),
}

const say = (words) => (value) => words[value]?.() || value || ''

export const campaignState = say(CAMPAIGN)
export const enrollmentState = say(ENROLLMENT)
export const operatorWord = say(OPERATOR)

/** A score rule as a sentence: «Estado es Contactado», «Correo tiene valor». */
export function ruleText(rule, fields = []) {
  const field = fields.find((f) => f.fieldname === rule.field)
  return [
    field?.label ? __(field.label, null, 'CRM Lead') : rule.field,
    operatorWord(rule.operator),
    rule.value && __(rule.value, null, 'CRM Lead'),
  ]
    .filter(Boolean)
    .join(' ')
}
