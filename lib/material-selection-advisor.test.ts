import { describe, it, expect } from 'vitest'
import {
  continuousOptimalCost,
  priceCandidates,
  allocateAndMeasure,
  allocateGreedy,
  allocateTickets,
  rateTicketOptions,
  CandidateRef,
} from './material-selection-advisor'
import { Drops } from './get-drops'
import { Localized } from './get-local-items'
import { Item, Quest } from '../interfaces/fgodrop'

const item = (id: string, atlasId?: number): Localized<Item> => ({
  id,
  category: '銅素材',
  name: `item-${id}`,
  largeCategory: '強化素材',
  shortName: id,
  atlasId,
})

const quest = (id: string, ap: number): Quest => ({
  id,
  section: 'Daily',
  area: 'area',
  name: `quest-${id}`,
  ap,
})

const drops = (overrides: Partial<Drops> = {}): Drops => ({
  items: [],
  quests: [],
  drop_rates: [],
  campaigns: [],
  ...overrides,
})

// シナリオ: Q1 は a と b を 1.0/周 で落とす。a の唯一の供給源。
// need a=10, b=5 を周回最小化すると Q1×10 → a10/b10。b は a 集めのついでに揃う(余剰5)。
//   - a を 1 減らす → Q1×9 → 周回 9。a は拘束 → 1個あたり 1 周回削減。
//   - b を 1 減らす → 依然 Q1×10(a が拘束)→ 周回 10。b は非拘束 → 削減 0(byproduct)。
const scenario = () =>
  drops({
    items: [item('a', 1), item('b', 2)],
    quests: [quest('Q1', 20)],
    drop_rates: [
      { quest_id: 'Q1', item_id: 'a', drop_rate: 1.0 },
      { quest_id: 'Q1', item_id: 'b', drop_rate: 1.0 },
    ],
  })

const QIDS = ['Q1']

