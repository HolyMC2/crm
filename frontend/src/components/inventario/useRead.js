import { reactive } from 'vue'
import { errorText, httpStatus } from '@/utils/errorText'

/** One read of a page: its answer stays on screen while a newer one loads, and only the last one asked counts. */
export function useRead(ask, fallback) {
  let ticket = 0
  const read = reactive({
    data: null,
    loading: false,
    error: '',
    refused: false,
    /** What a tap changes on screen before the server answers. */
    patch(change) {
      if (read.data) Object.assign(read.data, change(read.data))
    },
    async load(params) {
      const mine = ++ticket
      read.loading = true
      try {
        const answer = await ask(params)
        if (mine !== ticket) return
        read.data = answer
        read.error = ''
        read.refused = false
      } catch (failure) {
        if (mine !== ticket) return
        read.refused = httpStatus(failure) === 403
        read.error = errorText(failure, fallback())
      } finally {
        if (mine === ticket) read.loading = false
      }
    },
  })
  return read
}
