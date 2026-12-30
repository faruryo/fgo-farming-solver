import { beforeEach, describe, expect, it, vi } from 'vitest'

type MockPaddleOptions = {
  model?: {
    detection?: string | ArrayBuffer
    recognition?: string | ArrayBuffer
    charactersDictionary?: string | ArrayBuffer
  }
}

const mockInitialize = vi.fn<() => Promise<void>>()
const mockRecognize = vi.fn()
const mockConstructor = vi.fn<(options?: MockPaddleOptions) => void>()

const mockOrt = {
  env: {
    wasm: {
      wasmPaths: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.26.0/dist/' as string | undefined,
    },
  },
}

vi.mock('onnxruntime-web', () => mockOrt)

vi.mock('ppu-paddle-ocr/web', () => {
  // Simulate platform.web.js setting the jsDelivr default on module load when wasmPaths is unset.
  if (!mockOrt.env.wasm.wasmPaths) {
    mockOrt.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.26.0/dist/'
  }
  class MockPaddleOcrService {
    options: MockPaddleOptions | undefined

    constructor(options?: MockPaddleOptions) {
      this.options = options
      mockConstructor(options ? { model: options.model ? { ...options.model } : undefined } : undefined)
    }

    async initialize() {
      await mockInitialize()
      // Mirror PaddleOcrService.initialize() mutating options.model in place.
      if (this.options?.model) {
        this.options.model.detection = undefined
        this.options.model.recognition = undefined
      }
    }

    recognize = mockRecognize
  }

  return { PaddleOcrService: MockPaddleOcrService }
})

const dummyCanvas = {} as HTMLCanvasElement

describe('ocr-engine', () => {
  beforeEach(() => {
    vi.resetModules()
    mockInitialize.mockReset()
    mockRecognize.mockReset()
    mockConstructor.mockReset()
    mockOrt.env.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.26.0/dist/'
  })

  it('overrides ort.env.wasm.wasmPaths to /ocr/ort/ and passes local model paths before initialize()', async () => {
    let wasmPathsAtInit: string | undefined
    mockInitialize.mockImplementation(async () => {
      wasmPathsAtInit = mockOrt.env.wasm.wasmPaths
    })
    mockRecognize.mockResolvedValue({
      lines: [[{ text: '英雄の証', confidence: 0.98, box: { x: 1, y: 2, width: 30, height: 12 } }]],
    })

    const { recognizeCard } = await import('./ocr-engine')
    const lines = await recognizeCard(dummyCanvas)

    expect(wasmPathsAtInit).toBe('/ocr/ort/')
    expect(mockOrt.env.wasm.wasmPaths).toBe('/ocr/ort/')
    expect(mockConstructor).toHaveBeenCalledTimes(1)
    expect(mockConstructor).toHaveBeenCalledWith({
      model: {
        detection: '/ocr/models/PP-OCRv6_small_det.ort',
        recognition: '/ocr/models/PP-OCRv6_small_rec.ort',
        charactersDictionary: '/ocr/models/ppocrv6_dict.txt',
      },
    })
    expect(lines).toEqual([{ text: '英雄の証', confidence: 0.98 }])
  })

  it('caches the initialized service across subsequent calls', async () => {
    mockInitialize.mockResolvedValue(undefined)
    mockRecognize.mockResolvedValue({
      lines: [[{ text: '所持 123', confidence: 0.95, box: { x: 10, y: 20, width: 40, height: 14 } }]],
    })

    const { recognizeCard, recognizeWithBoxes } = await import('./ocr-engine')
    await recognizeCard(dummyCanvas)
    const boxes = await recognizeWithBoxes(dummyCanvas)

    expect(mockConstructor).toHaveBeenCalledTimes(1)
    expect(mockInitialize).toHaveBeenCalledTimes(1)
    expect(boxes).toEqual([
      { text: '所持 123', confidence: 0.95, x: 10, y: 20, width: 40, height: 14 },
    ])
  })

  it('clears servicePromise when initialization rejects so a subsequent call retries and succeeds', async () => {
    mockInitialize
      .mockRejectedValueOnce(new Error('network timeout'))
      .mockResolvedValueOnce(undefined)
    mockRecognize.mockResolvedValue({
      lines: [[{ text: '凶骨', confidence: 0.99, box: { x: 0, y: 0, width: 20, height: 10 } }]],
    })

    const { recognizeCard } = await import('./ocr-engine')

    await expect(recognizeCard(dummyCanvas)).rejects.toThrow('network timeout')

    const lines = await recognizeCard(dummyCanvas)

    expect(lines).toEqual([{ text: '凶骨', confidence: 0.99 }])
    expect(mockConstructor).toHaveBeenCalledTimes(2)
    expect(mockInitialize).toHaveBeenCalledTimes(2)
    // Both attempts must receive intact local model paths (not mutated by prior attempt).
    expect(mockConstructor.mock.calls[1]?.[0]).toEqual({
      model: {
        detection: '/ocr/models/PP-OCRv6_small_det.ort',
        recognition: '/ocr/models/PP-OCRv6_small_rec.ort',
        charactersDictionary: '/ocr/models/ppocrv6_dict.txt',
      },
    })
  })
})
