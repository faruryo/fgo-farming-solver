import solver from 'javascript-lp-solver'
import { Drops } from './get-drops'

// 素材選択アドバイザーの最適化ロジック(純粋関数群)。
//
// 「複数候補からN個もらえる(配布・交換券)」状況で、各候補を交換でもらうことが
// 実際に周回数(または AP)をどれだけ減らすかを評価し、最も削減が大きくなる配分を
// 貪欲法で求める。
//
// 重要: 各候補の価値は「単独で最効率クエストを回すコスト」ではなく、ユーザーの
// 全不足を周回ソルバー(LP)で最適に回したときの『限界削減量(シャドウプライス)』で
// 評価する。これにより、他素材集めのついでに恒常ドロップする素材(=非拘束制約)は
// 交換でもらっても周回が減らないため、正しく価値 0 と判定される。
// farming ソルバーの 'lap' 目的(=総周回数最小化)と完全に整合する。

export type DenominatorMode = 'ap' | 'turn'

type QuestDropEntry = {
  questId: string
  dropRate: number
}

type DropsIndex = {
  itemsWithDropData: Set<string>
  questApById: Map<string, number>
  dropsByItem: Map<string, QuestDropEntry[]>
}

const dropsIndexCache = new WeakMap<Drops, DropsIndex>()

const getDropsIndex = (drops: Drops): DropsIndex => {
  const cached = dropsIndexCache.get(drops)
  if (cached) return cached

  const itemsWithDropData = new Set<string>()
  const questApById = new Map<string, number>()
  for (const q of drops.quests) {
    questApById.set(q.id, q.ap)
  }

  const ratesByItemAndQuest = new Map<string, Map<string, number>>()
  for (const dr of drops.drop_rates) {
    itemsWithDropData.add(dr.item_id)
    if (dr.drop_rate <= 0 || !questApById.has(dr.quest_id)) continue
    let questMap = ratesByItemAndQuest.get(dr.item_id)
    if (!questMap) {
      questMap = new Map()
      ratesByItemAndQuest.set(dr.item_id, questMap)
    }
    questMap.set(dr.quest_id, dr.drop_rate)
  }

  const dropsByItem = new Map<string, QuestDropEntry[]>()
  for (const [itemId, questMap] of ratesByItemAndQuest) {
    const entries: QuestDropEntry[] = []
    for (const [questId, dropRate] of questMap) {
      entries.push({ questId, dropRate })
    }
    dropsByItem.set(itemId, entries)
  }

  const index: DropsIndex = { itemsWithDropData, questApById, dropsByItem }
  dropsIndexCache.set(drops, index)
  return index
}

const solveSingleItemOptimalCost = (
  index: DropsIndex,
  itemId: string,
  count: number,
  allowed: Set<string>,
  mode: DenominatorMode,
): number => {
  const entries = index.dropsByItem.get(itemId)
  if (!entries || entries.length === 0) return Infinity

  let best = Infinity
  for (const { questId, dropRate } of entries) {
    if (!allowed.has(questId)) continue
    const questCost = mode === 'turn' ? 1 : (index.questApById.get(questId) ?? 0)
    const candidate = (count * questCost) / dropRate
    if (candidate < best) best = candidate
  }
  return best
}

const buildPrunedLpModel = (
  index: DropsIndex,
  activeConstraints: Array<[string, number]>,
  allowed: Set<string>,
  mode: DenominatorMode,
): solver.Model | null => {
  const model: solver.Model = {
    optimize: mode === 'turn' ? 'totalRuns' : 'totalAp',
    opType: 'min',
    constraints: {},
    variables: {},
    ints: {},
  }
  const variablesByQuest = new Map<string, Record<string, number>>()

  for (const [itemId, count] of activeConstraints) {
    Reflect.set(model.constraints, itemId, { min: count })
    const entries = index.dropsByItem.get(itemId)
    if (!entries) return null

    let hasAllowedDrop = false
    for (const { questId, dropRate } of entries) {
      if (!allowed.has(questId)) continue
      hasAllowedDrop = true
      let qVar = variablesByQuest.get(questId)
      if (!qVar) {
        qVar = { totalRuns: 1, totalAp: index.questApById.get(questId) ?? 0 }
        Reflect.set(model.variables, questId, qVar)
        variablesByQuest.set(questId, qVar)
      }
      Reflect.set(qVar, itemId, dropRate)
    }
    if (!hasAllowedDrop) return null
  }

  return model
}

