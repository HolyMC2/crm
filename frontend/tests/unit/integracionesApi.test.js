import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { click, mountPage, refusal, serve, text } from './helpers/planeacion.js'
import IntegracionesApi from '@/pages/IntegracionesApi.vue'

const { call, toast } = vi.hoisted(() => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('frappe-ui', () => ({ call: (...args) => call(...args), toast }))

const READ = 'listar_integraciones'
const URL = 'https://tienda.ejemplo.mx/api/method/conexion'
const answer = (webhooks = []) => ({
  mcp: {
    endpoint_url: URL,
    included_in_all_plans: true,
    tools: [
      { name: 'a', label: 'Buscar', mode: 'read', summary: 'Busca clientes.' },
      { name: 'b', label: 'Ventas', mode: 'read', summary: 'Resume ventas.' },
      { name: 'c', label: 'Proponer', mode: 'draft', summary: 'Un borrador.' },
    ],
  },
  webhooks,
})

describe('Integraciones', () => {
  let page
  const open = async (answers) => {
    serve(call, answers)
    page = await mountPage(IntegracionesApi, {
      name: 'NegocioIntegraciones',
      path: '/negocio/integraciones',
    })
  }
  const q = (selector) => document.querySelector(selector)
  beforeEach(() => {
    call.mockReset()
    toast.error.mockReset()
  })
  afterEach(() => page?.unmount())

  it('copies the address in one tap and says so on the button', async () => {
    const writeText = vi.fn().mockResolvedValue()
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    await open({ [READ]: answer() })
    expect(text(q('[data-mcp-url]'))).toBe(URL)
    await click(q('[data-copiar-mcp]'))
    expect(writeText).toHaveBeenCalledWith(URL)
    expect(text(q('[data-copiar-mcp]'))).toBe('Copied')
    vi.unstubAllGlobals()
  })

  it('says how to copy by hand when the browser refuses', async () => {
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { writeText: vi.fn().mockRejectedValue(new Error('no')) },
    })
    await open({ [READ]: answer() })
    await click(q('[data-copiar-mcp]'))
    expect(toast.error.mock.calls[0][0]).toContain('select the address')
    vi.unstubAllGlobals()
  })

  it('tells what it may see from what it may only propose', async () => {
    await open({ [READ]: answer() })
    expect(text(q('[data-alcance="read"]'))).toContain('Buscar, Ventas')
    expect(text(q('[data-alcance="draft"]'))).toContain('without you')
    expect(q('[data-capacidad]')).toBeNull()
    await click(q('[data-alcance="read"]'))
    expect(document.querySelectorAll('[data-capacidad]')).toHaveLength(2)
    expect(text(q('[data-capacidad="a"]'))).toContain('Busca clientes.')
  })

  it('counts the systems told without showing any of their keys', async () => {
    await open({
      [READ]: answer([
        { id: '1', enabled: true, secret_masked: 'whsec_made_up' },
        { id: '2', enabled: false, secret_masked: 'whsec_made_up' },
      ]),
    })
    expect(text(q('[data-integraciones-webhooks]'))).toContain(
      '1 system is told',
    )
    expect(document.body.innerHTML).not.toContain('whsec')
  })

  it('tells a role that may not enter whom to ask, and shows nothing else', async () => {
    await open({ [READ]: refusal('Solo el dueño o administrador.') })
    expect(text(q('[data-pane-state="denied"]'))).toContain(
      'Solo el dueño o administrador.',
    )
    expect(q('[data-integraciones-webhooks]')).toBeNull()
    expect(q('[data-copiar-mcp]')).toBeNull()
  })

  it('keeps the door to the notices when the connection cannot load', async () => {
    await open({ [READ]: new TypeError('Failed to fetch') })
    expect(q('[data-pane-state="error"]')).not.toBeNull()
    expect(q('[data-integraciones-webhooks]').getAttribute('href')).toBe(
      '/automatizaciones/webhooks',
    )
  })
})
