/**
 * 「サーヴァント強化」と「サーヴァントスキル強化」（7列の表示）の選択画面のスクリーンショットを読み取るブラウザの部分。
 * 照合用の顔のアイコンは画像を選んだあとに1回だけ取得し、取得できなければ画像を1枚も読まない。
 * 画像は1枚ずつ読み、カードの切り抜きだけを残して、canvas と画素の配列は次の画像に進む前に手放す。
 * 画像はブラウザの中だけで処理し、外へ送るのは照合用のデータの取得の要求だけ。
 */
import { recognizeWithBoxes } from '../possession-import/ocr-engine'
import type { ServantLevels } from '../servant-levels'
import { canvasPixels } from '../shop-screenshot-import/icon-pixels'
import { BAND_SCALE, CARD_CROP_WIDTH, ROSTER_LAYOUT } from './constants'
import { faceCandidates, matchFace, type FaceCrop, type ScreenCandidates } from './face-match'
import { cardBandRects, cardRect, clipRect, faceRect, readRosterGrid } from './grid'
import { headerRects, isHpSort, readOwnedCount, readSortKey, readSortOrder } from './header'
import { classifyCardPosition } from './positions'
import { locateRoster } from './row-search'
import { summarizeRoster } from './summarize'
import type {
  CardReading,
  FaceIconData,
  ImageReading,
  OcrBox,
  Rect,
  RosterGrid,
  RosterImportResult,
  RosterProgress,
  StoredSkills,
} from './types'
import { readCardValues } from './values'

/** 読み取りの候補にするサーヴァント（育成計算機の一覧にいるもの） */
export type RosterServant = { id: number; rarity: number }

export type AnalyzeRosterOptions = {
  servants: readonly RosterServant[]
  /** 前に取り込んだ Lv・宝具Lv の保存値（読んだもの） */
  stored: ServantLevels
  /** 育成計算機のスキルの今の値（これより低く読んだスキルは「要確認」にする） */
  storedSkills: StoredSkills
  onProgress?: (progress: RosterProgress) => void
}

const FACE_ICONS_URL = '/api/servant-face-icons'

/** 実画面の fixture を作るスクリプト（scripts/build-roster-fixture.ts）が置く受け口。ふだんは無く、何も渡さない */
export type RosterFixtureTap = (card: {
  image: string
  screen: CardReading['screen']
  row: number
  column: number
  base: Rect
  crops: readonly FaceCrop[]
  top: readonly OcrBox[]
  bottom: readonly OcrBox[]
  face: CardReading['face']
  values: CardReading['values']
  discarded: boolean
}) => void
const fixtureTap = (): RosterFixtureTap | undefined =>
  (globalThis as { __rosterFixtureTap?: RosterFixtureTap }).__rosterFixtureTap

/** 照合用のデータ。取得できないか形が違えば null */
const fetchFaceIcons = async (): Promise<FaceIconData | null> => {
  try {
    const res = await fetch(FACE_ICONS_URL)
    if (!res.ok) return null
    const data: unknown = await res.json()
    if (typeof data !== 'object' || data === null || !('icons' in data) || !Array.isArray(data.icons)) return null
    return data as FaceIconData
  } catch {
    return null
  }
}

const loadImage = (file: File): Promise<HTMLImageElement | null> =>
  new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => {
      URL.revokeObjectURL(img.src)
      resolve(null)
    }
    img.src = URL.createObjectURL(file)
  })

const releaseCanvas = (canvas: HTMLCanvasElement) => {
  canvas.width = 0
  canvas.height = 0
}

/** 画像の矩形を `scale` 倍に拡大して文字認識にかける（画像の外は除く。矩形が画像と重ならなければ空） */
const recognizeRect = async (source: HTMLCanvasElement, rect: Rect, scale: number): Promise<OcrBox[]> => {
  const clipped = clipRect(rect, source.width, source.height)
  if (!clipped) return []
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(clipped.width * scale))
  canvas.height = Math.max(1, Math.round(clipped.height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) return []
  ctx.drawImage(source, clipped.x, clipped.y, clipped.width, clipped.height, 0, 0, canvas.width, canvas.height)
  try {
    return await recognizeWithBoxes(canvas)
  } finally {
    releaseCanvas(canvas)
  }
}

/** 確かめの画面に出すカードの切り抜き（幅を CARD_CROP_WIDTH に縮める） */
const cardCropUrl = (source: HTMLCanvasElement, rect: Rect): string | null => {
  const clipped = clipRect(rect, source.width, source.height)
  if (!clipped) return null
  const canvas = document.createElement('canvas')
  canvas.width = CARD_CROP_WIDTH
  canvas.height = Math.max(1, Math.round((clipped.height * CARD_CROP_WIDTH) / clipped.width))
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(source, clipped.x, clipped.y, clipped.width, clipped.height, 0, 0, canvas.width, canvas.height)
  const url = canvas.toDataURL('image/jpeg')
  releaseCanvas(canvas)
  return url
}

/** 顔の位置を細かく比べ直す画像か（7列の宝具Lv.順・Lv.順とスキル強化の画像は、読み取りの結果を変えない） */
const needsRefine = (grid: RosterGrid): boolean => grid.screen === 'fou' || grid.columnXs.length !== ROSTER_LAYOUT.columns

