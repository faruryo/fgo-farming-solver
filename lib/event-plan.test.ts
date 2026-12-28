/**
 * lib/event-plan.test.ts
 *
 * Task 14 — 単体テスト（vitest）。
 * mocks/events.json（イベント 80586、11 箱、農場ノード 5 本）を使用する。
 */

import { describe, it, expect } from 'vitest'
import type { EventPlannerEvent, EventShopItem } from './master-data/types'
import {
  calcBoxLayer,
  buildEventDrops,
  runEventSolver,
  reverseCalcBoxes,
  computeShortfall,
  computeRosterImpact,
  computeBoxFillRows,
  allocateSelectItems,
  planShopCurrencies,
  splitUnfarmable,
  lapPatternsByQuest,
  addBoxSupplyPerRun,
  lastPlannedBox,
  applyDropBonus,
  compareBonusCraftEssences,
  selectBonusCraftEssenceRow,
  bonusRaritySlots,
  type BonusCraftEssenceRow,
  type BonusRarityInput,
} from './event-plan'
import eventsJson from '../mocks/events.json'

// ─────────────────────────────────────────────────────────────────────────────
// テストフィクスチャ
// ─────────────────────────────────────────────────────────────────────────────

// mocks/events.json からイベント 80586 を取得
const mockEvent = (eventsJson as { events: EventPlannerEvent[] }).events[0]

/** 最終物資補給戦 Ⅲ（AP40、ドロップあり）*/
const nodeWithDrops = mockEvent.farmingNodes.find((n) => n.drops.length > 0)!

// ─────────────────────────────────────────────────────────────────────────────
// Task 9 — calcBoxLayer
// ─────────────────────────────────────────────────────────────────────────────

describe('calcBoxLayer', () => {
  it('0 箱: 通貨ゼロ、報酬ゼロ', () => {
    const result = calcBoxLayer(mockEvent, 0)
    expect(result.totalCurrencyNeeded).toBe(0)
    expect(result.remainingCurrency).toBe(0)
    expect(result.confirmedMaterials.size).toBe(0)
    expect(result.rareNonMaterials).toHaveLength(0)
  })

  it('1 箱: costPerBox=600、所持通貨差し引き', () => {
    const result = calcBoxLayer(mockEvent, 1, 200)
    expect(result.totalCurrencyNeeded).toBe(600)
    expect(result.remainingCurrency).toBe(400)
  })

  it('所持通貨が totalCurrencyNeeded を超えると remainingCurrency=0', () => {
    const result = calcBoxLayer(mockEvent, 1, 1000)
    expect(result.remainingCurrency).toBe(0)
  })

  it('11 箱: 総コスト = 600×11 = 6600', () => {
    const result = calcBoxLayer(mockEvent, 11)
    expect(result.totalCurrencyNeeded).toBe(6600)
    expect(result.remainingCurrency).toBe(6600)
  })

  it('確定素材が累積加算される（boxIndex 0-2 の 3 箱）', () => {
    // boxIndex 0 の contents に itemId=3(鎖の結晶) num=75 が含まれる
    const r3 = calcBoxLayer(mockEvent, 3)
    // 3 箱 × 75 = 225
    expect(r3.confirmedMaterials.get(3)).toBe(225)
  })

  it('boxIndex 6 の rareReward(servant) は rareNonMaterials に入り素材には含まれない', () => {
    // boxIndex 6: rareRewards=[{ itemId: 9570500, objType: "servant" }]
    const result = calcBoxLayer(mockEvent, 7) // 0〜6 の 7 箱
    expect(result.rareNonMaterials.some((r) => r.objType === 'servant')).toBe(true)
    // servant の itemId は confirmedMaterials に含まれない
    expect(result.confirmedMaterials.has(9570500)).toBe(false)
  })

  it('boxIndex 0 の rareReward(item) は素材として confirmedMaterials に入る', () => {
    // boxIndex 0: rareRewards=[{ itemId: 2000, objType: "item" }]
    const result = calcBoxLayer(mockEvent, 1)
    expect(result.confirmedMaterials.has(2000)).toBe(true)
    expect(result.confirmedMaterials.get(2000)).toBe(1)
    expect(result.rareNonMaterials.some((r) => r.itemId === 2000)).toBe(false)
  })

  it('unlimitedBoxes: 箱種類数(11)を超えた分は最終箱を繰り返す', () => {
    // mockEvent は unlimitedBoxes=true・11箱・各 costPerBox=600
    const result = calcBoxLayer(mockEvent, 15)
    // 15 箱ぶん回せる: 600 × 15 = 9000
    expect(result.totalCurrencyNeeded).toBe(9000)
  })

  it('limited(unlimitedBoxes=false): 箱種類数(11)で頭打ち', () => {
    const limited = { ...mockEvent, unlimitedBoxes: false }
    const result = calcBoxLayer(limited, 15)
    // 11 箱で打ち切り: 600 × 11 = 6600
    expect(result.totalCurrencyNeeded).toBe(6600)
  })

  it('openedBoxes: 既開封分はコストから除外し残り箱だけ計算', () => {
    // 目標30箱・既に10箱開封済み → 残り20箱ぶんだけ必要
    const result = calcBoxLayer(mockEvent, 30, 0, 10)
    expect(result.totalCurrencyNeeded).toBe(20 * 600) // 12000
    expect(result.boxesToOpen).toBe(20)
  })

  it('openedBoxes が目標以上なら必要通貨・残り箱は 0', () => {
    const result = calcBoxLayer(mockEvent, 5, 0, 8)
    expect(result.totalCurrencyNeeded).toBe(0)
    expect(result.boxesToOpen).toBe(0)
  })
})

