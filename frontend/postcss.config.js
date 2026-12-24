import tailwindcss from 'tailwindcss'
import autoprefixer from 'autoprefixer'
import { leanTokens } from './tailwind/leanTokens.js'

export default {
  plugins: [tailwindcss(), autoprefixer(), leanTokens()],
}