/** 1枚の画像の段を上から読み、段ごとのカードにする（サーヴァントのカードでないと分かった位置は除く） */
const readRows = async (
  image: { canvas: HTMLCanvasElement; pixels: ReturnType<typeof canvasPixels>; name: string; imageIndex: number },
  grid: RosterGrid,
  rowTops: readonly number[],
  candidates: ScreenCandidates[RosterGrid['screen']],
): Promise<CardReading[][]> => {
  const { canvas, pixels, name, imageIndex } = image
  const rows: CardReading[][] = []
  for (const [row, top] of rowTops.entries()) {
    const cards: CardReading[] = []
    for (const [column, x] of grid.columnXs.entries()) {
      const square = faceRect(grid, x, top)
      const { face, crops } = matchFace(pixels, square, candidates, grid.screen, needsRefine(grid))
      const bands = cardBandRects(square, grid.unit, grid.screen)
      const topBoxes = await recognizeRect(canvas, bands.top, BAND_SCALE)
      const bottomBoxes = await recognizeRect(canvas, bands.bottom, BAND_SCALE)
      const values = readCardValues(topBoxes, bottomBoxes, grid.screen)
      const discarded = classifyCardPosition(face, values) === 'discard'
      fixtureTap()?.({ image: name, screen: grid.screen, row, column, base: square, crops, top: topBoxes, bottom: bottomBoxes, face, values, discarded })
      if (discarded) continue
      cards.push({ imageIndex, screen: grid.screen, row, column, face, values, crop: cardCropUrl(canvas, cardRect(square, grid.unit)) })
    }
    rows.push(cards)
  }
  return rows
}

/**
 * 1枚の画像を読む。見出しが無いか段が1つも見つからない画像（画像として読めないファイルを含む）は null、
 * 列の数で読み取らない画像はその列数、「HP強化順」の画像は 'hp-sort'
 */
const readImage = async (
  file: File,
  imageIndex: number,
  screens: ScreenCandidates,
): Promise<ImageReading | { wideColumns: number } | 'hp-sort' | null> => {
  const img = await loadImage(file)
  if (!img) return null
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth
  canvas.height = img.naturalHeight
  // 画素を配列に読むので、読み出し向けの context にする
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) {
    URL.revokeObjectURL(img.src)
    return null
  }
  ctx.drawImage(img, 0, 0)
  URL.revokeObjectURL(img.src)
  try {
    const boxes = await recognizeWithBoxes(canvas)
    // 画素の配列は画像ごとに1回だけ読み、この画像を読み終えたら手放す
    const pixels = canvasPixels(canvas)
    const base = readRosterGrid(boxes)
    if (base === 'unreadable') return null
    const header = headerRects(base.heading)
    const sortBoxes = await recognizeRect(canvas, header.sortKey, 1)
    if (base.screen !== 'skill' && isHpSort(sortBoxes)) return 'hp-sort'
    const sortKey = readSortKey(sortBoxes, base.screen)
    // 「ATK強化順」は顔に文字が重なり、上の帯の値も違うので、並びを先に読んで画面の種類を決める
    const screen = sortKey === 'fouAtk' ? 'fou' : base.screen
    const located = locateRoster({ ...base, screen }, pixels, screens)
    if (located.kind === 'wide-columns') return { wideColumns: located.columns }
    if (located.kind === 'unreadable') return null
    const { grid, rowTops } = located
    const rows = await readRows({ canvas, pixels, name: file.name, imageIndex }, grid, rowTops, screens[grid.screen])
    return {
      imageIndex,
      name: file.name,
      screen: grid.screen,
      columns: grid.columnXs.length,
      ownedCount: readOwnedCount(await recognizeRect(canvas, header.owned, 1)),
      sortKey,
      sortOrder: readSortOrder(await recognizeRect(canvas, header.sortOrder, 1)),
      rows,
    }
  } finally {
    releaseCanvas(canvas)
  }
}

/**
 * 選んだ画像を1枚ずつ読み取り、サーヴァントごとの行にまとめる。
 * 進み具合は、照合用のデータの取得の前に `icons`、各画像を読み始める前に `image`（current は 1 始まり）で知らせる。
 */
export const analyzeRosterScreenshots = async (
  files: readonly File[],
  options: AnalyzeRosterOptions,
): Promise<RosterImportResult> => {
  const { servants, stored, storedSkills, onProgress } = options
  onProgress?.({ phase: 'icons' })
  const data = await fetchFaceIcons()
  const ids = new Set(servants.map((s) => s.id))
  const screens: ScreenCandidates = data
    ? { enhance: faceCandidates(data, ids), fou: faceCandidates(data, ids, 'fou'), skill: faceCandidates(data, ids, 'skill') }
    : { enhance: [], fou: [], skill: [] }
  if (screens.enhance.length === 0) return { kind: 'icons-unavailable' }

  const images: ImageReading[] = []
  const unreadableImages: string[] = []
  const wideColumnImages: { columns: number; name: string }[] = []
  const hpSortImages: string[] = []
  for (const [index, file] of files.entries()) {
    onProgress?.({ phase: 'image', current: index + 1, total: files.length })
    const reading = await readImage(file, index, screens)
    if (reading === 'hp-sort') hpSortImages.push(file.name)
    else if (reading && 'wideColumns' in reading) wideColumnImages.push({ columns: reading.wideColumns, name: file.name })
    else if (reading) images.push(reading)
    else unreadableImages.push(file.name)
  }

  const rarities = new Map(servants.map((s) => [s.id, s.rarity]))
  const { rows, unsortedImageCount, shortfall } = summarizeRoster(images, {
    rarityOf: (id: number) => rarities.get(id),
    stored,
    storedSkills,
  })
  return { kind: 'done', imageCount: files.length, unreadableImages, wideColumnImages, hpSortImages, unsortedImageCount, shortfall, rows }
}
