/**
 * 画像ごとのカードの読みを、サーヴァントごとの確かめの画面の行にまとめる純粋関数。
 * 同じサーヴァントの読みは、検査に通ったもののうち一番強い組（宝具Lv、同じなら Lv が高いもの）を1つ取り込む値にする。
 * 「ATK強化順」の画像（宝具Lv が出ない）は別に扱い、ほかの画像で決めた行に、検査に通ったいちばん高いフォウくんの値を足す。
 * スキルLv（スキル強化の画面だけに出る）は、検査とは別に、読めた読みのうち合計が高いものを使い、
 * 育成計算機のスキルの今の値より低いスキルは Lv と同じく欄を空にして「要確認」にする。
 * 顔が「要確認」のカードは1枚ごとに1つの行にする。
 */

import { isValidLevelValue, levelOf, SERVANT_LEVEL_FIELDS, type ServantLevel, type ServantLevels } from '../servant-levels'
import { PASSED_CHECK, readingKey, valueOfKind, type ReadingCheck } from './checks'
import type { CardReading, FaceMatch, RosterRow, SkillLevels, StoredSkills, ValueKind, ValueRange } from './types'

type Level = Record<ValueKind, number | null>
type Entry = { reading: CardReading; check: ReadingCheck }
type Review = NonNullable<RosterRow['review']>

/** 検査に通った種類の値（通らなかった種類は無いものとする） */
const usableLevel = ({ reading, check }: Entry): Level => {
  const usable = (kind: ValueKind) => (check.failedKinds.includes(kind) ? null : (valueOfKind(reading.values, kind)?.current ?? null))
  return { lv: usable('lv'), npLv: usable('npLv'), fouAtk: usable('fouAtk') }
}

const NO_LEVEL: Level = { lv: null, npLv: null, fouAtk: null }

const hasValue = (level: Level) => SERVANT_LEVEL_FIELDS.some((kind) => levelOf(level, kind) !== null)

/** 読みのうちいちばん高い値。1つも無ければ null */
const highest = (entries: readonly Entry[], kind: ValueKind): number | null => {
  const values = entries.flatMap((e) => levelOf(usableLevel(e), kind) ?? [])
  return values.length > 0 ? Math.max(...values) : null
}

/** 宝具Lv が高いほう、同じなら Lv が高いほうが前（無い値はどの値よりも低い） */
const compareStrength = (a: Level, b: Level): number =>
  (b.npLv ?? -1) - (a.npLv ?? -1) || (b.lv ?? -1) - (a.lv ?? -1)

/** 読めたスキルLv のうち合計が高いもの（同じなら初めに出たもの）。1つも読めなければ null */
const bestSkills = (entries: readonly Entry[]): SkillLevels | null => {
  const total = (skills: SkillLevels) => skills.reduce((sum, v) => sum + v, 0)
  return entries.reduce<SkillLevels | null>((best, { reading }) => {
    const skills = reading.values.skills
    return skills && (!best || total(skills) > total(best)) ? skills : best
  }, null)
}

const strongest = (entries: readonly Entry[]): Entry =>
  entries.reduce((best, e) => (compareStrength(usableLevel(e), usableLevel(best)) < 0 ? e : best))

/** 読んだ値（値を決めなかった読みの今の値を含む） */
const readValue = (reading: CardReading, kind: ValueKind): number | null =>
  valueOfKind(reading.values, kind)?.current ?? reading.values.failures.find((f) => f.kind === kind)?.current ?? null

const unique = (values: readonly (number | null)[]): number[] => [
  ...new Set(values.filter((v): v is number => v !== null)),
]

/** 通らなかった種類の候補（読んだ値が範囲にあればその値と、推定した値） */
const failedCandidates = ({ reading, check }: Entry, kind: ValueKind): number[] => {
  const read = readValue(reading, kind)
  const estimated = check.estimate?.kind === kind ? check.estimate.value : null
  return unique([read, estimated]).filter((v) => isValidLevelValue(kind, v))
}

const estimatedRange = (check: ReadingCheck, kind: ValueKind): ValueRange | null =>
  check.estimate?.kind === kind ? check.estimate.range : null

const emptyReview = (): Review => ({
  reasons: [],
  undecided: [],
  servantCandidates: [],
  lvCandidates: [],
  npLvCandidates: [],
  fouAtkCandidates: [],
  lvRange: null,
  npLvRange: null,
  fouAtkRange: null,
  undecidedSkills: [],
  skillCandidates: [[], [], []],
})

