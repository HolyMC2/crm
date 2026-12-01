// A file dropped or pasted into a reply: the WhatsApp kind it goes as, and why it
// can't go when it is past WhatsApp's own limit.
import { describe, expect, it } from 'vitest'
import {
  attachKind,
  attachKindLabel,
  attachProblem,
  firstFile,
} from '@/utils/composerAttach'

const MB = 1024 * 1024
const file = (type, size) => ({ type, size, name: 'x' })

describe('composerAttach', () => {
  it('sends JPEG and PNG as a photo, MP4 as a video, any audio as audio', () => {
    expect(attachKind(file('image/jpeg', 1))).toBe('image')
    expect(attachKind(file('image/png', 1))).toBe('image')
    expect(attachKind(file('video/mp4', 1))).toBe('video')
    expect(attachKind(file('audio/ogg', 1))).toBe('audio')
  })

  it('sends what WhatsApp takes only as a file as a document', () => {
    for (const type of [
      'image/webp',
      'image/heic',
      'video/quicktime',
      'application/pdf',
      '',
    ])
      expect(attachKind(file(type, 1))).toBe('document')
  })

  it('says why a file past the limit cannot go, with its size', () => {
    expect(attachProblem(file('image/png', 6 * MB))).toBe(
      'WhatsApp acepta fotos de hasta 5 MB; este pesa 6.0 MB.',
    )
    expect(attachProblem(file('video/mp4', 20 * MB))).toContain('16 MB')
    expect(attachProblem(file('application/pdf', 60 * MB))).toBe('')
    expect(attachProblem(file('image/png', 0))).toBe('El archivo está vacío.')
    expect(attachProblem(null)).toBe('El archivo está vacío.')
  })

  it('names what waits over the composer', () => {
    expect(attachKindLabel('image')).toBe('Foto adjunta')
    expect(attachKindLabel('document')).toBe('Archivo adjunto')
  })

  it('takes the first file of a drop or paste and tells when more came', () => {
    const a = file('image/png', 1),
      b = file('application/pdf', 1)
    expect(firstFile({ files: [a, b] })).toEqual({ file: a, more: true })
    expect(firstFile({ files: [a] })).toEqual({ file: a, more: false })
    expect(firstFile({ files: [] })).toEqual({ file: null, more: false })
    expect(firstFile(null)).toEqual({ file: null, more: false })
  })
})