/** 不足があり、ドロップデータもあるアイテムだけを制約にする。 */
const getActiveConstraints = (
  index: DropsIndex,
  need: Record<string, number>,
): Array<[string, number]> =>
  Object.entries(need).filter(([itemId, count]) => count > 0 && index.itemsWithDropData.has(itemId))

/**
 * 与えた必要数 need(短縮 apiItemId キー)を許可クエストで解いたときの最適総量を返す。
 * - mode='turn' : 総周回数(= LP の totalRuns、連続解。farming の 'lap' 目的と同じ)
 * - mode='ap'   : 総AP(= LP の totalAp、連続解)
 * 連続解(切り上げ前)を返すため、1個単位の限界差分が整数丸めで消えない。
 * ドロップデータの無いアイテム(QP・ピース等)は制約から除外する(infeasible 回避)。
 */
export const continuousOptimalCost = (
  drops: Drops,
  need: Record<string, number>,
  questIds: string[],
  mode: DenominatorMode,
): number => {
  const index = getDropsIndex(drops)
  const activeConstraints = getActiveConstraints(index, need)
  if (activeConstraints.length === 0) return 0

  const allowed = new Set(questIds)
  if (activeConstraints.length === 1) {
    const [itemId, count] = activeConstraints[0]
    return solveSingleItemOptimalCost(index, itemId, count, allowed, mode)
  }

  const model = buildPrunedLpModel(index, activeConstraints, allowed, mode)
  if (!model) return Infinity

  const res = solver.Solve(model)
  if (!res.feasible) return Infinity
  return typeof res.result === 'number' ? res.result : 0
}

/** 候補素材の参照(atlasId・短縮ID・不足数)。 */
export type CandidateRef = {
  /** Atlas ID 文字列(育成計算機の所持数・必要数と同じ空間)。 */
  id: string
  /** 短縮 apiItemId(drops の item_id)。 */
  shortId: string
  /** 不足数(必要数 − 所持数)。 */
  deficiency: number
}

export type CandidatePricing = {
  /** 全不足を最適周回したときの基準総量(周回 or AP)。 */
  baseline: number
  /** 短縮ID -> 1個あたり限界削減量(周回 or AP)。 */
  valueByShortId: Record<string, number>
  /** 短縮ID -> フリクエ恒常ドロップの有無。 */
  hasDropData: Record<string, boolean>
}

/**
 * 各候補の「1個あたり限界削減量」を算出する。
 * value(i) = baseline − optimal(全不足から i を1個減らした need)。
 * 拘束制約(自前調達が必要な素材)なら正、非拘束(ついでに揃う素材)なら 0。
 * total(獲得可能総数)に依存しないため、配分とは独立にキャッシュできる。
 */
export const priceCandidates = (
  drops: Drops,
  fullNeed: Record<string, number>,
  candidates: CandidateRef[],
  mode: DenominatorMode,
  questIds: string[],
): CandidatePricing => {
  // 閉じた手動アドバイザーが、所持数を1文字打つたびに全不足の LP を解かないようにする
  if (candidates.length === 0) return { baseline: 0, valueByShortId: {}, hasDropData: {} }
  const { itemsWithDropData } = getDropsIndex(drops)
  const baseline = continuousOptimalCost(drops, fullNeed, questIds, mode)
  const valueByShortId: Record<string, number> = {}
  const hasDropData: Record<string, boolean> = {}

  for (const c of candidates) {
    const has = itemsWithDropData.has(c.shortId)
    hasDropData[c.shortId] = has
    if (!has || c.deficiency <= 0 || !Number.isFinite(baseline)) {
      valueByShortId[c.shortId] = 0
      continue
    }
    const reduced = { ...fullNeed, [c.shortId]: Math.max(0, (fullNeed[c.shortId] ?? 0) - 1) }
    const cost = continuousOptimalCost(drops, reduced, questIds, mode)
    valueByShortId[c.shortId] = Math.max(0, baseline - cost)
  }
  return { baseline, valueByShortId, hasDropData }
}

/** 限界価値がこの値以下なら「ついで充足(byproduct)」とみなす。 */
const BYPRODUCT_EPS = 1e-6

/** 交換券の選択肢1つの評価。 */
export type TicketOption = CandidateRef & {
  /** 1個もらうと減る量(周回 or AP)。ついでに揃う素材は 0。 */
  value: number
  /** 自力で1個集めるコスト(周回 or AP)。フリクエで落ちない素材は null。 */
  selfCost: number | null
}

/**
 * 交換券の選択肢を、1個もらうと減る量の多い順に並べて返す。
 * 同じなら自力で1個集めるコストの大きい順、フリクエで落ちない素材は最後。
 */
