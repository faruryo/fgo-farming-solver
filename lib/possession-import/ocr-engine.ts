/**
 * ppu-paddle-ocr（PP-OCRv6 統合多言語モデル）のブラウザ内OCRラッパー。
 * 動的 import で読み込み、`/material` の初回バンドルには含まれない
 * （design.md Decision 5, tasks.md 3.10）。
 */
import { OcrBox, OcrLine } from './types'

export const OCR_WASM_PATHS = '/ocr/ort/'

export const OCR_MODEL_PATHS = {
  detection: '/ocr/models/PP-OCRv6_small_det.ort',
  recognition: '/ocr/models/PP-OCRv6_small_rec.ort',
  charactersDictionary: '/ocr/models/ppocrv6_dict.txt',
} as const

let servicePromise: Promise<import('ppu-paddle-ocr/web').PaddleOcrService> | null = null

const getService = async () => {
  if (!servicePromise) {
    servicePromise = (async () => {
      const [{ PaddleOcrService }, ort] = await Promise.all([
        import('ppu-paddle-ocr/web'),
        import('onnxruntime-web'),
      ])
      // crossOriginIsolated でなくても numThreads=1 にフォールバックして動作継続する
      // （design.md Decision 5）。COEPは導入しない前提のため明示的に指定はしない。
      // ppu-paddle-ocr/web/platform.web.js の jsDelivr 既定値を上書きし、自前ホストの WASM を使う。
      ort.env.wasm.wasmPaths = OCR_WASM_PATHS
      const service = new PaddleOcrService({
        model: { ...OCR_MODEL_PATHS },
      })
      await service.initialize()
      return service
    })().catch((error: unknown) => {
      servicePromise = null
      throw error
    })
  }
  return servicePromise
}

export const recognizeCard = async (
  canvas: HTMLCanvasElement | OffscreenCanvas
): Promise<OcrLine[]> => {
  const service = await getService()
  const result = await service.recognize(canvas as unknown as HTMLCanvasElement, {
    noCache: true,
  })
  return result.lines.flatMap((line) =>
    line.map((box) => ({ text: box.text, confidence: box.confidence }))
  )
}

/**
 * 画像全体を1回読み、文字・確からしさと画像の上の文字の枠（画像の座標）を返す。
 * 交換所の画面の取り込みで、枠の位置から行を組み立てるのに使う。
 */
export const recognizeWithBoxes = async (
  canvas: HTMLCanvasElement | OffscreenCanvas
): Promise<OcrBox[]> => {
  const service = await getService()
  const result = await service.recognize(canvas, { noCache: true })
  return result.lines.flatMap((line) =>
    line.map(({ text, confidence, box }) => ({
      text,
      confidence,
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
    }))
  )
}
