import tailwindcss from 'tailwindcss'
import autoprefixer from 'autoprefixer'
import { leanTokens } from './tailwind/leanTokens.js'
import { textInRem } from './src/components/ui/textScale.js'

export default {
  plugins: [
    tailwindcss(),
    // A map's controls are drawn in fixed boxes.
    textInRem({ except: /leaflet/ }),
    autoprefixer(),
    leanTokens(),
  ],
}
