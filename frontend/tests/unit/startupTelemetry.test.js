// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from 'vue'
import { telemetryPlugin, useTelemetry } from '@framework/ui'
import { installTelemetry } from '@/utils/startupTelemetry'
import { warmChunks } from '@/utils/idleWarm'

const transport = vi.hoisted(() => ({
  call: vi.fn(),
  fetchBootConfig: vi.fn(),
  loadPulseClient: vi.fn(),
  client: { init: vi.fn(), capture: vi.fn(), stop: vi.fn() },
}))

vi.mock('frappe-ui', () => ({ call: transport.call }))

// Exercise the unchanged plugin, replacing only its native/CDN transport seam.
vi.mock('@framework/ui/telemetry/pulse', () => ({
  fetchBootConfig: transport.fetchBootConfig,
  loadPulseClient: transport.loadPulseClient,
}))

vi.mock('@framework/ui', async () => {
  const actual = await import('@framework/ui/telemetry')
  return {
    telemetryPlugin: actual.telemetryPlugin,
    useTelemetry: actual.useTelemetry,
  }
})

const line = vi.hoisted(() => ({ constrained: false }))

vi.mock('@/utils/prefetch', () => ({
  constrainedLine: () => line.constrained,
}))

describe('startupTelemetry', () => {
  const enabled = {
    enabled: true,
    host: 'https://pulse.example.invalid',
    key: 'synthetic-public-ingest-key',
    site: 'crm.example.invalid',
    client_url: 'https://pulse.example.invalid/assets/pulse/js/pulse_client.js',
    user: 'native-anonymized-user',
    team: 'native-team',
  }

  let app, install

  beforeEach(() => {
    useTelemetry().disable()
    vi.resetAllMocks()
    transport.loadPulseClient.mockResolvedValue(transport.client)
    transport.client.init.mockResolvedValue(true)
    app = createApp({ render: () => null })
    install = vi.spyOn(telemetryPlugin, 'install')
  })

  afterEach(() => {
    useTelemetry().disable()
    vi.restoreAllMocks()
  })

  describe('native telemetry startup consent', () => {
    it.each([false, undefined, null, 0, 1, 'false', 'true'])(
      'does not install or load a client without explicit boolean consent (%s)',
      async (consent) => {
        transport.call.mockResolvedValue({ ...enabled, enabled: consent })
        expect(await installTelemetry(app)).toBe(false)
        expect(install).not.toHaveBeenCalled()
        expect(transport.loadPulseClient).not.toHaveBeenCalled()
        expect(useTelemetry().isEnabled).toBe(false)
        useTelemetry().capture('must-not-send')
        expect(transport.client.capture).not.toHaveBeenCalled()
      },
    )

    it.each([
      null,
      {},
      { ...enabled, host: '' },
      { ...enabled, key: '  ' },
      { ...enabled, site: null },
      { ...enabled, client_url: undefined },
      { ...enabled, host: 'invalid-url' },
      { ...enabled, client_url: 'https://other.example.invalid/client.js' },
      { ...enabled, client_url: 'http://pulse.example.invalid/client.js' },
    ])(
      'rejects incomplete or invalid native config without a fallback client',
      async (config) => {
        transport.call.mockResolvedValue(config)
        expect(await installTelemetry(app)).toBe(false)
        expect(install).not.toHaveBeenCalled()
        expect(transport.loadPulseClient).not.toHaveBeenCalled()
      },
    )

    it('contains native request errors without affecting startup', async () => {
      transport.call.mockRejectedValue(new Error('Synthetic native outage'))
      await expect(installTelemetry(app)).resolves.toBe(false)
      expect(install).not.toHaveBeenCalled()
      expect(transport.loadPulseClient).not.toHaveBeenCalled()
      expect(useTelemetry().isEnabled).toBe(false)
    })

    it('keeps the client unloaded while native config is pending', async () => {
      let resolveConfig
      transport.call.mockReturnValue(
        new Promise((resolve) => {
          resolveConfig = resolve
        }),
      )
      const pending = installTelemetry(app)
      expect(install).not.toHaveBeenCalled()
      expect(transport.loadPulseClient).not.toHaveBeenCalled()
      resolveConfig({ enabled: false })
      expect(await pending).toBe(false)
    })

    it('preserves configured native context and uses the real plugin without refetching config', async () => {
      transport.call.mockResolvedValue(enabled)
      expect(await installTelemetry(app)).toBe(true)
      expect(transport.call).toHaveBeenCalledExactlyOnceWith(
        'frappe.utils.telemetry.pulse.client.boot_config',
      )
      expect(transport.fetchBootConfig).not.toHaveBeenCalled()
      expect(install).toHaveBeenCalledOnce()
      expect(transport.loadPulseClient).toHaveBeenCalledOnce()
      const options = transport.loadPulseClient.mock.calls[0][0]
      expect(options).toMatchObject({
        host: enabled.host,
        apiKey: enabled.key,
        site: enabled.site,
        enabled: true,
        clientUrl: enabled.client_url,
      })
      expect(options.getContext()).toEqual({
        user: enabled.user,
        team: enabled.team,
      })
      expect(transport.client.init).toHaveBeenCalledOnce()
      expect(useTelemetry().isEnabled).toBe(true)
      useTelemetry().capture('synthetic-event', { action: 'test' })
      expect(transport.client.capture).toHaveBeenCalledWith(
        'synthetic-event',
        'crm',
        { action: 'test' },
      )
    })

    it('retains native anonymous context without inventing an identity', async () => {
      transport.call.mockResolvedValue({ ...enabled, user: null, team: null })
      expect(await installTelemetry(app)).toBe(true)
      expect(transport.loadPulseClient.mock.calls[0][0].getContext()).toEqual({
        user: null,
        team: null,
      })
      expect(useTelemetry().isEnabled).toBe(true)
    })

    it('contains a rejected native client init without an unhandled startup error', async () => {
      transport.call.mockResolvedValue(enabled)
      transport.client.init.mockRejectedValue(
        new Error('Synthetic client init failure'),
      )
      await expect(installTelemetry(app)).resolves.toBe(false)
      expect(install).toHaveBeenCalledOnce()
      expect(transport.client.init).toHaveBeenCalledOnce()
      expect(useTelemetry().isEnabled).toBe(false)
      useTelemetry().capture('must-not-send')
      expect(transport.client.capture).not.toHaveBeenCalled()
    })
  })
})