/** 決めてもらう種類（渡さなければ検査に通らなかった種類）の欄を空にした行の値と「要確認」 */
const failedReview = (entry: Entry, undecided: ValueKind[] = entry.check.failedKinds): { level: Level; review: Review } => {
  const { check } = entry
  const candidates = (k: ValueKind) => (undecided.includes(k) ? failedCandidates(entry, k) : [])
  const range = (k: ValueKind) => (undecided.includes(k) ? estimatedRange(check, k) : null)
  return {
    level: usableLevel(entry),
    review: {
      ...emptyReview(),
      reasons: [...check.reasons],
      undecided,
      lvCandidates: candidates('lv'),
      npLvCandidates: candidates('npLv'),
      fouAtkCandidates: candidates('fouAtk'),
      lvRange: range('lv'),
      npLvRange: range('npLv'),
      fouAtkRange: range('fouAtk'),
    },
  }
}

/** 取り込む値を前に取り込んだ保存値と比べ、低い種類があれば欄を空にして「要確認」にする */
const compareWithStored = (level: Level, saved: ServantLevel | undefined) => {
  const savedOf = (k: ValueKind) => (saved && levelOf(saved, k)) ?? null
  const lower = SERVANT_LEVEL_FIELDS.filter((k) => {
    const value = levelOf(level, k)
    const before = savedOf(k)
    return value !== null && before !== null && value < before
  })
  if (lower.length === 0) return { level, review: null }
  const candidates = (k: ValueKind) => (lower.includes(k) ? unique([levelOf(level, k), savedOf(k)]) : [])
  const keep = (k: ValueKind) => (lower.includes(k) ? null : levelOf(level, k))
  return {
    level: { lv: keep('lv'), npLv: keep('npLv'), fouAtk: keep('fouAtk') },
    review: {
      ...emptyReview(),
      reasons: ['lower-than-saved' as const],
      undecided: lower,
      lvCandidates: candidates('lv'),
      npLvCandidates: candidates('npLv'),
      fouAtkCandidates: candidates('fouAtk'),
    },
  }
}

const SKILL_INDICES = [0, 1, 2]

/** 読んだスキルLv を育成計算機のスキルの今の値と比べ、低いスキルがあれば欄を空にして「要確認」にする */
const compareSkillsWithStored = (skills: SkillLevels | null, saved: readonly number[] | undefined) => {
  const lower = skills && saved ? SKILL_INDICES.filter((i) => (skills.at(i) ?? 0) < (saved.at(i) ?? 0)) : []
  if (!skills || lower.length === 0) return { skills, review: null }
  return {
    skills: skills.map((v, i) => (lower.includes(i) ? null : v)),
    review: {
      ...emptyReview(),
      reasons: ['lower-than-saved' as const],
      undecidedSkills: lower,
      skillCandidates: SKILL_INDICES.map((i) => (lower.includes(i) ? unique([skills.at(i) ?? null, saved?.at(i) ?? null]) : [])),
    },
  }
}

/** 2つの「要確認」を1つにする（どちらかが無ければもう一方） */
const combineReviews = (a: Review | null, b: Review | null): Review | null => {
  if (!a || !b) return a ?? b
  return {
    reasons: [...new Set([...a.reasons, ...b.reasons])],
    undecided: [...a.undecided, ...b.undecided],
    servantCandidates: [...a.servantCandidates, ...b.servantCandidates],
    lvCandidates: [...a.lvCandidates, ...b.lvCandidates],
    npLvCandidates: [...a.npLvCandidates, ...b.npLvCandidates],
    fouAtkCandidates: [...a.fouAtkCandidates, ...b.fouAtkCandidates],
    lvRange: a.lvRange ?? b.lvRange,
    npLvRange: a.npLvRange ?? b.npLvRange,
    fouAtkRange: a.fouAtkRange ?? b.fouAtkRange,
    undecidedSkills: [...a.undecidedSkills, ...b.undecidedSkills],
    skillCandidates: a.skillCandidates.map((c, i) => [...c, ...(b.skillCandidates.at(i) ?? [])]),
  }
}

type Merged = { level: Level; review: Review | null; crop: string | null }

/** 「ATK強化順」以外の画像の読みから決めた Lv・宝具Lv（保存値とはまだ比べない） */
const mergeLevels = (entries: readonly Entry[]): Merged => {
  const valued = entries.filter((e) => e.check.reasons.length === 0 && hasValue(usableLevel(e)))
  if (valued.length > 0) {
    const chosen = strongest(valued)
    // スキル強化の画面の読みは Lv を読まないので、その読みを選んだときだけ、ほかの読みの Lv を使う
    const picked = usableLevel(chosen)
    const lv = picked.lv ?? (chosen.reading.screen === 'skill' ? highest(valued, 'lv') : null)
    return { level: { ...picked, lv }, review: null, crop: chosen.reading.crop }
  }
  const failed = entries.filter((e) => e.check.reasons.length > 0)
  if (failed.length === 0) return { level: NO_LEVEL, review: null, crop: entries[0].reading.crop }
  const chosen = strongest(failed)
  return { ...failedReview(chosen), crop: chosen.reading.crop }
}