export const rateTicketOptions = (
  drops: Drops,
  fullNeed: Record<string, number>,
  candidates: CandidateRef[],
  mode: DenominatorMode,
  questIds: string[],
): TicketOption[] => {
  const { valueByShortId } = priceCandidates(drops, fullNeed, candidates, mode, questIds)
  const index = getDropsIndex(drops)
  const allowed = new Set(questIds)
  return candidates
    .map((c) => {
      const value = valueByShortId[c.shortId]
      const selfCost = solveSingleItemOptimalCost(index, c.shortId, 1, allowed, mode)
      return {
        ...c,
        value: value > BYPRODUCT_EPS ? value : 0,
        selfCost: Number.isFinite(selfCost) ? selfCost : null,
      }
    })
    .sort((a, b) => b.value - a.value || (b.selfCost ?? -1) - (a.selfCost ?? -1))
}

/** 持っている交換券1種類。 */
export type TicketStock = {
  id: string
  count: number
  /** 選べる素材の短縮 ID。 */
  shortIds: string[]
}

/**
 * 券を1枚使うことに付けるごく小さいコスト。減る量の無い交換に券を使わせない。
 * 後ろの券ほど大きくして、同じ素材なら前の券から使わせる。
 */
const TICKET_USE_COST = 1e-5
/** LP の解の誤差。これ以下の個数は 0 とみなす。 */
const COUNT_EPS = 1e-6

/** 余った券で1個もらうのは、総コストがこれより多く減るときだけ。戻す側の誤差(BYPRODUCT_EPS)より十分大きくする。 */
const USEFUL_GAIN = 1e-3

/** options は元の選択肢。shortIds からは、券に戻した素材を外していく。 */
type AllocatingTicket = TicketStock & { options: string[]; allocated: Map<string, number> }

/** 券を変数に足した LP を1回解き、各選択肢でもらう個数(連続解、COUNT_EPS より大きいもの)を返す。 */
const solveTicketLp = (
  index: DropsIndex,
  need: Map<string, number>,
  tickets: AllocatingTicket[],
  mode: DenominatorMode,
  allowed: Set<string>,
): { ticket: AllocatingTicket; shortId: string; amount: number }[] => {
  const constraints = getActiveConstraints(index, Object.fromEntries(need))
  const model = buildPrunedLpModel(index, constraints, allowed, mode)
  if (!model) return []

  const choices = tickets.flatMap((ticket, ticketIndex) => {
    if (ticket.count <= 0) return []
    Reflect.set(model.constraints, `ticket:${ticketIndex}`, { max: ticket.count })
    return ticket.shortIds
      .filter((shortId) => Object.hasOwn(model.constraints, shortId))
      .map((shortId) => {
        const variable = `ticket:${ticketIndex}:${shortId}`
        Reflect.set(model.variables, variable, {
          [String(model.optimize)]: TICKET_USE_COST * (ticketIndex + 1),
          [shortId]: 1,
          [`ticket:${ticketIndex}`]: 1,
        })
        return { ticket, shortId, variable }
      })
  })
  if (choices.length === 0) return []

  const solution = solver.Solve(model)
  if (!solution.feasible) return []
  return choices
    .map(({ ticket, shortId, variable }) => ({
      ticket,
      shortId,
      amount: Number(Reflect.get(solution, variable) ?? 0),
    }))
    .filter(({ amount }) => amount > COUNT_EPS)
}

/**
 * 1個返しても総コストが変わらない割り当てを1つ探し、券に戻す。戻すものが無ければ false。
 * LP は「a と b を半分ずつもらうと減る」と解くことがあり、1個に切り上げると何も減らない。
 */
const takeBackUseless = (
  need: Map<string, number>,
  tickets: AllocatingTicket[],
  costOf: (need: Map<string, number>) => number,
): boolean => {
  const cost = costOf(need)
  for (const ticket of tickets) {
    for (const [shortId, amount] of ticket.allocated) {
      const returned = new Map(need).set(shortId, (need.get(shortId) ?? 0) + 1)
      if (costOf(returned) - cost > BYPRODUCT_EPS) continue
      if (amount > 1) ticket.allocated.set(shortId, amount - 1)
      else ticket.allocated.delete(shortId)
      ticket.count += 1
      need.set(shortId, returned.get(shortId) ?? 0)
      // 同じ割り当てを繰り返さないよう、この券の選択肢から外す
      ticket.shortIds = ticket.shortIds.filter((id) => id !== shortId)
      return true
    }
  }
  return false
}