// The Bandeja warms the deal pane's code one chunk per idle slot, after a
// delay, and never on a phone or a slow line.
describe('idleWarm', () => {
  afterEach(() => {
    vi.useRealTimers()
    line.constrained = false
  })

  describe('warmChunks', () => {
    it('loads each chunk in turn after the delay', async () => {
      vi.useFakeTimers()
      const order = []
      const a = vi.fn(async () => order.push('a'))
      const b = vi.fn(async () => order.push('b'))
      warmChunks([a, b], { delay: 1000 })
      await vi.advanceTimersByTimeAsync(900)
      expect(a).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(2000)
      expect(order).toEqual(['a', 'b'])
    })

    it('stops when cancelled and keeps going past a failed chunk', async () => {
      vi.useFakeTimers()
      const failing = vi.fn(async () => {
        throw new Error('offline')
      })
      const next = vi.fn(async () => {})
      const cancel = warmChunks([failing, next], { delay: 10 })
      await vi.advanceTimersByTimeAsync(1000)
      expect(next).toHaveBeenCalledOnce()

      const never = vi.fn(async () => {})
      warmChunks([never], { delay: 10 })()
      await vi.advanceTimersByTimeAsync(1000)
      expect(never).not.toHaveBeenCalled()
      cancel()
    })

    it('leaves the chunks for first use on a phone or a slow line', async () => {
      vi.useFakeTimers()
      line.constrained = true
      const load = vi.fn(async () => {})
      warmChunks([load], { delay: 10 })
      await vi.advanceTimersByTimeAsync(1000)
      expect(load).not.toHaveBeenCalled()
    })
  })
})