/**
 * 「ATK強化順」の画像の読みから、フォウくんの値を足す。ほかの画像で決めた値と「要確認」は変えず、
 * Lv は、ほかの画像に読みが無いときだけ足す。使うのはすべての検査に通ったカードの値だけ（Lv が検査に落ちたカードは、
 * 顔の取り違えもありえ、並び順も見ていない）。落ちたカードの値しか無ければ候補に出し、値を読めなければ候補なしで、「要確認」にする
 */
const addFouReadings = (merged: Merged, fous: readonly Entry[]): Merged => {
  const needsLv = merged.level.lv === null && !merged.review?.undecided.includes('lv')
  const kinds: readonly ValueKind[] = needsLv ? ['lv', 'fouAtk'] : ['fouAtk']
  const passed = fous.filter((e) => e.check.reasons.length === 0)
  // フォウくんの値だけが落ちたカードしか無いとき（行は「要確認」になる）は、検査に通った Lv を欄に残す。
  // フォウくんの値を読めないだけのカードの Lv は、検査に通っている
  const lvCards = passed.length === 0 ? fous : fous.filter((e) => e.check.reasons.every((r) => r === 'unread-fou'))
  return kinds.reduce((acc, kind) => {
    const value = highest(kind === 'lv' ? lvCards : passed, kind)
    if (value !== null) return { ...acc, level: { ...acc.level, [kind]: value } }
    const read = fous.filter((e) => readValue(e.reading, kind) !== null)
    const unsure = read.length > 0 ? read : fous.filter((e) => e.check.failedKinds.includes(kind))
    if (unsure.length === 0) return acc
    return { ...acc, review: combineReviews(acc.review, failedReview(strongest(unsure), [kind]).review) }
  }, merged)
}

const servantRow = (
  servantId: number,
  entries: readonly Entry[],
  stored: ServantLevels,
  storedSkills: StoredSkills,
): RosterRow => {
  const skillCheck = compareSkillsWithStored(bestSkills(entries), storedSkills[String(servantId)])
  const fous = entries.filter((e) => e.reading.screen === 'fou')
  const others = entries.filter((e) => e.reading.screen !== 'fou')
  const merged = addFouReadings(
    others.length > 0 ? mergeLevels(others) : { level: NO_LEVEL, review: null, crop: strongest(fous).reading.crop },
    fous,
  )
  // 検査に通った種類の値も、保存値より低ければ欄を空にする（利用者が空の欄を埋めたときに黙って下げないため）
  const { level, review: lower } = compareWithStored(merged.level, stored[String(servantId)])
  return {
    key: `servant-${servantId}`,
    servantId,
    skills: skillCheck.skills,
    ...level,
    review: combineReviews(combineReviews(merged.review, lower), skillCheck.review),
    crop: merged.crop,
  }
}

type ReviewFace = Extract<FaceMatch, { kind: 'review' }>

const faceReviewRow = (entry: Entry, face: ReviewFace): RosterRow => {
  const { reading } = entry
  const { level, review } = failedReview(entry)
  return {
    key: `card-${reading.imageIndex}-${reading.row}-${reading.column}`,
    servantId: null,
    skills: reading.values.skills,
    ...level,
    review: { ...review, reasons: [face.reason, ...review.reasons], servantCandidates: [...face.nearest] },
    crop: reading.crop,
  }
}

/**
 * カードの読みをサーヴァントごとの行にまとめる（行の並びは、読みが初めに出た順）。
 * `checks` は読みの印（`readingKey`）ごとの検査の結果。無い読みは検査に通ったものとする。
 */
export const mergeRoster = (
  readings: readonly CardReading[],
  checks: ReadonlyMap<string, ReadingCheck>,
  stored: ServantLevels,
  storedSkills: StoredSkills = {},
): RosterRow[] => {
  const groups = new Map<number, Entry[]>()
  const order: ({ kind: 'servant'; servantId: number } | { kind: 'card'; entry: Entry; face: ReviewFace })[] = []
  for (const reading of readings) {
    const entry = { reading, check: checks.get(readingKey(reading)) ?? PASSED_CHECK }
    if (reading.face.kind === 'review') {
      order.push({ kind: 'card', entry, face: reading.face })
      continue
    }
    const { servantId } = reading.face
    const group = groups.get(servantId)
    if (group) {
      group.push(entry)
    } else {
      groups.set(servantId, [entry])
      order.push({ kind: 'servant', servantId })
    }
  }
  return order.map((unit) =>
    unit.kind === 'card'
      ? faceReviewRow(unit.entry, unit.face)
      : servantRow(unit.servantId, groups.get(unit.servantId) ?? [], stored, storedSkills),
  )
}