describe('サーヴァント扱いの交換所の品目（kind=svt）', () => {
  // 9305420 は礼装とイベントアイテムで番号が同じ
  const svtItem: EventShopItem = {
    itemId: 9305420, kind: 'svt', qty: 1, costItemId: 94151101, costAmount: 50, limitNum: 2, name: '完璧なお正月',
  }
  const item: EventShopItem = {
    itemId: 9305420, qty: 1, costItemId: 94151101, costAmount: 10, limitNum: 10, name: 'お正月のアイテム',
  }

  it('名前の対応表はアイテムの名前のまま', () => {
    const event: EventPlannerEvent = { ...mockEvent, shop: [item, svtItem] }
    const { drops } = buildEventDrops(event, 0, new Map([[9305420, 1]]))
    expect(drops.items.find((i) => i.id === '9305420')?.name).toBe('お正月のアイテム')
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Task 11 — ソルバーアダプタ
// ─────────────────────────────────────────────────────────────────────────────

describe('buildEventDrops', () => {
  it('ドロップありノードのみ quests に含まれる', () => {
    const { drops } = buildEventDrops(mockEvent, 1000)
    // farmingNodes のうちドロップありは "最終物資補給戦 Ⅲ" だけ
    expect(drops.quests).toHaveLength(1)
    expect(drops.quests[0].name).toBe('最終物資補給戦 Ⅲ')
  })

  it('イベント通貨が items に含まれる（Atlas ID 文字列キー）', () => {
    const { drops } = buildEventDrops(mockEvent, 500)
    const currencyId = String(mockEvent.currency.id) // '94151101'
    expect(drops.items.some((i) => i.id === currencyId)).toBe(true)
  })

  it('params.items にイベント通貨需要が設定される', () => {
    const { params } = buildEventDrops(mockEvent, 1234)
    expect(params.items[String(mockEvent.currency.id)]).toBe(1234)
  })

  it('campaigns は空配列（恒常データと混合しない）', () => {
    const { drops } = buildEventDrops(mockEvent, 100)
    expect(drops.campaigns).toHaveLength(0)
  })

  it('通貨以外のアイテム名もイベントデータから解決される（item_ ハードコードしない）', () => {
    // contents の素材を直接需要に指定 → solver items に登場する
    const sample = mockEvent.lotteries[0].contents.find((c) => c.name)
    expect(sample).toBeDefined()
    const { drops } = buildEventDrops(mockEvent, 0, new Map([[sample!.itemId, 1]]))
    const item = drops.items.find((i) => i.id === String(sample!.itemId))
    expect(item).toBeDefined()
    expect(item!.name).toBe(sample!.name)
    expect(item!.name.startsWith('item_')).toBe(false)
  })

  it('ID は短縮 ID ではなく Atlas 数値 ID の文字列', () => {
    const { drops } = buildEventDrops(mockEvent, 100)
    // イベント通貨 ID = 94151101 → '94151101'（6桁以下の短縮 ID にはならない）
    const currencyItem = drops.items.find((i) => i.id === '94151101')
    expect(currencyItem).toBeDefined()
    // drop_rates も同じ ID 空間
    const currencyDrop = drops.drop_rates.find((dr) => dr.item_id === '94151101')
    expect(currencyDrop).toBeDefined()
    expect(currencyDrop!.drop_rate).toBeGreaterThan(40) // ≈44.85/周
  })

  it('同一ノード内の重複 (quest_id, item_id) を合算し、perRun <= 0 を除外して決定的な順序を保つ', () => {
    const dupEvent: EventPlannerEvent = {
      ...mockEvent,
      id: 99990,
      farmingNodes: [
        {
          questId: 1001,
          name: '重複ノード',
          ap: 40,
          drops: [
            { itemId: 9001, perRun: 29.9992 },
            { itemId: 9002, perRun: 5 },
            { itemId: 9001, perRun: 32 },
            { itemId: 9001, perRun: 0 },
            { itemId: 9001, perRun: -4 },
            { itemId: 9003, perRun: 0 },
            { itemId: 9004, perRun: -1 },
          ],
        },
      ],
    }

    const { drops } = buildEventDrops(dupEvent, 100)
    expect(drops.drop_rates).toEqual([
      { quest_id: '1001', item_id: '9001', drop_rate: 29.9992 + 32 },
      { quest_id: '1001', item_id: '9002', drop_rate: 5 },
    ])
  })

  it('Event 80429: 重複スロットのドロップ率をノードごとに合算し、一意な (quest_id, item_id) を出力する', () => {
    const event80429 = (eventsJson as { events: EventPlannerEvent[] }).events.find((e) => e.id === 80429)
    if (!event80429) throw new Error('Event 80429 not found in mocks/events.json')

    const { drops } = buildEventDrops(event80429, 600)

    // (quest_id, item_id) が一意であること
    const keys = drops.drop_rates.map((dr) => `${dr.quest_id}:${dr.item_id}`)
    expect(new Set(keys).size).toBe(keys.length)

    // 第三関門 急の関所・王者の道 (94083721) の通貨 94083605 は 29.9992 + 32 = 61.9992
    const currencyDrop = drops.drop_rates.find(
      (dr) => dr.quest_id === '94083721' && dr.item_id === '94083605',
    )
    expect(currencyDrop?.drop_rate).toBeCloseTo(29.9992 + 32, 10)
  })
})

describe('runEventSolver', () => {
  it('ドロップありノードを使ってソルバーが実行される（実装可能解）', () => {
    // 最終物資補給戦 Ⅲ: 通貨≈44.85/周。600 通貨（1 箱）には ceil(600/44.85)=14 周程度
    const { result, dropSource } = runEventSolver(mockEvent, 600)
    expect(dropSource).toBe('atlas')
    expect(result.total_lap).toBeGreaterThan(0)
    expect(result.total_ap).toBeGreaterThan(0)
    // 結果クエストは "最終物資補給戦 Ⅲ" のみ（唯一のドロップありノード）
    expect(result.quests).toHaveLength(1)
    expect(result.quests[0].id).toBe(String(nodeWithDrops.questId))
  })

  it('ドロップなしイベントは dropSource=none、空の result を返す', () => {
    const noDropEvent: EventPlannerEvent = {
      ...mockEvent,
      farmingNodes: mockEvent.farmingNodes.map((n) => ({ ...n, drops: [] })),
    }
    const { result, dropSource } = runEventSolver(noDropEvent, 100)
    expect(dropSource).toBe('none')
    // ドロップなし → ソルバーは実行不能（クエストなし） → total_lap=0
    expect(result.total_lap).toBe(0)
  })

  it('currencyDemand=0 はスキップされ total_lap=0', () => {
    const { result } = runEventSolver(mockEvent, 0)
    expect(result.total_lap).toBe(0)
  })

  it('lap モードでもソルバーが動く', () => {
    const { result } = runEventSolver(mockEvent, 600, new Map(), 'lap')
    expect(result.total_lap).toBeGreaterThan(0)
  })

  it('Event 80429: 重複ドロップ率を合算した値で最適周回数・獲得見込み・drop_rates が整合する', () => {
    const event80429 = (eventsJson as { events: EventPlannerEvent[] }).events.find((e) => e.id === 80429)
    if (!event80429) throw new Error('Event 80429 not found in mocks/events.json')
    const { result, dropSource } = runEventSolver(event80429, 600)
    expect(dropSource).toBe('atlas')
    // 王者の道 (94083721, AP40) は通貨 94083605 を 29.9992 + 32 = 61.9992/周 落とすため ceil(600 / 61.9992) = 10 周
    expect(result.quests).toHaveLength(1)
    expect(result.quests[0].id).toBe('94083721')
    expect(result.quests[0].lap).toBe(10)
    expect(result.total_lap).toBe(10)
    expect(result.total_ap).toBe(400)

    const currencyItem = result.items.find((i) => i.id === '94083605')
    expect(currencyItem?.count).toBe(Math.round((29.9992 + 32) * 10))
    expect(currencyItem?.count).toBeGreaterThanOrEqual(600)

    expect(result.drop_rates).toHaveLength(1)
    expect(result.drop_rates[0]).toMatchObject({
      quest_id: '94083721',
      item_id: '94083605',
    })
    expect(result.drop_rates[0].drop_rate).toBeCloseTo(29.9992 + 32, 10)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// Task 12 — reverseCalcBoxes
// ─────────────────────────────────────────────────────────────────────────────

describe('reverseCalcBoxes', () => {
  it('需要 0 なら minBoxes=0', () => {
    const { minBoxes } = reverseCalcBoxes(mockEvent, new Map())
    expect(minBoxes).toBe(0)
  })

  it('ボックス報酬だけで充足できる場合の最小箱数', () => {
    // itemId=3(鎖の結晶) は 1 箱あたり 75 個。150 個 = 2 箱
    const demand = new Map([[3, 150]])
    const { minBoxes, boxLayer } = reverseCalcBoxes(mockEvent, demand)
    expect(minBoxes).toBe(2)
    expect(boxLayer.confirmedMaterials.get(3)).toBeGreaterThanOrEqual(150)
  })

  it('全箱でも需要を満たせない場合は maxBoxes を返す', () => {
    // itemId=99999（存在しないアイテム）は報酬にも交換所にもない
    const demand = new Map([[99999, 1]])
    const { minBoxes, residualDemand } = reverseCalcBoxes(mockEvent, demand)
    expect(minBoxes).toBe(mockEvent.lotteries.length)
    expect(residualDemand.get(99999)).toBe(1) // 残需要として残る
  })

  it('unlimited: 箱種類数(11)を超える需要は最終箱の繰り返しで閉形式に求める', () => {
    // itemId=3 は全箱 75 個/箱。1000 個 = ceil(1000/75) = 14 箱（> 11）
    const { minBoxes, boxLayer, residualDemand } = reverseCalcBoxes(mockEvent, new Map([[3, 1000]]))
    expect(minBoxes).toBe(14)
    expect(residualDemand.size).toBe(0)
    expect(boxLayer.confirmedMaterials.get(3)).toBe(14 * 75)
  })

  it('unlimited: 最終箱に無い素材は箱数を伸ばさず残余需要に残し、満たせる素材だけで箱数を決める', () => {
    // 99999 はどの箱にも無い。種類数(11)以上には伸ばさず、全量が残余需要になる。
    const only = reverseCalcBoxes(mockEvent, new Map([[99999, 1]]))
    expect(only.minBoxes).toBe(mockEvent.lotteries.length)
    expect(only.residualDemand.get(99999)).toBe(1)

    // 最終箱に無い 7999（boxIndex 9 のみ）を 2 個: 1 個しか出ないので 1 個残り、itemId=3 の 14 箱は満たす
    const mixed = reverseCalcBoxes(mockEvent, new Map([[3, 1000], [7999, 2]]))
    expect(mixed.minBoxes).toBe(14)
    expect([...mixed.residualDemand]).toEqual([[7999, 1]])
  })

  it('openedBoxes: 開封済みの箱の報酬は数えず、minBoxes は開封数を含む総箱数', () => {
    // 5 箱開封済み: [5, n) の 75 個/箱で 1000 個 → 14 箱ぶん必要 → 総箱数 19
    const { minBoxes, boxLayer, residualDemand } = reverseCalcBoxes(mockEvent, new Map([[3, 1000]]), 0, 5)
    expect(minBoxes).toBe(19)
    expect(boxLayer.boxesToOpen).toBe(14)
    expect(residualDemand.size).toBe(0)

    // itemId=2000 は boxIndex 0〜4 の rareReward。5 箱開封済みなら残余需要になる
    const rare = reverseCalcBoxes(mockEvent, new Map([[2000, 1]]), 0, 5)
    expect(rare.residualDemand.get(2000)).toBe(1)
    expect(rare.minBoxes).toBe(11)
  })

  it('巨大な需要・開封済み箱数でも箱数ぶん回さずに答える', () => {
    // 75 個/箱で 1e15 個 → 箱数は 1e13 を超える。1 箱ずつ回す実装だと終わらない
    const huge = reverseCalcBoxes(mockEvent, new Map([[3, 1e15]]), 0, 0)
    expect(huge.minBoxes).toBe(11 + Math.ceil((1e15 - 75 * 11) / 75))
    expect(huge.residualDemand.size).toBe(0)
    expect(huge.boxLayer.confirmedMaterials.get(3)).toBeGreaterThanOrEqual(1e15)

    // 開封済みが 2^53 を超えても止まる（n++ が進まない値）
    const opened = reverseCalcBoxes(mockEvent, new Map([[99999, 1]]), 0, 1e16)
    expect(opened.minBoxes).toBe(1e16)
    expect(opened.residualDemand.get(99999)).toBe(1)

    // 有限でない需要は箱数を伸ばさず残余に残す
    const inf = reverseCalcBoxes(mockEvent, new Map([[3, Infinity]]), 0, 0)
    expect(inf.minBoxes).toBe(11)
    expect(inf.residualDemand.get(3)).toBe(Infinity)
  })

  it('openedBoxes が需要充足後でも minBoxes は開封数以上（需要 0 → 開封数）', () => {
    expect(reverseCalcBoxes(mockEvent, new Map(), 0, 7).minBoxes).toBe(7)
  })

  it('limited: 箱種類数で頭打ち。openedBoxes は報酬から除外される', () => {
    const limited: EventPlannerEvent = { ...mockEvent, unlimitedBoxes: false }
    const capped = reverseCalcBoxes(limited, new Map([[3, 1000]]))
    expect(capped.minBoxes).toBe(11)
    expect(capped.residualDemand.get(3)).toBe(1000 - 11 * 75)

    const opened = reverseCalcBoxes(limited, new Map([[3, 150]]), 0, 3)
    expect(opened.minBoxes).toBe(5) // [3, 5) の 2 箱 = 150
    expect(opened.residualDemand.size).toBe(0)
  })

  it('交換所の品目は充当に使わず、箱の確定報酬に無い分はすべて残余需要になる', () => {
    const shop2: EventPlannerEvent = {
      ...mockEvent,
      lotteries: mockEvent.lotteries.map((b) => ({
        ...b,
        contents: b.contents.filter((c) => c.itemId !== 98765),
        rareRewards: [],
      })),
      shop: [
        {
          itemId: 98765,
          qty: 1,
          costItemId: mockEvent.currency.id,
          costAmount: 50,
          limitNum: 5,
        },
      ],
    }
    const demand = new Map([[98765, 10]])
    const { minBoxes, boxLayer, residualDemand } = reverseCalcBoxes(shop2, demand)
    expect(minBoxes).toBe(shop2.lotteries.length)
    expect(residualDemand.get(98765)).toBe(10)
    // 交換の対価は必要イベント通貨に足さない。
    expect(boxLayer.totalCurrencyNeeded).toBe(
      shop2.lotteries.reduce((sum, b) => sum + b.costPerBox, 0),
    )
  })

  it('80549: 対価が箱の通貨と違う交換所の品目は、必要イベント通貨に足されない', () => {
    const indra = (eventsJson as { events: EventPlannerEvent[] }).events.find((e) => e.id === 80549)!
    const boxItems = new Set(
      indra.lotteries.flatMap((b) => [...b.contents, ...b.rareRewards].map((c) => c.itemId)),
    )
    const shopOnly = indra.shop.find((s) => s.kind !== 'svt' && !boxItems.has(s.itemId))!
    expect(shopOnly.costItemId).not.toBe(indra.currency.id)

    const withShopDemand = reverseCalcBoxes(indra, new Map([[shopOnly.itemId, shopOnly.qty]]))
    const boxesOnly = calcBoxLayer(indra, withShopDemand.minBoxes)
    expect(withShopDemand.boxLayer.remainingCurrency).toBe(boxesOnly.remainingCurrency)
    expect(withShopDemand.residualDemand.get(shopOnly.itemId)).toBe(shopOnly.qty)

    // 育成ロスターでも、交換所の品目で充当せず周回ドロップの需要に残す。
    const impact = computeRosterImpact({ shortfall: new Map([[shopOnly.itemId, 3]]) }, calcBoxLayer(indra, 5), indra)
    expect(impact.coverage.has(shopOnly.itemId)).toBe(false)
    expect(impact.solverDemand.get(shopOnly.itemId)).toBe(3)
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// computeShortfall / computeRosterImpact
// ─────────────────────────────────────────────────────────────────────────────

describe('computeShortfall', () => {
  it('実効不足のうち 1 以上の素材だけを返す', () => {
    const shortfall = computeShortfall({ shortfall: new Map([[6001, 7], [6002, 0]]) })
    expect([...shortfall]).toEqual([[6001, 7]])
  })
})

describe('computeRosterImpact', () => {
  it('ボックス報酬が不足を充当する（coverage 計算）', () => {
    // 5 箱: 6001 は 2個/箱 → 合計 10個。shortfall=10 → coverage=10
    const boxLayer = calcBoxLayer(mockEvent, 5, 0)
    const impact = computeRosterImpact({ shortfall: new Map([[6001, 10], [1, 100000]]) }, boxLayer, mockEvent)

    expect(impact.shortfall.get(6001)).toBe(10)
    expect(impact.coverage.get(6001)).toBe(10)
    expect(impact.residualShortfall.has(6001)).toBe(false)
  })

  it('coverageRate は総充当 / 総不足', () => {
    // 0 箱: ボックス報酬なし → coverage=0, coverageRate=0
    const impact = computeRosterImpact({ shortfall: new Map([[6001, 10]]) }, calcBoxLayer(mockEvent, 0), mockEvent)
    expect(impact.coverageRate).toBe(0)
  })

  it('不足ゼロなら coverageRate=1.0', () => {
    const impact = computeRosterImpact({ shortfall: new Map() }, calcBoxLayer(mockEvent, 0), mockEvent)
    expect(impact.shortfall.size).toBe(0)
    expect(impact.coverageRate).toBe(1.0)
  })

  it('交換所の品目（80586 の交換所）は充当に含めない', () => {
    const shopItemId = mockEvent.shop.find((s) => s.kind !== 'svt')!.itemId
    const lotteries = mockEvent.lotteries.map((b) => ({
      ...b,
      contents: b.contents.filter((c) => c.itemId !== shopItemId),
      rareRewards: b.rareRewards.filter((r) => r.itemId !== shopItemId),
    }))
    const impact = computeRosterImpact(
      { shortfall: new Map([[shopItemId, 4]]) },
      calcBoxLayer({ ...mockEvent, lotteries }, 11),
      mockEvent,
    )
    expect(impact.coverage.has(shopItemId)).toBe(false)
    expect(impact.residualShortfall.get(shopItemId)).toBe(4)
  })

  it('solverDemand は residualShortfall と同一オブジェクト', () => {
    const impact = computeRosterImpact({ shortfall: new Map([[6001, 10]]) }, calcBoxLayer(mockEvent, 0), mockEvent)
    expect(impact.solverDemand).toBe(impact.residualShortfall)
  })
})

describe('computeBoxFillRows', () => {
  // 箱 2 種。6001 は最終箱で 2 個/箱、6002 は最初の箱だけ 5 個、6003 は最終箱で 1 個/箱。
  const boxes = (unlimitedBoxes: boolean): EventPlannerEvent => ({
    ...mockEvent,
    unlimitedBoxes,
    lotteries: [
      { boxIndex: 0, costPerBox: 100, contents: [{ itemId: 6001, num: 1, name: 'a' }, { itemId: 6002, num: 5, name: 'b' }], rareRewards: [] },
      { boxIndex: 1, costPerBox: 100, contents: [{ itemId: 6001, num: 2, name: 'a' }, { itemId: 6003, num: 1, name: 'c' }], rareRewards: [] },
    ],
  })
  const fill = (event: EventPlannerEvent, shortfall: [number, number][], opened = 0, targetBoxes = 0) =>
    computeBoxFillRows(event, new Map(shortfall), opened, calcBoxLayer(event, targetBoxes, 0, opened))

  it('無制限箱では 不足 ÷ 1箱あたり から箱数が出て、少ない箱で埋まる順に並ぶ', () => {
    const { rows } = fill(boxes(true), [[6003, 10], [6001, 5]])
    // 6001: 1 箱目 1 + 以降 2/箱 → 3 箱で 5。6003: 1 箱目に無く 2 箱目以降 1/箱 → 11 箱。
    expect(rows.map(r => [r.atlasId, r.boxesToFill, r.perBox])).toEqual([[6001, 3, 2], [6003, 11, 1]])
  })

  it('どの箱にも無い不足素材は行にせず notInBoxCount に数える', () => {
    const { rows, notInBoxCount } = fill(boxes(true), [[6001, 2], [9999, 3], [8888, 1]])
    expect(rows.map(r => r.atlasId)).toEqual([6001])
    expect(notInBoxCount).toBe(2)
  })

  it('今の目標箱数でもらえる個数と解消済みを返す', () => {
    const { rows } = fill(boxes(true), [[6001, 3], [6003, 5]], 0, 2)
    expect(rows).toEqual([
      expect.objectContaining({ atlasId: 6001, gained: 3, filled: true }),
      expect.objectContaining({ atlasId: 6003, gained: 1, filled: false }),
    ])
  })

  it('有限箱で埋めきれないと boxesToFill は null で、最後に並ぶ', () => {
    // 6002 は最初の箱で 5 個。不足 9 は埋まらない。atlasId が小さい 6001 より後ろ。
    const { rows } = fill(boxes(false), [[6002, 9], [6003, 1], [6001, 3]])
    expect(rows.map(r => [r.atlasId, r.boxesToFill])).toEqual([[6001, 2], [6003, 2], [6002, null]])
  })

  it('繰り返す箱が無い（有限箱）とき、または最終箱に無い素材は perBox が null', () => {
    expect(fill(boxes(false), [[6001, 3]]).rows[0]?.perBox).toBeNull()
    // 6002 は最初の箱にしか無い。
    expect(fill(boxes(true), [[6002, 1]]).rows[0]?.perBox).toBeNull()
  })

  it('開封済み箱数があると、開封済みを含む総箱数で返す', () => {
    // 1 箱開封済み → 2 箱目から数える。6001 の不足 4 は 2 箱目(2)と以降(2/箱) → 総 3 箱。
    const { rows } = fill(boxes(true), [[6001, 4]], 1, 3)
    expect(rows[0]).toMatchObject({ boxesToFill: 3, gained: 4, filled: true })
  })
})

describe('交換券（選択式アイテム）の充当 #350', () => {
  const TICKET = 94000350
  const options = [6507, 6523, 6539].map((itemId) => ({ itemId, num: 1, name: `m${itemId}` }))
  // 1 種類の箱に券 2 枚と 6507 が 1 個。
  const box = {
    boxIndex: 0,
    costPerBox: 100,
    contents: [{ itemId: TICKET, num: 2, name: '券' }, { itemId: 6507, num: 1, name: 'm6507' }],
    rareRewards: [],
    selectItems: [{ itemId: TICKET, options }],
  }
  const ticketEvent: EventPlannerEvent = { ...mockEvent, unlimitedBoxes: true, lotteries: [box] }
  // 券だけの箱。
  const ticketOnly: EventPlannerEvent = { ...ticketEvent, lotteries: [{ ...box, contents: [box.contents[0]] }] }

  it('直接の報酬を引いた不足に、選択肢の並び順で割り当て、余った券は残す', () => {
    const result = allocateSelectItems(ticketEvent, new Map([[6507, 5], [6523, 2]]), new Map([[TICKET, 10], [6507, 3]]))
    expect(result.get(6507)).toBe(5)
    expect(result.get(6523)).toBe(2)
    expect(result.get(TICKET)).toBe(6)
  })

  it('券が足りないときは先の選択肢から埋める', () => {
    const result = allocateSelectItems(ticketEvent, new Map([[6507, 3], [6523, 3]]), new Map([[TICKET, 4]]))
    expect([result.get(6507), result.get(6523), result.get(TICKET)]).toEqual([3, 1, 0])
  })

  it('無制限箱では券込みで最小の箱数を返す', () => {
    // 40 + 12 + 18 = 70 枚。1 箱 2 枚なので 35 箱。
    const demand = new Map([[6507, 40], [6523, 12], [6539, 18]])
    const only = reverseCalcBoxes(ticketOnly, demand)
    expect(only.minBoxes).toBe(35)
    expect(only.residualDemand.size).toBe(0)
    // 6507 が直接 1 個/箱出ると、n 箱で (40 - n) + 30 ≤ 2n → 24 箱。
    expect(reverseCalcBoxes(ticketEvent, demand).minBoxes).toBe(24)
    // 開封済み 10 箱の分は数えないので総箱数は 10 + 35。
    expect(reverseCalcBoxes(ticketOnly, demand, 0, 10).minBoxes).toBe(45)
    // どの箱からも出ない素材は残余に残す。
    const mixed = reverseCalcBoxes(ticketOnly, new Map([...demand, [9999, 1]]))
    expect([mixed.minBoxes, [...mixed.residualDemand]]).toEqual([35, [[9999, 1]]])
  })

  it('巨大な需要でも止まる', () => {
    expect(reverseCalcBoxes(ticketOnly, new Map([[6507, 2e15]])).minBoxes).toBe(1e15)
    expect(reverseCalcBoxes(ticketOnly, new Map([[6507, 1e300]])).minBoxes).toBeGreaterThan(1e15)
    // 追加箱数が 2^52 を超えても二分探索が止まる（券の無い箱で 1 個/箱）。
    const plain: EventPlannerEvent = { ...ticketEvent, lotteries: [{ boxIndex: 0, costPerBox: 100, contents: [box.contents[1]], rareRewards: [] }] }
    expect(reverseCalcBoxes(plain, new Map([[6507, 4503599627370499]])).minBoxes).toBe(4503599627370499)
  })

  it('computeRosterImpact の残余は券の分だけ減る', () => {
    const impact = computeRosterImpact({ shortfall: new Map([[6523, 7]]) }, calcBoxLayer(ticketEvent, 2), ticketEvent)
    expect(impact.coverage.get(6523)).toBe(4)
    expect([...impact.solverDemand]).toEqual([[6523, 3]])
  })

  it('computeBoxFillRows は券で選べる不足素材をまとめ、行と箱に無い数には入れない', () => {
    const shortfall = new Map([[6507, 4], [6523, 2], [9999, 1]])
    const result = computeBoxFillRows(ticketEvent, shortfall, 0, calcBoxLayer(ticketEvent, 1))
    expect(result.rows).toEqual([])
    expect(result.notInBoxCount).toBe(1)
    expect(result.ticketGroups).toEqual([
      {
        ticketId: TICKET,
        perBox: 2,
        items: [{ atlasId: 6507, deficit: 4 }, { atlasId: 6523, deficit: 2 }],
        totalDeficit: 6,
        boxesToFill: 2,
        gained: 2,
        filled: false,
      },
    ])
    expect(computeBoxFillRows(ticketEvent, shortfall, 0, calcBoxLayer(ticketEvent, 2)).ticketGroups[0].filled).toBe(true)
    // 有限箱で埋まらないときは boxesToFill と perBox が null。
    const limited = { ...ticketEvent, unlimitedBoxes: false }
    expect(computeBoxFillRows(limited, shortfall, 0, calcBoxLayer(limited, 1)).ticketGroups[0]).toMatchObject({ boxesToFill: null, perBox: null })
    // 不足のある選択肢が無い券は出さない。
    expect(computeBoxFillRows(ticketEvent, new Map([[9999, 1]]), 0, calcBoxLayer(ticketEvent, 1)).ticketGroups).toEqual([])
  })
})

// ─────────────────────────────────────────────────────────────────────────────
// 交換所の通貨の周回計画
// ─────────────────────────────────────────────────────────────────────────────

describe('周回の1周あたりの供給（周回の効率）', () => {
  const node = (questId: number, ap: number, drops: { itemId: number; perRun: number }[]) => ({ questId, name: `q${questId}`, ap, drops })
  const event: EventPlannerEvent = {
    ...mockEvent,
    farmingNodes: [node(1, 40, [{ itemId: 6501, perRun: 2 }]), node(2, 20, [{ itemId: 6501, perRun: 8 }, { itemId: 6502, perRun: 4 }])],
  }

  it('通常ドロップに、足す分を周回数で割って加える', () => {
    const perRun = addBoxSupplyPerRun(new Map([[6501, 2]]), new Map([[6501, 50], [6502, 5]]), 10)
    expect([...perRun]).toEqual([[6501, 7], [6502, 0.5]])
  })

  it.each([0, -3, Infinity, NaN])('周回数が %s のときは足さず通常ドロップだけ', (runs) => {
    const perRun = addBoxSupplyPerRun(new Map([[6501, 2]]), new Map([[6501, 50]]), runs)
    expect([...perRun]).toEqual([[6501, 2]])
  })

  it('交換券の割り当て後の中身を渡すと、券で選んだ素材が1周あたりに入る', () => {
    const TICKET = 94000350
    const box = {
      boxIndex: 0,
      costPerBox: 100,
      contents: [{ itemId: TICKET, num: 20, name: '券' }],
      rareRewards: [],
      selectItems: [{ itemId: TICKET, options: [{ itemId: 6502, num: 1, name: 'm' }] }],
    }
    const ticketEvent: EventPlannerEvent = { ...event, unlimitedBoxes: true, lotteries: [box] }
    const supplied = allocateSelectItems(ticketEvent, new Map([[6502, 15]]), calcBoxLayer(ticketEvent, 1).confirmedMaterials)
    // 不足 15 に券 15 枚を割り当て、5 枚は券のまま残る。10 周で割ると 6502 は 1.5。
    const perRun = addBoxSupplyPerRun(new Map(), supplied, 10)
    expect(perRun.get(6502)).toBeCloseTo(1.5)
  })
})

describe('lapPatternsByQuest', () => {
  const currency = mockEvent.currency.id
  const event: EventPlannerEvent = {
    ...mockEvent,
    farmingNodes: [
      // 通貨が2行に分かれていても合計の 10 個で数える。
      { questId: 1, name: 'A', ap: 40, recommendLv: '90+', drops: [{ itemId: currency, perRun: 6 }, { itemId: currency, perRun: 4 }, { itemId: 6501, perRun: 2 }] },
      { questId: 2, name: 'B', ap: 20, drops: [{ itemId: currency, perRun: 25 }] },
      { questId: 3, name: '通貨なし', ap: 40, drops: [{ itemId: 6502, perRun: 1 }] },
      { questId: 4, name: 'ドロップなし', ap: 40, drops: [] },
      { questId: 5, name: 'AP なし', ap: 0, drops: [{ itemId: currency, perRun: 1 }] },
    ],
  }
  const box = new Map([[6501, 100]])

  it('箱の通貨が落ちて AP のあるクエストごとに、1周の通貨で開けられる箱の中身を足した1周の供給を作る', () => {
    const [a, b] = lapPatternsByQuest(event, box, 250)

    // 通貨が落ちないクエスト（3）、ドロップなし（4）、AP なし（5）は箱の周回ではないので除く。
    expect(lapPatternsByQuest(event, box, 250).map((p) => p.questId)).toEqual([1, 2])
    // A は 1周で箱の 10/250、B は 25/250。
    expect(a).toMatchObject({ name: 'A', recommendLv: '90+', supply: { ap: 40 } })
    expect([...a.supply.perRun]).toEqual([[currency, 10], [6501, 6]])
    expect(b).toMatchObject({ name: 'B', supply: { ap: 20 } })
    expect(b.recommendLv).toBeUndefined()
    expect(b.supply.perRun.get(6501)).toBeCloseTo(10)
  })

  it('箱の値段が 0 なら通常ドロップだけ', () => {
    const [a] = lapPatternsByQuest(event, box, 0)

    expect(a.supply.perRun.get(6501)).toBe(2)
  })

  // 2種類の箱。1箱目だけに 6501 が余分に入る。
  const lottery = (boxIndex: number, costPerBox: number, num: number) => ({
    boxIndex,
    costPerBox,
    contents: [{ itemId: 6501, num, name: 'm' }],
    rareRewards: [],
  })
  const twoBoxes: EventPlannerEvent = { ...event, unlimitedBoxes: true, lotteries: [lottery(0, 100, 900), lottery(1, 250, 100)] }

  it.each([
    [1, { box: 1, repeating: false }, 100, 900],
    [2, { box: 2, repeating: true }, 250, 100],
    [11, { box: 2, repeating: true }, 250, 100],
    // 2^53 を超える目標でも（n - 1 === n）、最終箱の1箱で数える。
    [1e20, { box: 2, repeating: true }, 250, 100],
  ])('目標 %s 箱では %o の1箱で数える', (target, basis, cost, num) => {
    expect(lastPlannedBox(twoBoxes, target)).toMatchObject({
      ...basis,
      layer: { totalCurrencyNeeded: cost, confirmedMaterials: new Map([[6501, num]]) },
    })
  })

  it('箱に上限があるときは箱種類数で頭打ちにし、くり返し扱いにしない', () => {
    const limited = { ...twoBoxes, unlimitedBoxes: false }

    expect(lastPlannedBox(limited, 9)).toMatchObject({ box: 2, repeating: false, layer: { totalCurrencyNeeded: 250 } })
  })

  it.each([0, -1, NaN])('目標が %s 箱なら数える箱は無い', (target) => {
    expect(lastPlannedBox(twoBoxes, target)).toBeUndefined()
  })

  it('最終箱のくり返しに入った後は、目標箱数を増やしても1周の供給が同じ', () => {
    const supplyFor = (target: number) => {
      const layer = lastPlannedBox(twoBoxes, target)?.layer
      return lapPatternsByQuest(twoBoxes, layer?.confirmedMaterials ?? new Map(), layer?.totalCurrencyNeeded ?? 0)
    }

    // 2 + 100 × 10 ÷ 250。
    expect(supplyFor(2)[0].supply.perRun.get(6501)).toBe(6)
    expect(supplyFor(30)).toEqual(supplyFor(2))
  })
})

describe('planShopCurrencies', () => {
  const A = 9001
  const B = 9002
  const C = 9003
  const D = 9004
  const shopEvent: EventPlannerEvent = {
    ...mockEvent,
    id: 99999,
    lotteries: [],
    shop: [],
    farmingNodes: [
      {
        questId: 1,
        name: '3種',
        ap: 40,
        drops: [
          { itemId: A, perRun: 10 },
          { itemId: B, perRun: 10 },
          { itemId: C, perRun: 10 },
        ],
      },
      { questId: 2, name: 'A', ap: 40, drops: [{ itemId: A, perRun: 15 }] },
      { questId: 3, name: 'B', ap: 40, drops: [{ itemId: B, perRun: 15 }] },
      { questId: 4, name: 'C', ap: 40, drops: [{ itemId: C, perRun: 15 }] },
    ],
  }
  const need = new Map([
    [A, 300],
    [B, 300],
    [C, 300],
  ])

  const planned = (event: EventPlannerEvent, demand: Map<number, number>) => {
    const plan = planShopCurrencies(event, demand)
    if (plan.status !== 'planned') throw new Error(`unexpected status ${plan.status}`)
    return plan
  }
  const plannedResult = (event: EventPlannerEvent, demand: Map<number, number>) => {
    const { result } = planned(event, demand)
    if (!result) throw new Error('no farming plan')
    return result
  }

  it('3種類の通貨の必要量を1つの LP で同時に満たす', () => {
    expect(planned(shopEvent, need).unfarmable).toEqual([])
    const result = plannedResult(shopEvent, need)
    for (const [id, qty] of need) {
      const got = result.items.find((i) => i.id === String(id))?.count ?? 0
      expect(got).toBeGreaterThanOrEqual(qty)
    }
    expect(result.quests.map((q) => q.id)).toEqual(['1'])
    expect(result.total_lap).toBe(30)
    expect(result.total_ap).toBe(1200)
  })

  it('通貨ごとに別々に解いて足すより合計 AP が小さい', () => {
    const joint = plannedResult(shopEvent, need).total_ap
    const separate = [...need].reduce(
      (acc, [id, qty]) => acc + plannedResult(shopEvent, new Map([[id, qty]])).total_ap,
      0,
    )
    expect(joint).toBeLessThan(separate)
  })

  it('必要量が無ければ計算しない', () => {
    expect(planShopCurrencies(shopEvent, new Map([[A, 0]]))).toEqual({ status: 'none' })
    expect(planShopCurrencies(shopEvent, new Map())).toEqual({ status: 'none' })
  })

  it('ドロップの統計が無いときは計算しない', () => {
    const noDrops: EventPlannerEvent = {
      ...shopEvent,
      farmingNodes: shopEvent.farmingNodes.map((n) => ({ ...n, drops: [] })),
    }
    expect(planShopCurrencies(noDrops, need)).toEqual({ status: 'no-drops' })
  })

  it('1種類がどのクエストにも落ちないときは分けて返し、残りの通貨で周回を出す', () => {
    const demand = new Map([[A, 150], [D, 100]])
    expect(planned(shopEvent, demand).unfarmable).toEqual([D])
    const result = plannedResult(shopEvent, demand)
    expect(result.items.map((i) => i.id)).toEqual([String(A)])
    expect(result.items[0]?.count).toBeGreaterThanOrEqual(150)
    expect(result.total_ap).toBe(400)
  })

  it('すべての通貨がどのクエストにも落ちないときは周回の内訳を出さない', () => {
    const plan = planned(shopEvent, new Map([[D, 100], [D + 1, 5]]))
    expect(plan.result).toBeNull()
    expect(plan.unfarmable).toEqual([D, D + 1])
  })

  it('同一クエストに同じ通貨のドロップが複数ある場合も合算したレートで周回計画を立てる', () => {
    const dupShopEvent: EventPlannerEvent = {
      ...shopEvent,
      farmingNodes: [
        {
          questId: 10,
          name: '重複通貨ノード',
          ap: 40,
          drops: [
            { itemId: A, perRun: 12 },
            { itemId: A, perRun: 18 },
          ],
        },
      ],
    }
    const result = plannedResult(dupShopEvent, new Map([[A, 300]]))
    // 12 + 18 = 30/周 → 10 周・400 AP
    expect(result.total_lap).toBe(10)
    expect(result.total_ap).toBe(400)
    expect(result.items.find((i) => i.id === String(A))?.count).toBe(300)
    expect(result.drop_rates).toHaveLength(1)
    expect(result.drop_rates[0].drop_rate).toBe(30)
  })

  it('Event 80429: 複数スロットの交換所通貨を合算して最小 AP 周回を求める', () => {
    const event80429 = (eventsJson as { events: EventPlannerEvent[] }).events.find((e) => e.id === 80429)
    if (!event80429) throw new Error('Event 80429 not found in mocks/events.json')
    // 94083601 (からくりプロテクター): 第三関門 急の関所・王者の道 (94083721, AP40) が
    // 25.521 + 10.5015 = 36.0225/周 で ceil(360 / 36.0225) = 10 周 = 400 AP
    // (94083716 は AP35・32.1615/周 で 12 周 = 420 AP のため整数 AP では 94083721 が最良)
    const result = plannedResult(event80429, new Map([[94083601, 360]]))
    expect(result.quests).toHaveLength(1)
    expect(result.quests[0].id).toBe('94083721')
    expect(result.quests[0].lap).toBe(10)
    expect(result.total_ap).toBe(400)
    expect(result.items.find((i) => i.id === '94083601')?.count).toBe(Math.round((25.521 + 10.5015) * 10))
    expect(result.drop_rates).toHaveLength(1)
    expect(result.drop_rates[0].drop_rate).toBeCloseTo(25.521 + 10.5015, 10)
  })
})

describe('splitUnfarmable', () => {
  it('skipped_items の通貨を見込み獲得量から外す', () => {
    const split = splitUnfarmable({
      params: { objective: 'ap', items: {}, quests: [] },
      quests: [],
      items: [
        { id: '1', category: '', name: 'a', count: 10 },
        { id: '2', category: '', name: 'b', count: 0 },
      ],
      drop_rates: [],
      total_lap: 1,
      total_ap: 40,
      skipped_items: ['2'],
    })
    expect(split.unfarmable).toEqual([2])
    expect(split.result?.items.map((i) => i.id)).toEqual(['1'])
  })
})

describe('applyDropBonus', () => {
  const A = 9001
  const B = 9002
  const bonusEvent: EventPlannerEvent = {
    ...mockEvent,
    id: 99998,
    lotteries: [],
    shop: [],
    farmingNodes: [
      {
        questId: 1,
        name: 'A×2',
        ap: 40,
        drops: [
          { itemId: A, perRun: 15, countPerRun: 5 },
          { itemId: A, perRun: 3, countPerRun: 1 },
          { itemId: B, perRun: 10, countPerRun: 2 },
        ],
      },
      { questId: 2, name: 'old', ap: 40, drops: [{ itemId: B, perRun: 8 }] },
    ],
  }
  const perRuns = (event: EventPlannerEvent) =>
    event.farmingNodes.map((n) => n.drops.map((d) => d.perRun))

  it('perRun + 回数 × N にし、同じクエストの同じ品目のドロップそれぞれに足す', () => {
    const { event, unapplied } = applyDropBonus(bonusEvent, new Map([[A, 2]]))
    expect(perRuns(event)).toEqual([[25, 5, 10], [8]])
    expect(unapplied).toEqual([])
  })

  it('回数を持たないドロップは素の値のままで、その品目を反映できなかった品目として返す', () => {
    const { event, unapplied } = applyDropBonus(bonusEvent, new Map([[A, 0], [B, 1]]))
    expect(perRuns(event)).toEqual([[15, 3, 12], [8]])
    expect(unapplied).toEqual([B])
  })

  it('ボーナスが0の品目は反映できなかった品目に入らない', () => {
    const { unapplied } = applyDropBonus(bonusEvent, new Map([[A, 1], [B, 0]]))
    expect(unapplied).toEqual([])
  })

  it('ボーナスが空か全部0なら入ったイベントをそのまま返し、周回の計算も同じになる', () => {
    const need = new Map([[A, 300], [B, 100]])
    for (const bonus of [new Map<number, number>(), new Map([[A, 0], [B, 0]])]) {
      const { event, unapplied } = applyDropBonus(bonusEvent, bonus)
      expect(event).toBe(bonusEvent)
      expect(unapplied).toEqual([])
      expect(planShopCurrencies(event, need)).toEqual(planShopCurrencies(bonusEvent, need))
    }
  })

  it('ボーナス込みの1周の獲得量で周回数を求める', () => {
    const single: EventPlannerEvent = {
      ...bonusEvent,
      farmingNodes: [{ questId: 1, name: 'A', ap: 40, drops: [{ itemId: A, perRun: 10, countPerRun: 5 }] }],
    }
    const plan = planShopCurrencies(applyDropBonus(single, new Map([[A, 2]])).event, new Map([[A, 300]]))
    if (plan.status !== 'planned' || !plan.result) throw new Error('no farming plan')
    expect(plan.result.quests.map((q) => q.lap)).toEqual([15])
    expect(plan.result.items.find((i) => i.id === String(A))?.count).toBeGreaterThanOrEqual(300)
  })
})

describe('compareBonusCraftEssences', () => {
  const GOLD = 9101
  const SILVER = 9102
  const BRONZE = 9103
  const MORI = 9104
  const goldEvent: EventPlannerEvent = {
    ...mockEvent,
    id: 99997,
    lotteries: [],
    shop: [],
    farmingNodes: [
      { questId: 1, name: '金', ap: 40, drops: [{ itemId: GOLD, perRun: 10, countPerRun: 5 }] },
    ],
  }
  const goldNeed = new Map([[GOLD, 300]])
  const star5 = (overrides: Partial<BonusRarityInput> = {}): BonusRarityInput => ({
    rarity: 5,
    itemId: GOLD,
    maxBonus: 2,
    baseBonus: 1,
    maxOwned: 0,
    baseOwned: 2,
    ...overrides,
  })
  const summary = (rows: BonusCraftEssenceRow[]) =>
    rows.map((r) => ({ total: r.total, counts: r.counts, laps: r.laps, ap: r.ap, apDrop: r.apDrop }))

  it('合計枚数ごとに周回数・AP・1枚少ない行からの AP の減りを並べ、組めない合計枚数の行は出さない', () => {
    const { rows, unfarmable } = compareBonusCraftEssences(goldEvent, goldNeed, new Map(), [star5()], 5)
    expect(unfarmable).toEqual([])
    expect(summary(rows)).toEqual([
      { total: 1, counts: { 3: 0, 4: 0, 5: 1 }, laps: 15, ap: 600, apDrop: undefined },
      { total: 2, counts: { 3: 0, 4: 0, 5: 2 }, laps: 12, ap: 480, apDrop: 120 },
      { total: 3, counts: { 3: 0, 4: 0, 5: 3 }, laps: 10, ap: 400, apDrop: 80 },
    ])
    expect(rows.map((r) => r.bonus.get(GOLD))).toEqual([2, 3, 4])
  })

  it('自分の礼装は凸を先に数える', () => {
    const { rows } = compareBonusCraftEssences(
      goldEvent,
      goldNeed,
      new Map(),
      [star5({ maxOwned: 1, baseOwned: 1 })],
      5,
    )
    const two = rows.find((r) => r.total === 2)
    expect(two?.bonus.get(GOLD)).toBe(4)
    expect(two?.laps).toBe(10)
  })

  it('フレンドの礼装なしなら合計 0 枚の行から始まり、対応のある通貨の +N を 0 で解く', () => {
    const { rows } = compareBonusCraftEssences(goldEvent, goldNeed, new Map(), [star5()], null)
    expect(rows[0]).toMatchObject({ total: 0, laps: 30, ap: 1200 })
    expect(rows[0].bonus.get(GOLD)).toBe(0)
    expect(rows.map((r) => r.total)).toEqual([0, 1, 2])
  })

  it('対応の無い品目には通貨ごとの +N を使い、対応のある通貨は行の編成から求める', () => {
    const event: EventPlannerEvent = {
      ...goldEvent,
      farmingNodes: [
        ...goldEvent.farmingNodes,
        { questId: 2, name: '盛り', ap: 20, drops: [{ itemId: MORI, perRun: 10, countPerRun: 5 }] },
      ],
    }
    const need = new Map([[GOLD, 300], [MORI, 250]])
    const { rows } = compareBonusCraftEssences(event, need, new Map([[MORI, 3], [GOLD, 99]]), [star5()], 5)
    // 盛りは 10 + 5 × 3 = 25 で 10 周（200 AP）、金は各行の編成の +N で解く。
    expect(summary(rows).map((r) => [r.total, r.laps, r.ap])).toEqual([
      [1, 25, 800],
      [2, 22, 680],
      [3, 20, 600],
    ])
    expect(rows.map((r) => [r.bonus.get(GOLD), r.bonus.get(MORI)])).toEqual([
      [2, 3],
      [3, 3],
      [4, 3],
    ])
  })

  it('同じ AP の組み合わせでは ☆5、次に ☆4 の少ないものを選ぶ', () => {
    const inputs: BonusRarityInput[] = [
      { rarity: 5, itemId: SILVER, maxBonus: 2, baseBonus: 1, maxOwned: 1, baseOwned: 1 },
      { rarity: 4, itemId: BRONZE, maxBonus: 2, baseBonus: 1, maxOwned: 1, baseOwned: 1 },
      { rarity: 3, itemId: GOLD, maxBonus: 2, baseBonus: 1, maxOwned: 0, baseOwned: 0 },
    ]
    const { rows } = compareBonusCraftEssences(goldEvent, goldNeed, new Map(), inputs, null)
    expect(rows.find((r) => r.total === 1)?.counts).toEqual({ 3: 0, 4: 1, 5: 0 })
    expect(rows.find((r) => r.total === 2)?.counts).toEqual({ 3: 0, 4: 2, 5: 0 })
  })

  it('同じ AP の組み合わせでは周回の少ないものを ☆ の枚数より先に見る', () => {
    const event: EventPlannerEvent = {
      ...goldEvent,
      farmingNodes: [
        { questId: 1, name: '金', ap: 40, drops: [{ itemId: GOLD, perRun: 10, countPerRun: 1 }] },
        { questId: 2, name: '銀', ap: 20, drops: [{ itemId: SILVER, perRun: 10, countPerRun: 1 }] },
      ],
    }
    const inputs: BonusRarityInput[] = [
      { rarity: 5, itemId: SILVER, maxBonus: 3, baseBonus: 3, maxOwned: 1, baseOwned: 0 },
      { rarity: 4, itemId: GOLD, maxBonus: 2, baseBonus: 2, maxOwned: 1, baseOwned: 0 },
    ]
    const need = new Map([[GOLD, 100], [SILVER, 100]])
    const { rows } = compareBonusCraftEssences(event, need, new Map(), inputs, null)
    // ☆5（銀 8 周）と ☆4（金 9 周）はどちらも 560 AP。周回の少ない ☆5 を選ぶ。
    expect(rows.find((r) => r.total === 1)).toMatchObject({ counts: { 3: 0, 4: 0, 5: 1 }, laps: 18, ap: 560 })
  })

  it('通貨の必要量が無い・ドロップの統計が無い・集められる通貨が無いときは行を返さない', () => {
    expect(compareBonusCraftEssences(goldEvent, new Map(), new Map(), [star5()], 5).rows).toEqual([])
    const noDrops: EventPlannerEvent = { ...goldEvent, farmingNodes: [{ questId: 1, name: 'x', ap: 40, drops: [] }] }
    expect(compareBonusCraftEssences(noDrops, goldNeed, new Map(), [star5()], 5).rows).toEqual([])
    const onlySilver = compareBonusCraftEssences(goldEvent, new Map([[SILVER, 100]]), new Map(), [star5()], 5)
    expect(onlySilver.rows).toEqual([])
    expect(onlySilver.unfarmable).toEqual([SILVER])
  })

  it('周回では集められない通貨があるときは、集められる通貨だけで各行を解き、その通貨を示す', () => {
    const { rows, unfarmable } = compareBonusCraftEssences(
      goldEvent,
      new Map([[GOLD, 300], [SILVER, 100]]),
      new Map(),
      [star5()],
      5,
    )
    expect(unfarmable).toEqual([SILVER])
    expect(summary(rows).map((r) => [r.total, r.laps, r.ap])).toEqual([
      [1, 15, 600],
      [2, 12, 480],
      [3, 10, 400],
    ])
  })

  it('☆ が3つ・所持が十分なら合計 6 枚までの行を返す', () => {
    const event: EventPlannerEvent = {
      ...goldEvent,
      farmingNodes: [
        {
          questId: 1,
          name: '3種',
          ap: 40,
          drops: [
            { itemId: GOLD, perRun: 10, countPerRun: 5 },
            { itemId: SILVER, perRun: 10, countPerRun: 5 },
            { itemId: BRONZE, perRun: 10, countPerRun: 5 },
          ],
        },
        { questId: 2, name: '金', ap: 40, drops: [{ itemId: GOLD, perRun: 15, countPerRun: 3 }] },
        { questId: 3, name: '銀', ap: 40, drops: [{ itemId: SILVER, perRun: 15, countPerRun: 3 }] },
      ],
    }
    const inputs: BonusRarityInput[] = [
      { rarity: 5, itemId: GOLD, maxBonus: 2, baseBonus: 1, maxOwned: 3, baseOwned: 3 },
      { rarity: 4, itemId: SILVER, maxBonus: 3, baseBonus: 2, maxOwned: 3, baseOwned: 3 },
      { rarity: 3, itemId: BRONZE, maxBonus: 4, baseBonus: 3, maxOwned: 3, baseOwned: 3 },
    ]
    const need = new Map([[GOLD, 600], [SILVER, 600], [BRONZE, 600]])
    const { rows } = compareBonusCraftEssences(event, need, new Map(), inputs, null)
    expect(rows.map((r) => r.total)).toEqual([0, 1, 2, 3, 4, 5, 6])
    for (const row of rows) {
      expect(row.counts[3] + row.counts[4] + row.counts[5]).toBe(row.total)
      expect(row.ap).toBeGreaterThan(0)
    }
  })

  it('同一クエストに同じ通貨のドロップが複数ある場合も、各スロットのボーナス加算後に合算して比較する', () => {
    const dupGoldEvent: EventPlannerEvent = {
      ...goldEvent,
      farmingNodes: [
        {
          questId: 1,
          name: '金×2スロット',
          ap: 40,
          drops: [
            { itemId: GOLD, perRun: 6, countPerRun: 3 },
            { itemId: GOLD, perRun: 4, countPerRun: 2 },
          ],
        },
      ],
    }
    // 素: 6 + 4 = 10、合計回数: 3 + 2 = 5 → goldEvent と完全に同じ結果になる
    const expected = compareBonusCraftEssences(goldEvent, goldNeed, new Map(), [star5()], 5)
    const actual = compareBonusCraftEssences(dupGoldEvent, goldNeed, new Map(), [star5()], 5)
    expect(summary(actual.rows)).toEqual(summary(expected.rows))
  })
})

describe('selectBonusCraftEssenceRow', () => {
  const row = (total: number, ap: number): BonusCraftEssenceRow => ({
    total,
    counts: { 3: 0, 4: 0, 5: total },
    laps: ap / 40,
    ap,
    bonus: new Map(),
  })
  const rows = [row(1, 600), row(2, 400), row(3, 400)]

  it('未選択なら AP が最も少ない行（同じ AP なら合計枚数の少ない行）', () => {
    expect(selectBonusCraftEssenceRow(rows, undefined)?.total).toBe(2)
  })

  it('選んだ合計枚数の行があればそれ', () => {
    expect(selectBonusCraftEssenceRow(rows, 1)?.total).toBe(1)
  })

  it('選んだ合計枚数の行が無くなっていれば AP が最も少ない行', () => {
    expect(selectBonusCraftEssenceRow(rows, 5)?.total).toBe(2)
  })

  it('行が無ければ undefined', () => {
    expect(selectBonusCraftEssenceRow([], undefined)).toBeUndefined()
  })
})

describe('bonusRaritySlots', () => {
  const row = { counts: { 5: 3, 4: 1, 3: 0 } as const }

  it('フレンドの1枠を除いた枚数を、凸の所持枚数まで凸、残りを無凸に分ける', () => {
    expect(bonusRaritySlots(row, 5, 1, 5)).toEqual({ max: 1, base: 1, friend: 1 })
  })

  it('フレンドの ☆ でなければ、すべて自分の枚数として分ける', () => {
    expect(bonusRaritySlots(row, 5, 1, 4)).toEqual({ max: 1, base: 2, friend: 0 })
    expect(bonusRaritySlots(row, 5, 1, null)).toEqual({ max: 1, base: 2, friend: 0 })
  })

  it('凸の所持枚数が使う枚数より多ければ、すべて凸にする', () => {
    expect(bonusRaritySlots(row, 4, 3, null)).toEqual({ max: 1, base: 0, friend: 0 })
  })

  it('フレンドの1枚だけの行は、凸・無凸とも 0', () => {
    expect(bonusRaritySlots({ counts: { 5: 1, 4: 0, 3: 0 } }, 5, 2, 5)).toEqual({ max: 0, base: 0, friend: 1 })
  })

  it('0 枚の ☆ はすべて 0', () => {
    expect(bonusRaritySlots(row, 3, 2, null)).toEqual({ max: 0, base: 0, friend: 0 })
  })
})
