<!-- Vendored from muelle/workspace/packages/ui@0.7.1 (87ab7837c0c0). DO NOT EDIT: change the package, then run its scripts/vendor.mjs against this directory. -->
<!-- Content that opens in place (search panels, filter rows, a row's detail):
     it uncovers from its edge and what is under it slides instead of jumping,
     with no layout on the way (glide.js). Shut again before it is open, it goes
     back from where it is. `rise`: it hangs over what is above and comes up from
     behind the bar under it. Respects reduced motion. -->
<template>
  <Transition :css="false" @enter="enter" @leave="leave">
    <slot />
  </Transition>
</template>

<script setup>
import { inject, onBeforeUnmount } from 'vue'
import { createGlide, measureOpening, REST, still } from './glide'
import { SHEET_ROOM } from './swipe'

const props = defineProps({ rise: { type: Boolean, default: false } })
const sheet = inject(SHEET_ROOM, null)
// How much of the panel is still covered: 0 is open.
const covered = createGlide()
let given = 0 // px the sheet around it was told it will lose

function start(el, done, opening) {
  // Turned back half way: from where it is, at the speed it has.
  const from = covered.moving
    ? { value: covered.value, velocity: covered.velocity }
    : null
  stop()
  const opens =
    still() || el.nodeType !== 1 ? { size: 0 } : measureOpening(el, props)
  if (!opens.size) return done()
  opens.bind(covered)
  if (!opening && opens.sheet > 0.5) sheet?.give((given = opens.sheet))
  covered.go({
    from: from ? Math.min(from.value, opens.size) : opening ? opens.size : 0,
    to: opening ? 0 : opens.size,
    velocity: from?.velocity || 0,
    rest: REST,
    done() {
      // The panel leaves the page and the rest goes back to its own place, at once.
      done()
      given = 0
      covered.end()
    },
  })
}
function stop() {
  covered.end()
  if (given) sheet?.give(-given)
  given = 0
}
const enter = (el, done) => start(el, done, true)
const leave = (el, done) => start(el, done, false)
onBeforeUnmount(stop)
</script>