describe('continuousOptimalCost', () => {
  it('周回モードは総周回数(連続解)を返す', () => {
    const d = scenario()
    expect(continuousOptimalCost(d, { a: 10, b: 5 }, QIDS, 'turn')).toBeCloseTo(10)
    expect(continuousOptimalCost(d, { a: 9, b: 5 }, QIDS, 'turn')).toBeCloseTo(9)
  })

  it('AP モードは総AP(連続解)を返す', () => {
    const d = scenario()
    expect(continuousOptimalCost(d, { a: 10, b: 5 }, QIDS, 'ap')).toBeCloseTo(200)
  })

  it('need が空なら 0', () => {
    expect(continuousOptimalCost(scenario(), {}, QIDS, 'turn')).toBe(0)
  })

  it('ドロップデータの無いアイテムは制約から除外する', () => {
    // b のみ need かつ b にドロップ無し → 制約が無くなり 0(infeasible にしない)。
    const d = drops({
      items: [item('a', 1)],
      quests: [quest('Q1', 20)],
      drop_rates: [{ quest_id: 'Q1', item_id: 'a', drop_rate: 1.0 }],
    })
    expect(continuousOptimalCost(d, { z: 5 }, QIDS, 'turn')).toBe(0)
  })

  it('単一制約の高速経路が周回モード・APモード・AP0クエストで厳密解を返す', () => {
    const d = drops({
      items: [item('a', 1)],
      quests: [quest('Q1', 20), quest('Q2', 10), quest('Q3', 40)],
      drop_rates: [
        { quest_id: 'Q1', item_id: 'a', drop_rate: 0.5 },
        { quest_id: 'Q2', item_id: 'a', drop_rate: 0.2 },
        { quest_id: 'Q3', item_id: 'a', drop_rate: 0.8 },
      ],
    })
    expect(
      continuousOptimalCost(d, { a: 10 }, ['Q1', 'Q2', 'Q3'], 'turn'),
    ).toBeCloseTo(12.5)
    expect(
      continuousOptimalCost(d, { a: 10 }, ['Q1', 'Q2', 'Q3'], 'ap'),
    ).toBeCloseTo(400)

    const zeroApDrops = drops({
      items: [item('a', 1)],
      quests: [quest('Q0', 0), quest('Q1', 20)],
      drop_rates: [
        { quest_id: 'Q0', item_id: 'a', drop_rate: 0.25 },
        { quest_id: 'Q1', item_id: 'a', drop_rate: 1.0 },
      ],
    })
    expect(
      continuousOptimalCost(zeroApDrops, { a: 4 }, ['Q0', 'Q1'], 'ap'),
    ).toBe(0)
    expect(
      continuousOptimalCost(zeroApDrops, { a: 4 }, ['Q0', 'Q1'], 'turn'),
    ).toBeCloseTo(4)
  })

  it('許可クエストに正のドロップ率が無い場合は単一制約・複数制約とも Infinity を返す', () => {
    const d = drops({
      items: [item('a', 1), item('b', 2)],
      quests: [quest('Q1', 20), quest('Q2', 20)],
      drop_rates: [
        { quest_id: 'Q1', item_id: 'a', drop_rate: 1.0 },
        { quest_id: 'Q1', item_id: 'b', drop_rate: 0 },
        { quest_id: 'Q2', item_id: 'b', drop_rate: 0.5 },
      ],
    })
    expect(continuousOptimalCost(d, { b: 3 }, ['Q1'], 'turn')).toBe(Infinity)
    expect(continuousOptimalCost(d, { b: 3 }, ['Q1'], 'ap')).toBe(Infinity)
    expect(continuousOptimalCost(d, { a: 5, b: 3 }, ['Q1'], 'turn')).toBe(
      Infinity,
    )
    expect(continuousOptimalCost(d, { a: 5 }, [], 'turn')).toBe(Infinity)
  })

  it('新しい Drops オブジェクトでクエストAPやドロップ率が更新された場合はキャッシュを再利用しない', () => {
    const sharedRates = [{ quest_id: 'Q1', item_id: 'a', drop_rate: 0.5 }]
    const d1 = drops({
      items: [item('a', 1)],
      quests: [quest('Q1', 20)],
      drop_rates: sharedRates,
    })
    const d2 = drops({
      items: [item('a', 1)],
      quests: [quest('Q1', 10)],
      drop_rates: sharedRates,
    })
    const d3 = drops({
      items: [item('a', 1)],
      quests: [quest('Q1', 20)],
      drop_rates: [{ quest_id: 'Q1', item_id: 'a', drop_rate: 1.0 }],
    })
    expect(continuousOptimalCost(d1, { a: 2 }, ['Q1'], 'ap')).toBeCloseTo(80)
    expect(continuousOptimalCost(d2, { a: 2 }, ['Q1'], 'ap')).toBeCloseTo(40)
    expect(continuousOptimalCost(d3, { a: 2 }, ['Q1'], 'ap')).toBeCloseTo(40)
    expect(continuousOptimalCost(d3, { a: 2 }, ['Q1'], 'turn')).toBeCloseTo(2)
  })
})

describe('priceCandidates (限界削減量 = シャドウプライス)', () => {
  it('拘束素材は正、ついで充足の素材は 0 と評価する', () => {
    const d = scenario()
    const candidates: CandidateRef[] = [
      { id: '1', shortId: 'a', deficiency: 10 },
      { id: '2', shortId: 'b', deficiency: 5 },
    ]
    const pricing = priceCandidates(d, { a: 10, b: 5 }, candidates, 'turn', QIDS)
    expect(pricing.baseline).toBeCloseTo(10)
    expect(pricing.valueByShortId['a']).toBeCloseTo(1) // 拘束 → 1周回/個
    expect(pricing.valueByShortId['b']).toBeCloseTo(0) // 非拘束(ついで)→ 0
  })

  it('ドロップデータが無い素材は hasDropData=false・価値0', () => {
    const d = scenario()
    const candidates: CandidateRef[] = [{ id: '9', shortId: 'qp', deficiency: 3 }]
    const pricing = priceCandidates(d, { a: 10, b: 5, qp: 3 }, candidates, 'turn', QIDS)
    expect(pricing.hasDropData['qp']).toBe(false)
    expect(pricing.valueByShortId['qp']).toBe(0)
  })
})

