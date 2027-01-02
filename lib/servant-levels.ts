/**
 * 所持サーヴァントの Lv・宝具Lv・フォウくんで上げた攻撃力の保存値を読み書きする純粋関数。
 * 保存値は `{"100100": {"lv": 90, "npLv": 2, "fouAtk": 2000}}` の形（サーヴァントの ID ごと。どの欄も無くてよい）。
 * 読むときは範囲（SERVANT_LEVEL_RANGES）に入る整数だけを通す。書くときは取り込むサーヴァントの値だけを置き換え、
 * この版が知らないサーヴァントの項目と、項目の中の知らない欄はそのまま残す（あとの版の欄を同期で落とさないため）。
 */

export const SERVANT_LV_MIN = 1
export const SERVANT_LV_MAX = 120
export const SERVANT_NP_LV_MIN = 1
export const SERVANT_NP_LV_MAX = 5
/** フォウくんで上げられる攻撃力の上限（人理のフォウくんまで使ったとき） */
export const SERVANT_FOU_ATK_MAX = 3000

/** 欄ごとの範囲 */
export const SERVANT_LEVEL_RANGES = {
  lv: { min: SERVANT_LV_MIN, max: SERVANT_LV_MAX },
  npLv: { min: SERVANT_NP_LV_MIN, max: SERVANT_NP_LV_MAX },
  fouAtk: { min: 0, max: SERVANT_FOU_ATK_MAX },
} as const

/** 保存値の欄（fouAtk はフォウくんで上げた攻撃力） */
export type ServantLevelField = keyof typeof SERVANT_LEVEL_RANGES
export const SERVANT_LEVEL_FIELDS = ['lv', 'npLv', 'fouAtk'] as const satisfies readonly ServantLevelField[]

/** 欄ごとの値の組から、1つの欄の値を引く */
export const levelOf = <V extends Partial<Record<ServantLevelField, unknown>>>(values: V, field: ServantLevelField): V[ServantLevelField] => {
  if (field === 'lv') return values.lv
  return field === 'npLv' ? values.npLv : values.fouAtk
}

/** 1騎の値（読めた値だけ） */
export type ServantLevel = Partial<Record<ServantLevelField, number>>

/** 読んだ保存値（サーヴァントの ID → 値。値が1つも無い ID は入れない） */
export type ServantLevels = Record<string, ServantLevel>

/**
 * 取り込む1行（値が無い種類は前の保存値を残す）。
 * `skills` はスキル1〜3の Lv（`null` の欄は書かない）。保存値ではなく育成計算機のスキルの「今」に書く
 */
export type ServantLevelImportRow = {
  id: string | number
  skills?: readonly (number | null)[]
} & Partial<Record<ServantLevelField, number | null>>

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

/** 欄の範囲に入る整数か */
export const isValidLevelValue = (field: ServantLevelField, value: unknown): value is number => {
  const { min, max } = levelOf(SERVANT_LEVEL_RANGES, field)
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

/** 範囲に入る欄だけを取り出す */
const validFields = (entry: Partial<Record<ServantLevelField, unknown>>): ServantLevel =>
  Object.fromEntries(
    SERVANT_LEVEL_FIELDS.flatMap((field) => {
      const value = levelOf(entry, field)
      return isValidLevelValue(field, value) ? [[field, value]] : []
    }),
  )

/** 保存値を読む。全体が表でなければ空 */
export const readServantLevels = (stored: unknown): ServantLevels => {
  if (!isRecord(stored)) return {}
  return Object.fromEntries(
    Object.entries(stored)
      .map(([id, entry]): [string, ServantLevel] => [id, isRecord(entry) ? validFields(entry) : {}])
      .filter(([, level]) => Object.keys(level).length > 0),
  )
}

/**
 * Lv か宝具Lv の値を持つサーヴァントの数（読む関数と同じ見方）。クラウド同期の縮小の判定に使うので、
 * Lv・宝具Lv が消えたことを隠さないように、フォウくんの値だけの項目は数えない
 */
export const countServantLevels = (stored: unknown): number =>
  Object.values(readServantLevels(stored)).filter(({ lv, npLv }) => lv !== undefined || npLv !== undefined).length

/**
 * 取り込む行を前の保存値に重ねた新しい保存値。前の保存値が表でなければ空の表に重ねる。
 * 値が無い種類（`undefined`・`null`・範囲の外）は前の値を残す。
 */
export const withServantLevels = (
  prev: unknown,
  rows: readonly ServantLevelImportRow[],
): Record<string, unknown> => {
  const next = new Map<string, unknown>(isRecord(prev) ? Object.entries(prev) : [])
  for (const row of rows) {
    const id = String(row.id)
    const before = next.get(id)
    const values = validFields(row)
    if (Object.keys(values).length === 0) continue
    next.set(id, { ...(isRecord(before) ? before : {}), ...values })
  }
  return Object.fromEntries(next)
}

/** 1騎の手入力の値（数は置き換え、`null` はその欄を消す。渡さない欄は残す） */
export type ServantLevelEdit = Partial<Record<ServantLevelField, number | null>>

/**
 * 1騎の値を欄のとおりに置き換えた新しい保存値。前の保存値が表でなければ空の表に重ねる。
 * その騎の項目が表でなければ空の表として扱う。知らない欄と、ほかのサーヴァントの項目は残す。
 * 残る欄が無くなった項目はキーごと消す。
 */
export const withServantLevel = (prev: unknown, id: string | number, edit: ServantLevelEdit): Record<string, unknown> => {
  const key = String(id)
  const next = new Map<string, unknown>(isRecord(prev) ? Object.entries(prev) : [])
  const before = next.get(key)
  const entry = new Map<string, unknown>(isRecord(before) ? Object.entries(before) : [])
  for (const field of SERVANT_LEVEL_FIELDS) {
    const value = levelOf(edit, field)
    if (value === null) entry.delete(field)
    else if (value !== undefined) entry.set(field, value)
  }
  if (entry.size === 0) next.delete(key)
  else next.set(key, Object.fromEntries(entry))
  return Object.fromEntries(next)
}
