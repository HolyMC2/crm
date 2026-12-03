import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ call: vi.fn(), prepare: vi.fn() }))
vi.mock('frappe-ui', () => ({ call: mocks.call }))
vi.mock('@/components/assistant/assistantVideo', async (importOriginal) => ({
  ...(await importOriginal()),
  prepareVideo: mocks.prepare,
}))
globalThis.__ = (text, args = []) =>
  String(text).replace(/\{(\d+)\}/g, (_, i) => args[i])

import {
  ASSISTANT_FILE_ACCEPT,
  DEFAULT_MAX_UPLOAD,
  fileKind,
  maxUpload,
} from '@/components/assistant/assistantFiles'
import {
  VideoNotPrepared,
  recordedName,
  recordedSize,
  recordingType,
  videoBits,
} from '@/components/assistant/assistantVideo'
import {
  _resetAssistant,
  assistant,
  attachFiles,
  attachmentsPreparing,
  removeAttachment,
} from '@/components/assistant/useAssistant'

const MB = 1024 * 1024

function sized(name, type, bytes) {
  const file = new File(['x'], name, { type })
  Object.defineProperty(file, 'size', { value: bytes })
  return file
}

function settle() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

describe('audio and video files', () => {
  it('the picker offers audios and videos beside photos and documents', () => {
    const types = ASSISTANT_FILE_ACCEPT.split(',')
    for (const type of [
      'audio/*',
      '.ogg',
      '.opus',
      '.m4a',
      '.mp3',
      'video/*',
      '.mp4',
      '.mov',
      '.webm',
      '.avif',
      '.tiff',
    ])
      expect(types).toContain(type)
  })

  it('knows a voice note and a video by type, else by name', () => {
    expect(fileKind({ name: 'nota.ogg', type: 'audio/ogg' })).toBe('audio')
    // a phone may hand over a WhatsApp voice note with no type
    expect(fileKind({ name: 'PTT-20261202-WA0003.opus', type: '' })).toBe(
      'audio',
    )
    expect(fileKind({ name: 'falla.mov', type: 'video/quicktime' })).toBe(
      'video',
    )
    expect(fileKind({ name: 'memo.m4a', type: 'video/mp4' })).toBe('audio')
    expect(fileKind({ name: 'grabacion.webm', type: '' })).toBe('video')
    expect(fileKind({ name: 'placa.jpg', type: 'image/jpeg' })).toBe('image')
    expect(fileKind({ name: 'pedido.xlsx', type: '' })).toBe('file')
  })

  it('reads the site upload size from the status, Frappe’s 10 MB when it is not there', () => {
    expect(maxUpload({ max_upload: 25 * MB })).toBe(25 * MB)
    expect(maxUpload({})).toBe(DEFAULT_MAX_UPLOAD)
    expect(maxUpload(null)).toBe(10 * MB)
  })
})

describe('making a video small enough', () => {
  it('spends the room on the picture after the sound, within sane bounds', () => {
    // 10 MB over 60 s: about 1.1 Mbit/s for the picture
    expect(videoBits(10 * MB, 60)).toBeGreaterThan(1_000_000)
    expect(videoBits(10 * MB, 60)).toBeLessThan(1_200_000)
    expect(videoBits(10 * MB, 4)).toBe(2_500_000)
    expect(videoBits(1 * MB, 60)).toBe(250_000)
  })

  it('records at 1280 px with room for detail, 960 px when tight, never larger', () => {
    expect(recordedSize(1920, 1080, 2_000_000)).toEqual({
      width: 1280,
      height: 720,
    })
    expect(recordedSize(1080, 1920, 900_000)).toEqual({
      width: 540,
      height: 960,
    })
    expect(recordedSize(640, 360, 2_000_000)).toEqual({
      width: 640,
      height: 360,
    })
  })

  it('names the recording after the clip, in the type it became', () => {
    expect(recordedName('IMG_0042.MOV', 'video/webm;codecs=vp8,opus')).toBe(
      'IMG_0042.webm',
    )
    expect(recordedName('falla.mp4', 'video/mp4')).toBe('falla.mp4')
  })

  it('records WebM where the browser can, MP4 where it only has that, none without MediaRecorder', () => {
    const chrome = { isTypeSupported: (t) => t.startsWith('video/webm') }
    const safari = { isTypeSupported: (t) => t.startsWith('video/mp4') }
    expect(recordingType(chrome)).toBe('video/webm;codecs=vp8,opus')
    expect(recordingType(safari)).toBe('video/mp4;codecs=avc1,mp4a')
    expect(recordingType(undefined)).toBe('')
  })
})

