/**
 * サーヴァント強化の選択画面のスクリーンショットから取り込むときの、確かめの画面の入力を扱う純粋関数。
 * 行ごとに、利用者が決めたサーヴァント・Lv・宝具Lv・フォウくんの値と「取り込みに入れる」印を持ち、取り込める行・重なり・取り込む値を決める。
 */
import {
  isValidLevelValue,
  levelOf,
  SERVANT_LEVEL_FIELDS,
  SERVANT_LEVEL_RANGES,
  type ServantLevelField,
  type ServantLevelImportRow,
} from './servant-levels'
import { SKILL_LV_RANGE } from './servant-roster-import/constants'
import type { RosterRow } from './servant-roster-import/types'

/** 欄が受ける値の範囲 */
export const levelFieldRange = (field: ServantLevelField): { min: number; max: number } =>
  levelOf(SERVANT_LEVEL_RANGES, field)

/** 確かめの画面の1行の入力 */
export type RosterRowEdit = Record<ServantLevelField, number | null> & {
  servantId: number | null
  /** スキル1〜3の欄（読めなかった行は3つとも null） */
  skills: (number | null)[]
  included: boolean
}

/** 欄の値の読み。空は 'empty'、欄の範囲の整数でなければ 'invalid' */
export type FieldValue = { kind: 'empty' } | { kind: 'invalid' } | { kind: 'value'; value: number }

/** 欄の値（空の欄は null）を欄の範囲で読む */
export const readLevelField = (field: ServantLevelField, value: number | null): FieldValue => {
  if (value === null) return { kind: 'empty' }
  return isValidLevelValue(field, value) ? { kind: 'value', value } : { kind: 'invalid' }
}

/** スキルLv の欄の値（空は 'empty'、1〜10 の整数でなければ 'invalid'） */
export const readSkillField = (value: number | null): FieldValue => {
  if (value === null) return { kind: 'empty' }
  const valid = Number.isInteger(value) && value >= SKILL_LV_RANGE.min && value <= SKILL_LV_RANGE.max
  return valid ? { kind: 'value', value } : { kind: 'invalid' }
}

/** 欄の値のうち、範囲に入る値だけ（空と範囲に無い値は null） */
export const levelFieldValue = (field: ServantLevelField, value: number | null): number | null => {
  const read = readLevelField(field, value)
  return read.kind === 'value' ? read.value : null
}

/** 読み取りの結果から作る初めの入力。「要確認」の行は印を外して出す */
export const initialRowEdit = (row: RosterRow): RosterRowEdit => ({
  servantId: row.servantId,
  lv: row.lv,
  npLv: row.npLv,
  fouAtk: row.fouAtk,
  skills: row.skills ? [...row.skills] : [null, null, null],
  included: row.review === null,
})

/** 範囲に無い値が入っている欄があるか */
export const hasInvalidField = (edit: RosterRowEdit): boolean =>
  SERVANT_LEVEL_FIELDS.some(field => readLevelField(field, levelOf(edit, field)).kind === 'invalid') ||
  edit.skills.some(value => readSkillField(value).kind === 'invalid')

/**
 * 取り込みに入れられる行か。サーヴァントが決まり、範囲に無い値が無く、「要確認」で空にした欄（スキルを含む）に値が入っていること。
 * 読めなかった種類の空の欄は、保存されている値を残すので決めなくてよい。
 */
export const isRowDecided = (row: RosterRow, edit: RosterRowEdit): boolean => {
  if (edit.servantId === null || hasInvalidField(edit)) return false
  const undecided = row.review?.undecided ?? []
  const undecidedSkills = row.review?.undecidedSkills ?? []
  return (
    undecided.every(field => readLevelField(field, levelOf(edit, field)).kind === 'value') &&
    undecidedSkills.every(index => readSkillField(edit.skills.at(index) ?? null).kind === 'value')
  )
}

/**
 * 利用者の操作を当てた次の入力。「要確認」の行は、決まっていなかった行が決まった時点で印を自動で付け、
 * 決まっていない間は印を付けない。当てた行の印は、範囲に無い値を入れても残す（取り込みに入るかは `isRowIncluded` で決める）。
 */
export const applyRowEdit = (row: RosterRow, prev: RosterRowEdit, patch: Partial<RosterRowEdit>): RosterRowEdit => {
  const next = { ...prev, ...patch }
  if (row.review === null) return next
  if (!isRowDecided(row, next)) return { ...next, included: false }
  if (!isRowDecided(row, prev) && patch.included === undefined) return { ...next, included: true }
  return next
}

/** 取り込みに入る行か（印が付いていて、決まっている） */
export const isRowIncluded = (row: RosterRow, edit: RosterRowEdit): boolean => edit.included && isRowDecided(row, edit)

/** 取り込みに入る行のうち、2つ以上の行が決まっているサーヴァントの ID */
export const overlappingServants = (rows: readonly RosterRow[], edits: readonly RosterRowEdit[]): Set<number> => {
  const counts = new Map<number, number>()
  rows.forEach((row, index) => {
    const edit = edits.at(index)
    if (!edit || edit.servantId === null || !isRowIncluded(row, edit)) return
    counts.set(edit.servantId, (counts.get(edit.servantId) ?? 0) + 1)
  })
  return new Set([...counts].filter(([, n]) => n > 1).map(([id]) => id))
}

/** 取り込む行（取り込みに入る行だけ。値が無い種類は null で、保存されている値を残す。スキルは1つでも値があるときだけ付ける） */
export const importRows = (rows: readonly RosterRow[], edits: readonly RosterRowEdit[]): ServantLevelImportRow[] =>
  rows.flatMap((row, index) => {
    const edit = edits.at(index)
    if (!edit || edit.servantId === null || !isRowIncluded(row, edit)) return []
    const skills = edit.skills.map(value => {
      const read = readSkillField(value)
      return read.kind === 'value' ? read.value : null
    })
    return [
      {
        id: edit.servantId,
        lv: levelFieldValue('lv', edit.lv),
        npLv: levelFieldValue('npLv', edit.npLv),
        fouAtk: levelFieldValue('fouAtk', edit.fouAtk),
        ...(skills.some(value => value !== null) ? { skills } : {}),
      },
    ]
  })