describe('allocateAndMeasure', () => {
  const d = scenario()
  const candidates: CandidateRef[] = [
    { id: '1', shortId: 'a', deficiency: 10 },
    { id: '2', shortId: 'b', deficiency: 5 },
  ]
  const fullNeed = { a: 10, b: 5 }

  it('ついで充足の素材を避け、拘束素材へ配分する', () => {
    const pricing = priceCandidates(d, fullNeed, candidates, 'turn', QIDS)
    const res = allocateAndMeasure(d, fullNeed, candidates, pricing, 3, 'turn', QIDS)
    const a = res.allocations.find(x => x.shortId === 'a')!
    const b = res.allocations.find(x => x.shortId === 'b')!
    expect(a.allocated).toBe(3) // 拘束 a に 3 個
    expect(b.allocated).toBe(0) // byproduct b には 0
    expect(b.byproduct).toBe(true)
    // 厳密な合算削減: baseline 10 − optimal(a=7,b=5)=7 → 3 周回。
    expect(res.totalSaved).toBeCloseTo(3)
  })

  it('byproduct のみを候補にすると配分 0・削減 0', () => {
    const onlyB: CandidateRef[] = [{ id: '2', shortId: 'b', deficiency: 5 }]
    const pricing = priceCandidates(d, fullNeed, onlyB, 'turn', QIDS)
    const res = allocateAndMeasure(d, fullNeed, onlyB, pricing, 5, 'turn', QIDS)
    expect(res.totalAllocated).toBe(0)
    expect(res.totalSaved).toBe(0)
    expect(res.allocations[0].byproduct).toBe(true)
  })
})

describe('allocateGreedy', () => {
  it('コストが高い素材から不足分を上限に割り当てる', () => {
    const result = allocateGreedy(
      [
        { id: 'cheap', deficiency: 10, cost: 30 },
        { id: 'expensive', deficiency: 5, cost: 100 },
      ],
      8,
    )
    const expensive = result.allocations.find(a => a.id === 'expensive')!
    const cheap = result.allocations.find(a => a.id === 'cheap')!
    expect(expensive.allocated).toBe(5)
    expect(cheap.allocated).toBe(3)
    expect(result.totalAllocated).toBe(8)
    expect(result.totalSaved).toBeCloseTo(5 * 100 + 3 * 30)
    expect(result.leftover).toBe(0)
  })

  it('総数が不足合計を上回ると余りが leftover になる', () => {
    const result = allocateGreedy([{ id: 'a', deficiency: 3, cost: 50 }], 10)
    expect(result.allocations[0].allocated).toBe(3)
    expect(result.leftover).toBe(7)
  })

  it('コスト0/null は割り当て対象外', () => {
    const result = allocateGreedy(
      [
        { id: 'zero', deficiency: 5, cost: 0 },
        { id: 'ok', deficiency: 5, cost: 20 },
      ],
      4,
    )
    expect(result.allocations.find(a => a.id === 'zero')!.allocated).toBe(0)
    expect(result.allocations.find(a => a.id === 'ok')!.allocated).toBe(4)
  })

  it('総数は0以上の整数にクランプされる', () => {
    expect(allocateGreedy([{ id: 'a', deficiency: 5, cost: 10 }], -3).totalAllocated).toBe(0)
    expect(allocateGreedy([{ id: 'a', deficiency: 5, cost: 10 }], 2.9).totalAllocated).toBe(2)
  })
})

