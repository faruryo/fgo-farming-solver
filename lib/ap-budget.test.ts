import { describe, it, expect } from 'vitest'
import { computeApPace, computeApBudget, computeFruitAp, QUARTZ_UNIT_YEN } from './ap-budget'

describe('computeApBudget', () => {
  it('需要0なら全て0', () => {
    const b = computeApBudget(0, 152, 5)
    expect(b.totalRestores).toBe(0)
    expect(b.goldenFruitUsed).toBe(0)
    expect(b.quartzCount).toBe(0)
    expect(b.yen).toBe(0)
  })

  it('所持果実0 → 全て聖晶石', () => {
    // needAp=300, maxAp=150 → 2全回復, 果実0 → 聖晶石2
    const b = computeApBudget(300, 150, 0)
    expect(b.totalRestores).toBe(2)
    expect(b.goldenFruitUsed).toBe(0)
    expect(b.quartzCount).toBe(2)
    expect(b.yen).toBe(Math.round(2 * QUARTZ_UNIT_YEN))
  })

  it('端数は切り上げ（全回復単位）', () => {
    // needAp=301, maxAp=150 → ceil(301/150)=3
    expect(computeApBudget(301, 150, 0).totalRestores).toBe(3)
  })

  it('果実が一部充当、残りを聖晶石', () => {
    // needAp=600, maxAp=150 → 4全回復, 果実1 → 聖晶石3
    const b = computeApBudget(600, 150, 1)
    expect(b.totalRestores).toBe(4)
    expect(b.goldenFruitUsed).toBe(1)
    expect(b.quartzCount).toBe(3)
  })

  it('果実が過剰なら聖晶石0（充当は必要数まで）', () => {
    const b = computeApBudget(300, 150, 10)
    expect(b.totalRestores).toBe(2)
    expect(b.goldenFruitUsed).toBe(2)
    expect(b.quartzCount).toBe(0)
    expect(b.yen).toBe(0)
  })

  it('過不足ちょうど（needAp が maxAp の倍数）', () => {
    const b = computeApBudget(450, 150, 0)
    expect(b.totalRestores).toBe(3)
    expect(b.quartzCount).toBe(3)
  })

  it('maxAp 不正値はクランプ', () => {
    expect(computeApBudget(100, 0, 0).maxAp).toBe(1)
    expect(computeApBudget(100, -10, 0).maxAp).toBe(1)
  })
})

describe('箱から出る果実 #353', () => {
  it('果実の種類ごとに回復量を換算し、果実以外は無視する', () => {
    // 黄金 145 + 白銀 72×2 + 赤銅 10×3 + 青銅 40×4。103（苗木）と素材は数えない。
    const counts = new Map([[100, 1], [101, 2], [102, 3], [104, 4], [103, 9], [6501, 9]])
    expect(computeFruitAp(counts, 145)).toBe(145 + 144 + 30 + 160)
  })
  it('箱の果実を必要APから先に引き、残りを黄金の果実と聖晶石に割り当てる', () => {
    // 1000 − 400 = 600 → ⌈600/144⌉ = 5 回。所持1個を使い、聖晶石4個。
    expect(computeApBudget(1000, 144, 1, 400)).toMatchObject({ needAp: 1000, boxFruitAp: 400, totalRestores: 5, goldenFruitUsed: 1, quartzCount: 4 })
  })
  it('果実が必要APを超えても負にならない', () => {
    expect(computeApBudget(300, 144, 2, 1000)).toMatchObject({ boxFruitAp: 300, totalRestores: 0, goldenFruitUsed: 0, quartzCount: 0, yen: 0 })
  })
  it('引数を省くと従来どおり', () => {
    expect(computeApBudget(1000, 144, 0)).toMatchObject({ boxFruitAp: 0, totalRestores: 7 })
  })
  it('1日あたりの AP はそのままで、回復回数だけ果実の分が減る', () => {
    // 10,080 − 果実 1,440 − 自然回復 2,880 = 5,760 → 40 回、1日 4 回。
    expect(computeApPace(10080, 144, 10 * 86400, 0, 1440)).toEqual({ daysLeft: 10, apPerDay: 1008, restoresPerDay: 4 })
  })
})

describe('computeApPace', () => {
  const DAY = 86400
  it('必要APを残り日数で割り、自然回復で足りない分を回復回数にする', () => {
    // 10日で 10,080 AP。自然回復 2,880 を引いた 7,200 を最大AP 144 で割ると 50 回、1日 5 回。
    expect(computeApPace(10080, 144, 10 * DAY, 0)).toEqual({ daysLeft: 10, apPerDay: 1008, restoresPerDay: 5 })
  })
  it('自然回復で足りるなら回復回数は 0', () => {
    expect(computeApPace(1000, 144, 10 * DAY, 0)?.restoresPerDay).toBe(0)
  })
  it('残りが1日未満なら、1日あたりは残り全部', () => {
    const pace = computeApPace(1000, 100, DAY / 2, 0)
    expect(pace?.apPerDay).toBe(1000)
    expect(pace?.restoresPerDay).toBeCloseTo(8.56)
  })
  it('会期が終わっている・必要APが無い・値が壊れているときは null', () => {
    expect(computeApPace(1000, 144, 100, 100)).toBeNull()
    expect(computeApPace(0, 144, DAY, 0)).toBeNull()
    expect(computeApPace(1000, 144, NaN, 0)).toBeNull()
  })
})
