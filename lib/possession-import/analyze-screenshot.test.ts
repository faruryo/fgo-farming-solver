// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { analyzeScreenshot } from './analyze-screenshot'

vi.mock('./detect-cards', () => ({
  detectCardRegions: vi.fn(() => []),
}))

vi.mock('./ocr-engine', () => ({
  recognizeCard: vi.fn(async () => []),
}))

type ImageTrigger = 'load' | 'error'

function stubImageClass(trigger: ImageTrigger) {
  class StubImage {
    naturalWidth = 100
    naturalHeight = 50
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    private _src = ''

    get src() {
      return this._src
    }

    set src(value: string) {
      this._src = value
      queueMicrotask(() => {
        if (trigger === 'load') {
          this.onload?.()
        } else {
          this.onerror?.()
        }
      })
    }
  }

  vi.stubGlobal('Image', StubImage)
}

describe('analyzeScreenshot', () => {
  const createObjectURL = vi.fn<typeof URL.createObjectURL>()
  const revokeObjectURL = vi.fn<typeof URL.revokeObjectURL>()

  beforeEach(() => {
    createObjectURL.mockReset().mockReturnValue('blob:mock-screenshot-url')
    revokeObjectURL.mockReset()
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL,
      revokeObjectURL,
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('revokes the object URL when img.onerror fires on a corrupted image', async () => {
    stubImageClass('error')
    const file = new File(['corrupt-bytes'], 'broken.png', { type: 'image/png' })

    await expect(analyzeScreenshot(file, 0, [])).rejects.toThrow(
      '画像を読み込めませんでした: broken.png',
    )

    expect(createObjectURL).toHaveBeenCalledWith(file)
    expect(revokeObjectURL).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-screenshot-url')
  })

  it('revokes the object URL after drawing a valid image to canvas', async () => {
    stubImageClass('load')
    const mockCtx = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({
        data: new Uint8ClampedArray(100 * 50 * 4),
        width: 100,
        height: 50,
      })),
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D,
    )

    const file = new File(['valid-image'], 'valid.png', { type: 'image/png' })
    const result = await analyzeScreenshot(file, 0, [])

    expect(result).toEqual([])
    expect(revokeObjectURL).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-screenshot-url')
  })
})
