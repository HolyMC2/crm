// The rules that prepare a post by themselves («Publicaciones que se repiten»), in the
// shop's words. Server: doco_marketing api/social_recurring.py.
import { ymd } from '@/composables/socialCalendar'
import { tenantLocale } from '@/utils/tenantFormat'

export const RULE_KINDS = [
  { value: 'New Arrivals', label: () => __('Lo más nuevo') },
  { value: 'Top Sellers', label: () => __('Lo más vendido') },
  { value: 'Aged Stock', label: () => __('Lo que no se ha vendido') },
  { value: 'Evergreen Recycle', label: () => __('De la biblioteca') },
]
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** [{ value, label }] of the week, Monday first, in the shop's language. */
export function weekdays() {
  // January 1 of 2024 is a Monday
  return DAYS.map((value, i) => ({
    value,
    label: new Date(2024, 0, 1 + i).toLocaleDateString(tenantLocale(), {
      weekday: 'long',
    }),
  }))
}

/** «Lo más nuevo, cada viernes a las 10:00» */
export function ruleWords(rule) {
  const kind = RULE_KINDS.find((k) => k.value === rule.rule_type)?.label() || ''
  const day = weekdays().find((d) => d.value === rule.weekday)?.label || ''
  return rule.cadence === 'Daily'
    ? __('{0}, cada día a las {1}', [kind, rule.at_time])
    : __('{0}, cada {1} a las {2}', [kind, day, rule.at_time])
}

export function blankRule(shop = '') {
  return {
    name: '',
    enabled: 1,
    shop,
    rule_type: 'New Arrivals',
    cadence: 'Weekly',
    weekday: DAYS[(new Date(`${ymd(new Date())}T12:00`).getDay() + 6) % 7],
    at_time: '10:00',
    item_group: '',
    max_items: 4,
    post_kind_filter: '',
    min_gap_days: 30,
    channels: ['FB Feed'],
  }
}