/**
 * 余った券で1個もらうと総コストが最も減る素材を、1個割り当てる。減るものが無ければ false。
 * 券に戻した素材は、後の割り当てでまた効くようになることがある。LP が解き損ねることもまれにある。
 */
const takeUseful = (
  need: Map<string, number>,
  tickets: AllocatingTicket[],
  costOf: (need: Map<string, number>) => number,
): boolean => {
  const cost = costOf(need)
  const [best] = tickets
    .filter(({ count }) => count > 0)
    .flatMap((ticket) =>
      ticket.options.flatMap((shortId) => {
        const left = (need.get(shortId) ?? 0) - 1
        return left < 0 ? [] : [{ ticket, shortId, left, gain: cost - costOf(new Map(need).set(shortId, left)) }]
      }),
    )
    .filter(({ gain }) => gain > USEFUL_GAIN)
    .sort((a, b) => b.gain - a.gain)
  if (!best) return false
  best.ticket.allocated.set(best.shortId, (best.ticket.allocated.get(best.shortId) ?? 0) + 1)
  best.ticket.count -= 1
  need.set(best.shortId, best.left)
  return true
}

/**
 * 持っている券をすべて同時に使うとき、総周回数(または総AP)が最も減る個数を求める。
 * tickets は期限の近い順に渡す。戻り値は tickets と同じ順で、短縮ID -> もらう個数。
 *
 * LP の解は小数になりうるので、整数の分を確定し、残りの不足と枚数で解き直すことを、
 * 割り当てるものが無くなるまで繰り返す。整数の分が無いときは端数の最も大きい1つを切り上げる。
 * 割り当てるものが無くなったら、効いていない分を券に戻して解き直す。
 * 最後に、余った券のどの選択肢をもらっても周回が減らないことを確かめてから返す。
 */
export const allocateTickets = (
  drops: Drops,
  fullNeed: Record<string, number>,
  tickets: TicketStock[],
  mode: DenominatorMode,
  questIds: string[],
): Map<string, number>[] => {
  const index = getDropsIndex(drops)
  const allowed = new Set(questIds)
  const need = new Map(Object.entries(fullNeed))
  const stock: AllocatingTicket[] = tickets.map((ticket) => ({
    ...ticket,
    options: ticket.shortIds,
    allocated: new Map(),
  }))

  const costOf = (n: Map<string, number>) => continuousOptimalCost(drops, Object.fromEntries(n), questIds, mode)

  // LP の割り当ては券を減らし、takeUseful は総コストを戻す側の誤差より大きく減らすので、必ず終わる
  for (;;) {
    const choices = solveTicketLp(index, need, stock, mode, allowed)
    if (choices.length === 0) {
      if (takeBackUseless(need, stock, costOf) || takeUseful(need, stock, costOf)) continue
      return stock.map(({ allocated }) => allocated)
    }
    const whole = choices
      .map((c) => ({ ...c, amount: Math.floor(c.amount + COUNT_EPS) }))
      .filter(({ amount }) => amount > 0)
    const largest = choices.reduce((a, b) => (b.amount > a.amount ? b : a))
    for (const { ticket, shortId, amount } of whole.length > 0 ? whole : [{ ...largest, amount: 1 }]) {
      ticket.allocated.set(shortId, (ticket.allocated.get(shortId) ?? 0) + amount)
      ticket.count -= amount
      need.set(shortId, (need.get(shortId) ?? 0) - amount)
    }
  }
}

export type SolverAllocation = {
  id: string
  shortId: string
  /** 推奨獲得数。 */
  allocated: number
  /** 1個あたり限界削減量(周回 or AP)。 */
  valuePerCopy: number
  /** valuePerCopy × allocated(1個あたり価値からの推定)。 */
  saved: number
  /** ドロップ有・限界価値≈0(他素材集めのついでに揃うため交換不要)。 */
  byproduct: boolean
  /** フリクエ恒常ドロップ無し(QP・ピース等)。 */
  noDropData: boolean
}

export type SolverAllocationResult = {
  allocations: SolverAllocation[]
  totalAllocated: number
  /** baseline − 残余最適。配分を反映した厳密な合算削減量。 */
  totalSaved: number
  leftover: number
}

/**
 * 限界価値で貪欲配分し、配分後の残余 need を再ソルブして厳密な合算削減量を測る。
 * 合算削減量は候補間の相互作用(共通の拘束クエストを共有する等)も織り込む。
 */
