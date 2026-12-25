import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import AgendaSearch from '@/components/agenda/AgendaSearch.vue'
import { configureUi } from '@/components/ui/host'
import {
  pageToolsDocked,
  searchDock,
  searchDockActive,
} from '@/components/ui/toolDock'
import { formatSearchDate, searchWindow } from '@/composables/useAgenda'

const callMock = vi.fn()

vi.mock('frappe-ui', () => ({
  call: (...args) => callMock(...args),
  debounce:
    (fn) =>
    (...args) =>
      fn(...args),
}))

const TZ = 'America/Mexico_City'

describe('AgendaSearch', () => {
  let app
  let root
  let toolsHost
  let panelHost
  let searchAllSpy

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await nextTick()
      await Promise.resolve()
    }
  }

  function addShellDockHosts() {
    const bar = document.createElement('div')
    toolsHost = document.createElement('div')
    toolsHost.id = 'shell-page-tools'
    bar.appendChild(toolsHost)
    panelHost = document.createElement('div')
    panelHost.id = 'shell-page-panel'
    document.body.appendChild(panelHost)
    document.body.appendChild(bar)
  }

  async function mount(props = {}) {
    root = document.createElement('div')
    document.body.appendChild(root)
    const picked = []
    const bound = reactive({
      locale: 'en-US',
      timeZone: TZ,
      window: searchWindow('2026-12-18', TZ),
      ...props,
    })
    app = createApp({
      render: () =>
        h(AgendaSearch, {
          ...bound,
          onPick: (row) => picked.push(row),
        }),
    })
    app.config.globalProperties.__ = (...args) => window.__(...args)
    app.mount(root)
    await flush()
    return { bound, picked }
  }

  beforeEach(() => {
    callMock.mockReset()
    searchAllSpy = vi.fn()
    configureUi({ searchAll: searchAllSpy })
    window.__ = (text, values) =>
      String(text).replace(/{(\d+)}/g, (m, i) => values?.[i] ?? m)
    searchDock.value = false
    pageToolsDocked.value = 0
    searchDockActive.value = 0
  })

  afterEach(() => {
    app?.unmount()
    root?.remove()
    document.body.innerHTML = ''
    searchDock.value = false
    pageToolsDocked.value = 0
    searchDockActive.value = 0
  })

  it('formats search dates in the site time zone rather than UTC or browser zone', () => {
    // 03:00Z is 21:00 on the previous civil day in America/Mexico_City (UTC-6).
    const formatted = formatSearchDate(
      { start: '2026-12-19T03:00:00Z', timeZone: TZ },
      TZ,
      'en-US',
    )
    expect(formatted).toContain('18')
    expect(formatted).not.toContain('19')
  })

  it('desktop header search queries crm.api.agenda.search across all sources and shows site-TZ dates', async () => {
    callMock.mockResolvedValue({
      timeZone: TZ,
      results: [
        {
          id: 'EV-20',
          source: 'Event',
          kind: 'cita',
          title: 'Corte · María López',
          start: '2026-12-19T03:00:00Z',
          end: '2026-12-19T03:30:00Z',
          timeZone: TZ,
          resourceIds: [],
        },
        {
          id: 'RO-0042',
          source: 'Taller',
          kind: 'taller',
          title: 'RO-0042 · iPhone 13 · María López',
          start: '2026-12-20T16:00:00Z',
          end: '2026-12-20T16:30:00Z',
          timeZone: TZ,
          resourceIds: ['tec@example.com'],
        },
        {
          id: 'ToDo:TD-77',
          source: 'tasks',
          kind: 'task',
          title: 'Confirmar entrega a María López',
          start: '2026-12-21T16:30:00Z',
          end: '2026-12-21T17:00:00Z',
          timeZone: TZ,
          resourceIds: [],
        },
      ],
    })

    const { picked } = await mount()
    root.querySelector('button[aria-label="Search in the agenda"]').click()
    await flush()
    const input = root.querySelector('input[data-agenda-search-input]')
    input.value = 'lopez maria'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()

    expect(callMock).toHaveBeenCalledWith(
      'crm.api.agenda.search',
      expect.objectContaining({
        q: 'lopez maria',
        start: expect.any(String),
        end: expect.any(String),
      }),
    )
    const rows = [...root.querySelectorAll('.ag-search__row')]
    expect(rows).toHaveLength(3)
    expect(rows[0].textContent).toContain('Corte · María López')
    expect(rows[0].textContent).toContain('Appointments')
    expect(rows[0].textContent).toContain('18')
    expect(rows[1].textContent).toContain('RO-0042')
    expect(rows[1].textContent).toContain('Workshop')
    expect(rows[2].textContent).toContain('Confirmar entrega')
    expect(rows[2].textContent).toContain('Tasks')

    rows[1].click()
    await flush()
    expect(picked).toHaveLength(1)
    expect(picked[0]).toMatchObject({ source: 'Taller', id: 'RO-0042' })
  })

  it('shows errorText on failure with a working retry instead of "No results"', async () => {
    callMock.mockRejectedValueOnce(new Error('Network down'))
    await mount()
    root.querySelector('button[aria-label="Search in the agenda"]').click()
    await flush()
    const input = root.querySelector('input[data-agenda-search-input]')
    input.value = 'maria'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()

    const alert = root.querySelector('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(alert.textContent).toContain('Network down')
    expect(root.textContent).not.toContain('No results in the agenda')

    callMock.mockResolvedValueOnce({
      timeZone: TZ,
      results: [
        {
          id: 'EV-1',
          source: 'Event',
          kind: 'event',
          title: 'María junta',
          start: '2026-12-20T16:00:00Z',
          end: '2026-12-20T17:00:00Z',
          timeZone: TZ,
          resourceIds: [],
        },
      ],
    })
    root.querySelector('[data-agenda-search-retry]').click()
    await flush()
    expect(root.querySelector('[role="alert"]')).toBeNull()
    expect(root.querySelectorAll('.ag-search__row')).toHaveLength(1)
  })

  it('docks into the phone command bar through searchDock, rises results, and sends words to the palette', async () => {
    addShellDockHosts()
    searchDock.value = true
    callMock.mockResolvedValue({
      timeZone: TZ,
      results: [
        {
          id: 'ToDo:TD-1',
          source: 'tasks',
          kind: 'task',
          title: 'Llamar a Ana',
          start: '2026-12-19T16:00:00Z',
          end: '2026-12-19T16:30:00Z',
          timeZone: TZ,
          resourceIds: [],
        },
      ],
    })

    const { picked } = await mount({ dock: true })
    expect(pageToolsDocked.value).toBe(1)
    expect(searchDockActive.value).toBe(0)
    // Nothing rendered inline in the page top bar: the pill is in #shell-page-tools.
    expect(root.querySelector('button')).toBeNull()
    const input = toolsHost.querySelector('input[data-agenda-search-input]')
    expect(input).not.toBeNull()
    expect(input.getAttribute('placeholder')).toBe('Search in the agenda')

    input.dispatchEvent(new Event('focus'))
    await flush()
    expect(searchDockActive.value).toBe(1)
    const wide = panelHost.querySelector('[data-agenda-search-all]')
    expect(wide).not.toBeNull()
    expect(wide.textContent).toContain('Search everywhere')

    input.value = 'ana'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()
    expect(wide.textContent).toContain('Search «ana» everywhere')
    const resultsPanel = panelHost.querySelector('[data-agenda-search-results]')
    expect(resultsPanel).not.toBeNull()
    expect(resultsPanel.textContent).toContain('Llamar a Ana')

    // Sending words to the shell palette closes the docked search and forwards the query.
    wide.click()
    await flush()
    expect(searchAllSpy).toHaveBeenCalledWith('ana')
    expect(searchDockActive.value).toBe(0)

    // Reopen, search again, and pick the pendiente.
    input.dispatchEvent(new Event('focus'))
    input.value = 'ana'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await flush()
    panelHost.querySelector('.ag-search__row').click()
    await flush()
    expect(picked).toEqual([
      expect.objectContaining({ source: 'tasks', id: 'ToDo:TD-1' }),
    ])
    expect(searchDockActive.value).toBe(0)

    app.unmount()
    expect(pageToolsDocked.value).toBe(0)
    expect(searchDockActive.value).toBe(0)
  })
})