// Q1 は a だけ、Q2 は b だけ、Q3 は c と d を落とす。c を集めるついでに d が揃う。
// AP モードで1個あたり a=40, b=20, c=10。
const ticketScenario = () =>
  drops({
    items: ['a', 'b', 'c', 'd', 'qp'].map((id, i) => item(id, i + 1)),
    quests: [quest('Q1', 20), quest('Q2', 20), quest('Q3', 10)],
    drop_rates: [
      { quest_id: 'Q1', item_id: 'a', drop_rate: 0.5 },
      { quest_id: 'Q2', item_id: 'b', drop_rate: 1 },
      { quest_id: 'Q3', item_id: 'c', drop_rate: 1 },
      { quest_id: 'Q3', item_id: 'd', drop_rate: 1 },
    ],
  })
const TICKET_QIDS = ['Q1', 'Q2', 'Q3']

describe('allocateTickets', () => {
  const allocate = (
    need: Record<string, number>,
    tickets: { count: number; shortIds: string[] }[],
    mode: 'ap' | 'turn' = 'ap',
    d = ticketScenario(),
    questIds = TICKET_QIDS,
  ) =>
    allocateTickets(d, need, tickets.map((t, i) => ({ id: String(i), ...t })), mode, questIds)
      .map((counts) => Object.fromEntries(counts))

  it('減る量の多い素材から、不足数まで割り当てる', () => {
    expect(allocate({ a: 3, b: 10 }, [{ count: 8, shortIds: ['b', 'a'] }])).toEqual([{ a: 3, b: 5 }])
  })

  it('不足が無い素材・ついでに揃う素材・フリクエで落ちない素材には割り当てない', () => {
    expect(allocate({ c: 5, d: 3, qp: 9 }, [{ count: 2, shortIds: ['a', 'c', 'd', 'qp'] }])).toEqual([{ c: 2 }])
    expect(allocate({ qp: 9 }, [{ count: 20, shortIds: ['qp'] }])).toEqual([{}])
  })

  it('ついでに揃う素材も、元の素材を券で揃えて周回が要るようになる分は割り当てる', () => {
    expect(allocate({ c: 5, d: 3 }, [{ count: 20, shortIds: ['c', 'd'] }])).toEqual([{ c: 5, d: 3 }])
    expect(allocate({ c: 5, d: 3 }, [{ count: 20, shortIds: ['d'] }])).toEqual([{}])
  })

  it('同じ素材を選べる券は、合わせて不足数までを前（期限の近い）の券から使う', () => {
    expect(allocate({ a: 3 }, [{ count: 5, shortIds: ['a'] }, { count: 5, shortIds: ['a'] }])).toEqual([{ a: 3 }, {}])
    expect(allocate({ a: 7 }, [{ count: 5, shortIds: ['a'] }, { count: 5, shortIds: ['a'] }])).toEqual([{ a: 5 }, { a: 2 }])
  })

  it('券ごとに見ると a が得でも、全体で減るように振り分ける', () => {
    // 前の券は a と b、後ろの券は a だけを選べる。前の券を b に回すと両方使い切れる
    expect(allocate({ a: 5, b: 5 }, [{ count: 5, shortIds: ['a', 'b'] }, { count: 5, shortIds: ['a'] }])).toEqual([
      { b: 5 },
      { a: 5 },
    ])
  })

  it('券が無い・0枚のときは何も割り当てない', () => {
    expect(allocate({ a: 3 }, [])).toEqual([])
    expect(allocate({ a: 3 }, [{ count: 0, shortIds: ['a'] }])).toEqual([{}])
  })

  it('AP と周回数で、減る量の多いほうが変わる', () => {
    // x は 40AP で1周に1個、y は 10AP で2周に1個
    const d = drops({
      items: [item('x', 1), item('y', 2)],
      quests: [quest('X', 40), quest('Y', 10)],
      drop_rates: [
        { quest_id: 'X', item_id: 'x', drop_rate: 1 },
        { quest_id: 'Y', item_id: 'y', drop_rate: 0.5 },
      ],
    })
    const tickets = [{ count: 3, shortIds: ['x', 'y'] }]
    expect(allocate({ x: 5, y: 5 }, tickets, 'ap', d, ['X', 'Y'])).toEqual([{ x: 3 }])
    expect(allocate({ x: 5, y: 5 }, tickets, 'turn', d, ['X', 'Y'])).toEqual([{ y: 3 }])
  })

  it('解が小数のときは、減る素材だけを切り上げ、余りは割り当てない', () => {
    // 1周で a が1個、b が2個落ちる。不足 a5・b5 の解は a=2.666…, b=0.333…（a を3個にすると2.5周）
    // 不足 a5・b6 の解は a=2.333…, b=0.666…（a を2個にすると3周。3枚目はどちらに使っても3周のまま）
    const d = drops({
      items: [item('a', 1), item('b', 2)],
      quests: [quest('Q', 10)],
      drop_rates: [
        { quest_id: 'Q', item_id: 'a', drop_rate: 1 },
        { quest_id: 'Q', item_id: 'b', drop_rate: 2 },
      ],
    })
    const tickets = [{ count: 3, shortIds: ['a', 'b'] }]
    expect(allocate({ a: 5, b: 5 }, tickets, 'ap', d, ['Q'])).toEqual([{ a: 3 }])
    expect(allocate({ a: 5, b: 6 }, tickets, 'ap', d, ['Q'])).toEqual([{ a: 2 }])
  })

  it('1個もらっても減らないなら割り当てず、空いた券は減る素材に回す', () => {
    // a と b は同じ周回で1個ずつ落ちるので、片方だけ1個減らしても周回は同じ
    const d = drops({
      items: [item('a', 1), item('b', 2), item('c', 3)],
      quests: [quest('Q', 20), quest('R', 5)],
      drop_rates: [
        { quest_id: 'Q', item_id: 'a', drop_rate: 1 },
        { quest_id: 'Q', item_id: 'b', drop_rate: 1 },
        { quest_id: 'R', item_id: 'c', drop_rate: 1 },
      ],
    })
    const run = (need: Record<string, number>, count: number, shortIds: string[]) =>
      allocate(need, [{ count, shortIds }], 'ap', d, ['Q', 'R'])
    expect(run({ a: 1, b: 1 }, 1, ['a', 'b'])).toEqual([{}])
    expect(run({ a: 5, b: 5 }, 2, ['a', 'b'])).toEqual([{ a: 1, b: 1 }])
    expect(run({ a: 5, b: 5 }, 3, ['a', 'b'])).toEqual([{ a: 1, b: 1 }])
    expect(run({ a: 5, b: 5, c: 2 }, 3, ['a', 'b', 'c'])).toEqual([{ a: 1, b: 1, c: 1 }])
  })

  it('券に戻した素材が後の割り当てでまた効くようになったら、余った券で割り当てる', () => {
    const d = drops({
      items: [item('a', 1), item('b', 2), item('c', 3)],
      quests: [quest('Q', 20), quest('R', 10)],
      drop_rates: [
        { quest_id: 'Q', item_id: 'a', drop_rate: 1 },
        { quest_id: 'Q', item_id: 'b', drop_rate: 1 },
        { quest_id: 'Q', item_id: 'c', drop_rate: 0.25 },
        { quest_id: 'R', item_id: 'a', drop_rate: 1 },
      ],
    })
    const need = { a: 3, b: 4, c: 2 }
    // c を2個もらって初めて、b をもらうたびに Q を1周減らせる
    const [counts] = allocate(need, [{ count: 4, shortIds: ['a', 'b', 'c'] }], 'ap', d, ['Q', 'R'])
    expect(counts).toEqual({ b: 2, c: 2 })
  })

  it('乱数の不足数で、上限を守り、どのおすすめも周回を減らし、余った券を1枚足しても減らない', () => {
    let seed = 7
    const random = () => {
      seed = (seed * 48271) % 2147483647
      return seed / 2147483647
    }
    const ids = ['a', 'b', 'c', 'd', 'e', 'f']
    const questIds = ['1', '2', '3', '4', '5', '6', '7']
    for (let round = 0; round < 60; round++) {
      const d = drops({
        items: ids.map((id, i) => item(id, i + 1)),
        quests: questIds.map((id) => quest(id, 5 + Math.floor(random() * 30))),
        drop_rates: questIds.flatMap((quest_id) =>
          ids.filter(() => random() < 0.5).map((item_id) => ({ quest_id, item_id, drop_rate: 0.1 + random() })),
        ),
      })
      const droppable = new Set(d.drop_rates.map(({ item_id }) => item_id))
      const need = new Map(ids.map((id) => [id, Math.floor(random() * 12)]))
      const tickets = [0, 1, 2].map((i) => ({
        id: String(i),
        count: Math.floor(random() * 15),
        shortIds: ids.filter(() => random() < 0.6),
      }))
      const result = allocateTickets(d, Object.fromEntries(need), tickets, 'ap', questIds)

      const residual = new Map(need)
      const rest = (id: string) => residual.get(id) ?? 0
      const costWith = (id: string, count: number) =>
        continuousOptimalCost(d, Object.fromEntries(new Map(residual).set(id, count)), questIds, 'ap')
      const used = result.map((counts) => [...counts.values()].reduce((x, y) => x + y, 0))
      tickets.forEach(({ count, shortIds }, i) => {
        expect(used.at(i)).toBeLessThanOrEqual(count)
        for (const [id, n] of result.at(i) ?? []) {
          expect(Number.isInteger(n) && n > 0).toBe(true)
          expect(shortIds).toContain(id)
          residual.set(id, rest(id) - n)
        }
      })
      expect(Math.min(...residual.values())).toBeGreaterThanOrEqual(0)

      const cost = continuousOptimalCost(d, Object.fromEntries(residual), questIds, 'ap')
      for (const id of new Set(result.flatMap((counts) => [...counts.keys()]))) {
        // 1個でも返すと周回が増える = おすすめの全部に意味がある
        expect(costWith(id, rest(id) + 1) - cost).toBeGreaterThan(1e-6)
      }
      const leftover = tickets.filter(({ count }, i) => used.at(i) !== count)
      for (const id of new Set(leftover.flatMap(({ shortIds }) => shortIds))) {
        if (droppable.has(id) && rest(id) > 0) expect(cost - costWith(id, rest(id) - 1)).toBeLessThan(1e-3)
      }
    }
  })
})