describe('the composer with audios and videos', () => {
  beforeEach(() => {
    _resetAssistant()
    mocks.prepare.mockReset()
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    assistant.status = { enabled: true, can_attach: true, max_upload: 10 * MB }
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('a voice note and a short clip wait like any file, with no work to do', () => {
    attachFiles([
      sized('nota.ogg', 'audio/ogg', 80_000),
      sized('toque.mp4', 'video/mp4', 4 * MB),
    ])
    expect(
      assistant.attachments.map((f) => [f.name, f.kind, f.preparing]),
    ).toEqual([
      ['nota.ogg', 'audio', false],
      ['toque.mp4', 'video', false],
    ])
    expect(mocks.prepare).not.toHaveBeenCalled()
    expect(attachmentsPreparing()).toBe(false)
  })

  it('a file over the site size is refused before it uploads, and says the limit', () => {
    attachFiles([
      sized('catalogo.pdf', 'application/pdf', 14 * MB),
      sized('foto.jpg', 'image/jpeg', 200_000),
    ])
    expect(assistant.attachments.map((f) => f.name)).toEqual(['foto.jpg'])
    expect(assistant.error).toBe(
      '«catalogo.pdf» weighs 14.0 MB. Muelle takes files up to 10.0 MB.',
    )
  })

  it('a long clip is made smaller while it waits, and the message waits for it', async () => {
    let finish
    mocks.prepare.mockImplementation((file, { maxBytes, onProgress }) => {
      expect(maxBytes).toBe(10 * MB)
      onProgress(0.4)
      return new Promise((resolve) => (finish = resolve))
    })
    attachFiles([sized('IMG_0042.MOV', 'video/quicktime', 48 * MB)])
    await settle()
    const [file] = assistant.attachments
    expect(file.preparing).toBe(true)
    expect(file.progress).toBe(0.4)
    expect(attachmentsPreparing()).toBe(true)
    finish({
      file: sized('IMG_0042.webm', 'video/webm', 7 * MB),
      seconds: 60,
      trimmed: true,
    })
    await settle()
    expect(assistant.attachments[0]).toMatchObject({
      name: 'IMG_0042.webm',
      size: 7 * MB,
      type: 'video/webm',
      preparing: false,
      trimmed: true,
    })
    expect(attachmentsPreparing()).toBe(false)
  })

  it('a clip this phone cannot make smaller leaves and says what to send', async () => {
    mocks.prepare.mockRejectedValue(new VideoNotPrepared('unsupported'))
    attachFiles([sized('falla.mp4', 'video/mp4', 30 * MB)])
    await settle()
    await settle()
    expect(assistant.attachments).toEqual([])
    expect(assistant.error).toBe(
      'This browser cannot make the video smaller. Send a clip under 10.0 MB or a photo of the moment that matters.',
    )
  })

  it('taking the clip off stops the work on it', async () => {
    let signal
    mocks.prepare.mockImplementation((file, options) => {
      signal = options.signal
      return new Promise((_, reject) =>
        options.signal.addEventListener('abort', () =>
          reject(new VideoNotPrepared('aborted')),
        ),
      )
    })
    attachFiles([sized('falla.mp4', 'video/mp4', 30 * MB)])
    await settle()
    removeAttachment(assistant.attachments[0])
    await settle()
    expect(signal.aborted).toBe(true)
    expect(assistant.attachments).toEqual([])
    expect(assistant.error).toBe('')
  })
})