export const allocateAndMeasure = (
  drops: Drops,
  fullNeed: Record<string, number>,
  candidates: CandidateRef[],
  pricing: CandidatePricing,
  total: number,
  mode: DenominatorMode,
  questIds: string[],
): SolverAllocationResult => {
  const greedy = allocateGreedy(
    candidates.map(c => ({
      id: c.id,
      deficiency: c.deficiency,
      cost: pricing.valueByShortId[c.shortId] ?? 0,
    })),
    total,
  )

  // 配分を反映した残余 need で再ソルブし、厳密な合算削減量を求める。
  const residual = { ...fullNeed }
  candidates.forEach((c, i) => {
    const a = greedy.allocations[i].allocated
    if (a > 0) residual[c.shortId] = Math.max(0, (residual[c.shortId] ?? 0) - a)
  })
  let totalSaved = 0
  if (greedy.totalAllocated > 0 && Number.isFinite(pricing.baseline)) {
    const residualCost = continuousOptimalCost(drops, residual, questIds, mode)
    totalSaved = Math.max(0, pricing.baseline - residualCost)
  }

  const allocations: SolverAllocation[] = candidates.map((c, i) => {
    const allocated = greedy.allocations[i].allocated
    const value = pricing.valueByShortId[c.shortId] ?? 0
    const noDropData = !pricing.hasDropData[c.shortId]
    return {
      id: c.id,
      shortId: c.shortId,
      allocated,
      valuePerCopy: value,
      saved: value * allocated,
      byproduct: !noDropData && c.deficiency > 0 && value <= BYPRODUCT_EPS,
      noDropData,
    }
  })

  return { allocations, totalAllocated: greedy.totalAllocated, totalSaved, leftover: greedy.leftover }
}

/** 貪欲法に渡す候補素材。 */
export type AllocationCandidate = {
  /** 参照キー(Atlas ID 文字列)。 */
  id: string
  /** 不足数(必要数 - 所持数)。0 以下なら割当対象外。 */
  deficiency: number
  /** 1個あたりコスト(現在のモードの AP/個 または 周回/個)。null=ドロップデータ無し。 */
  cost: number | null
}

/** 貪欲法の各素材の割当結果。 */
export type Allocation = {
  id: string
  /** 推奨獲得数。 */
  allocated: number
  /** 1個あたりコスト(入力のまま)。 */
  cost: number | null
  /** この素材で削減できる総コスト(allocated × cost)。 */
  saved: number
  /** ドロップデータ無しで優先度計算から除外されたか。 */
  excluded: boolean
}

export type AllocationResult = {
  /** 入力順を保った各素材の割当。 */
  allocations: Allocation[]
  /** 配分した総数。 */
  totalAllocated: number
  /** 削減できる総コスト(AP または 周回数)。 */
  totalSaved: number
  /** 配分しきれず余った枠。 */
  leftover: number
}

/**
 * 貪欲法で最適配分を求める。
 * 1個あたりコストが大きい(=自前調達が高くつく)順に、不足分を上限として獲得枠を割り振る。
 * 各素材の1個あたり削減コストは一定のため、この貪欲法で厳密な最適解が得られる。
 */
export const allocateGreedy = (
  candidates: AllocationCandidate[],
  total: number,
): AllocationResult => {
  const capacity = Math.max(0, Math.floor(Number.isFinite(total) ? total : 0))

  // 割当対象(コスト有り・不足あり)を抽出し、コスト降順に並べる。
  const eligible = candidates
    .map((c, index) => ({ c, index }))
    .filter(({ c }) => c.cost != null && c.cost > 0 && c.deficiency > 0)
    .sort((a, b) => (b.c.cost ?? 0) - (a.c.cost ?? 0))

  const allocatedByIndex = new Map<number, number>()
  let remaining = capacity
  for (const { c, index } of eligible) {
    if (remaining <= 0) break
    const give = Math.min(c.deficiency, remaining)
    if (give <= 0) continue
    allocatedByIndex.set(index, give)
    remaining -= give
  }

  let totalAllocated = 0
  let totalSaved = 0
  const allocations: Allocation[] = candidates.map((c, index) => {
    const allocated = allocatedByIndex.get(index) ?? 0
    const excluded = !(c.cost != null && c.cost > 0)
    const saved = excluded ? 0 : allocated * (c.cost as number)
    totalAllocated += allocated
    totalSaved += saved
    return { id: c.id, allocated, cost: c.cost, saved, excluded }
  })

  return {
    allocations,
    totalAllocated,
    totalSaved,
    leftover: capacity - totalAllocated,
  }
}