describe('rateTicketOptions', () => {
  const rate = (need: Record<string, number>, ids: string[], mode: 'ap' | 'turn' = 'ap') =>
    rateTicketOptions(
      ticketScenario(),
      need,
      ids.map((id) => ({ id: `atlas-${id}`, shortId: id, deficiency: Number(Reflect.get(need, id) ?? 0) })),
      mode,
      TICKET_QIDS,
    )

  it('減る量の多い順に並べ、同じなら自力のコストの大きい順、落ちない素材は最後にする', () => {
    const options = rate({ b: 2, c: 5, d: 3, qp: 9 }, ['qp', 'd', 'a', 'c', 'b'])
    expect(options.map(({ shortId, value, selfCost }) => [shortId, value, selfCost])).toEqual([
      ['b', expect.closeTo(20), 20],
      ['c', expect.closeTo(10), 10],
      ['a', 0, 40],
      ['d', 0, 10],
      ['qp', 0, null],
    ])
  })

  it('何も不足していなければ、自力のコストの大きい順にする', () => {
    expect(rate({}, ['c', 'a', 'b']).map(({ shortId }) => shortId)).toEqual(['a', 'b', 'c'])
    expect(rate({}, ['c', 'a', 'b'], 'turn').map(({ selfCost }) => selfCost)).toEqual([2, 1, 1])
  })
})
