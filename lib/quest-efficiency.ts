import { Drops } from './get-drops'
import { Campaign } from '../interfaces/fgodrop'
import { computeEffectiveAp } from './solver'
import { questPodCost } from './farming/storm-pod'
import {
  categoryGroup,
  CategoryGroup,
  getRarityByCategory,
  isMonumentOrPiece,
  isSkillStone,
  Rarity,
} from './item-rarity'
import type { FarmingPurpose } from './farming-purpose'

// クエストの「効率ポイント」を算出する純粋関数群。
//
// score(q) = Σ_i  relativeEff(i,q) × weight[i]
//   relativeEff(i,q) = eff(i,q) / bestEff(i)   ∈ [0,1]
//   bestEff(i)       = max over q of  eff(i,q)
//   eff(i,q)         = drop_rate(q,i) / denom(q)
//   denom(q)         = 'ap' なら effAp(q) / 'turn' なら waveCount(q)(=ターン数)
//   effAp(q)         = computeEffectiveAp(q.ap, q.id, activeCampaigns)
//
// スプレッドシートの「相対効率の合計」を踏襲し、所持数・目標・レア別余剰しきい値で
// 個人最適化する(2段階重み)。denominator で AP効率/周回効率(ターン数で割る)を切り替える。

export type SurplusThreshold = Record<Rarity, number>

/**
 * 通常素材(強化素材)レア別の既定ストック数。`stockBuffer.normal` の既定であり、
 * `stockEnabled=OFF` 時は「次点(0.3)で拾う余剰の上限」も兼ねる。
 * 旧キー `efficiency/surplusThreshold` の既定値かつ移行フォールバックでもある
 * (`hooks/use-stock-target.ts` / `resolveStockBuffer`)。
 * 値の根拠は `DEFAULT_STOCK_BUFFER` のコメント参照(1体あたり平均必要数 × 約3)。
 */
export const DEFAULT_SURPLUS_THRESHOLD: SurplusThreshold = {
  gold: 60,
  silver: 150,
  bronze: 300,
}

/** 次点(充足済みだが余剰が少ない素材)の重み。 */
export const SECONDARY_WEIGHT = 0.3

/**
 * 余剰ストック(`stockBuffer`)。カテゴリ群(通常素材/スキル石/モニュピ)× レア
 * (金銀銅、モニュピは金銀のみ)で保持する。`stockEnabled` でこの値の強度が
 * 「次点(0.3)で拾う余剰の上限」(OFF)↔「目標(1.0)に上乗せするストック個数」
 * (ON)に切り替わる(D2/D7)。
 */
export type StockBuffer = {
  normal: Record<Rarity, number>
  skillStone: Record<Rarity, number>
  monumentPiece: Partial<Record<Rarity, number>>
}

/** 部分指定可の `StockBuffer`(各群・各レアが欠けてよい)。保存値・オプションの入力型。 */
export type PartialStockBuffer = {
  [G in keyof StockBuffer]?: Partial<Record<Rarity, number>>
}

/**
 * カテゴリ群×レア別ストックバッファのデフォルト。
 *
 * 「★5を1体、最終再臨＋3スキル全Lv10にできる量」を目安に、直近の★5 25体
 * (Atlas Academy: 最終再臨4段 + 各スキルのLv10化を3スキル分)を集計した
 * 「1種あたりの平均必要数」を約3倍(≒3体ぶんのストック)した値:
 *   - 通常素材 1種あたり平均  : 金≈20 / 銀≈50 / 銅≈100  → ×3 = 金60 / 銀150 / 銅300
 *   - スキル石 1種あたり平均  : 各≈51 (5+12を3スキル)   → ×3 ≈ 各150
 *   - モニュピ 1種あたり平均  : 各≈17 (5+12)            → ×3 ≈ 各50
 * 通常素材は banded で個体差が大きい(銅は最大260/種の例も)ため、これは“平均的に
 * 1〜3体まかなえる”目安。ユーザーは所持数モーダルで上書きできる。
 */
export const DEFAULT_STOCK_BUFFER: StockBuffer = {
  // 通常素材は DEFAULT_SURPLUS_THRESHOLD と同値(次点バンドの既定と共有)。
  normal: { ...DEFAULT_SURPLUS_THRESHOLD },
  skillStone: { gold: 150, silver: 150, bronze: 150 },
  monumentPiece: { gold: 50, silver: 50 },
}

/**
 * 効率の分母。
 * - 'ap'   : 実効AP(AP効率 = AP1あたりのドロップ)
 * - 'turn' : ターン数=wave数(周回効率 = 1ターンあたりのドロップ)。
 *            3ターンクエストより1ターンクエストを高評価する(速い周回ほど有利)。
 *            wave 数データが無いクエストは 1 ターン扱いにフォールバック。
 */
export type EfficiencyDenominator = 'ap' | 'turn'

/** wave 数が不明なクエストのフォールバックターン数。 */
export const DEFAULT_TURNS = 1

export type QuestEfficiencyOptions = {
  /** 所持数 atlasId -> owned count(育成計算機の posession と同じ Atlas ID 空間)。 */
  possession?: Record<string, number | undefined>
  /** 必要数 atlasId -> required count(育成計算機の material/result と同じ Atlas ID 空間)。 */
  goals?: Record<string, number | undefined>
  /** effective-AP 補正用のアクティブキャンペーン。空なら元 AP。 */
  activeCampaigns?: Campaign[]
  /** 不足のみモード(true、default)か全部モード(false)。 */
  shortageOnly?: boolean
  /** スキル石を含めるか(default true)。false で「石除く」。 */
  includeSkillStones?: boolean
  /** ピース(銀の霊基再臨素材)を含めるか(default true)。false で「ピース除く」。 */
  includePieces?: boolean
  /** レア別余剰しきい値(部分指定可、デフォルトとマージ)。`stockBuffer.normal` の指定が無い場合のフォールバックにも使う。 */
  surplusThreshold?: Partial<SurplusThreshold>
  /** カテゴリ群×レア別ストックバッファ(部分指定可、デフォルトとマージ)。 */
  stockBuffer?: PartialStockBuffer
  /** 余剰ストックを目標に含めるグローバル設定(default false)。ON で余剰ストック帯が次点(0.3)から目標(1.0)に昇格する。 */
  stockEnabled?: boolean
  /** ユーザーの周回目的。指定時は旧 shortageOnly/stockEnabled より優先する。 */
  purpose?: FarmingPurpose
  /** 効率の分母。'ap'(default=AP効率) か 'turn'(周回効率=ターン数で割る)。 */
  denominator?: EfficiencyDenominator
  /** QP 報酬を効率ポイントに加算する(default false)。 */
  includeQp?: boolean
  /** 基本絆P を効率ポイントに加算する(default false)。 */
  includeBond?: boolean
  /** マスターEXP を効率ポイントに加算する(default false)。 */
  includeExp?: boolean
  /** ストーム・ポッド消費クエスト（ポッド無料対象を除く）を除外して再正規化する(default false)。 */
  excludePodQuests?: boolean
  /** アクティブなポッド無料期間に含まれるクエスト ID 集合。excludePodQuests=true でも除外しない。 */
  podFreeQuestIds?: ReadonlySet<string>
  /** 一覧に無いクエスト(イベント周回など)。最良クエストの基準(bestEff)には入れず、既存の基準で採点だけする。relativeEff は 1 を超えうる。 */
  extraQuests?: ExtraQuest[]
}

/** `extraQuests` の1件。`itemId` は drops の短縮ID、分母は `ap` をそのまま使う(キャンペーン補正なし)。 */
export type ExtraQuest = {
  questId: string
  ap: number
  dropRates: { itemId: string; dropRate: number }[]
}

/** 報酬(擬似アイテム)の contribution itemId プレフィックス。 */
export const REWARD_ITEM_PREFIX = 'reward:'
type RewardDef = {
  key: 'qp' | 'bond' | 'exp'
  field: 'qp' | 'bondPoints' | 'exp'
}
const REWARD_DEFS: RewardDef[] = [
  { key: 'qp', field: 'qp' },
  { key: 'bond', field: 'bondPoints' },
  { key: 'exp', field: 'exp' },
]

export type ItemContribution = {
  itemId: string
  dropRate: number
  /** その素材の最良クエストに対する相対効率(0〜1)。 */
  relativeEff: number
  /** 個人最適化の重み(0 / 0.3 / 1)。 */
  weight: number
  /** relativeEff × weight。 */
  weighted: number
}

export type QuestEfficiency = {
  questId: string
  score: number
  /** weighted 降順の素材別内訳。 */
  contributions: ItemContribution[]
}

type ItemLike = {
  id: string
  category: string
  largeCategory?: string
  atlasId?: number
}

/** 所持数・必要数(material/result)は Atlas ID 空間で持つため、アイテムの参照キーは atlasId を優先。 */
const possessionKey = (item: ItemLike): string =>
  item.atlasId != null ? String(item.atlasId) : item.id

/**
 * 旧 `efficiency/surplusThreshold`(flat 金銀銅)から `stockBuffer.normal` への移行込みで
 * `stockBuffer` を解決する。`storedStockBuffer` が既に保存されていればそれを優先し、
 * 無ければ `legacySurplusThreshold`(旧キー)を `normal` 群の初期値として使う
 * (skillStone/monumentPiece は常にデフォルト)。新規ユーザー(両方未設定)はデフォルトのまま。
 */
export const resolveStockBuffer = (
  storedStockBuffer: PartialStockBuffer | null | undefined,
  legacySurplusThreshold: Partial<SurplusThreshold> | null | undefined,
): StockBuffer => {
  if (storedStockBuffer != null) {
    return {
      normal: { ...DEFAULT_STOCK_BUFFER.normal, ...storedStockBuffer.normal },
      skillStone: {
        ...DEFAULT_STOCK_BUFFER.skillStone,
        ...storedStockBuffer.skillStone,
      },
      monumentPiece: {
        ...DEFAULT_STOCK_BUFFER.monumentPiece,
        ...storedStockBuffer.monumentPiece,
      },
    }
  }
  return {
    normal: {
      ...DEFAULT_STOCK_BUFFER.normal,
      ...(legacySurplusThreshold ?? {}),
    },
    skillStone: { ...DEFAULT_STOCK_BUFFER.skillStone },
    monumentPiece: { ...DEFAULT_STOCK_BUFFER.monumentPiece },
  }
}

/**
 * アイテムのストックバッファ個数(`stockBuffer[group(item)][rarity(item)]`)。
 * レアリティ不明の素材はストック対象外として 0 を返す(D7/D3)。
 */
export const buffer = (item: ItemLike, stockBuffer: StockBuffer): number => {
  const rarity = getRarityByCategory(item.category)
  if (!rarity) return 0
  const group: CategoryGroup = categoryGroup(item.largeCategory)
  return stockBuffer[group][rarity] ?? 0
}

/**
 * 実効必要数 = MAX(育成必要数, 在庫基準) (reserve時) / 育成必要数 (training時)。
 * 全 farming 画面(クエスト効率・周回ソルバー取り込み・配布アドバイザー)が
 * 同じ定義を参照することで「今どちらの目標で見ているか」の不整合を構造的に防ぐ(D3)。
 */
export const computeFiniteTarget = (
  item: ItemLike,
  trainingRequired: number,
  stockBuffer: StockBuffer,
  purpose: Exclude<FarmingPurpose, 'all'>,
): number =>
  purpose === 'reserve'
    ? Math.max(trainingRequired, buffer(item, stockBuffer))
    : trainingRequired

/** 旧呼び出し互換。新規コードは computeFiniteTarget を使う。 */
export const effectiveRequired = (
  item: ItemLike,
  trainingRequired: number,
  stockBuffer: StockBuffer,
  stockEnabled: boolean,
): number => trainingRequired + (stockEnabled ? buffer(item, stockBuffer) : 0)

/** 実効不足 = max(0, 実効必要数 − 所持)。 */
export const effectiveDeficiency = (
  item: ItemLike,
  trainingRequired: number,
  owned: number,
  stockBuffer: StockBuffer,
  stockEnabled: boolean,
): number =>
  Math.max(
    0,
    effectiveRequired(item, trainingRequired, stockBuffer, stockEnabled) -
      owned,
  )

/**
 * 単一素材の重みを決定する(2段階)。
 *   - includeSkillStones=false かつスキル石 → 0
 *   - includePieces=false かつモニュピ → 0
 *   - 全部モード → 1(stockEnabled に関わらず)
 *   - 不足(owned < goal) → 1(主優先)
 *   - goal ≤ owned < effGoal(余剰ストック範囲) → stockEnabled=OFF なら次点(0.3)、ON なら目標(1)に昇格
 *   - owned ≥ effGoal(ストック込み目標達成 / レア不明) → 0
 * `effGoal = goal + (stockEnabled ? buffer(item) : 0)`。目標未設定(goal=0)の素材は
 * `effGoal = stockEnabled ? buffer(item) : 0` となり、ON 時は「全素材を一定数ストック」の
 * 意図に合致する。
 */
export const computeItemWeight = (
  item: ItemLike,
  owned: number,
  goal: number,
  opts: {
    shortageOnly?: boolean
    includeSkillStones: boolean
    includePieces: boolean
    stockBuffer: StockBuffer
    stockEnabled?: boolean
    purpose?: FarmingPurpose
  },
): number => {
  if (!opts.includeSkillStones && isSkillStone(item.largeCategory)) return 0
  if (!opts.includePieces && isMonumentOrPiece(item.largeCategory)) return 0
  if (opts.purpose) {
    if (opts.purpose === 'all') return 1
    const target = computeFiniteTarget(
      item,
      goal,
      opts.stockBuffer,
      opts.purpose,
    )
    if (owned >= target) return 0
    const buf = buffer(item, opts.stockBuffer)
    return buf > 0 ? 1 + buf / (owned + buf) : 1
  }
  if (!opts.shortageOnly) return 1
  if (owned < goal) return 1
  const buf = buffer(item, opts.stockBuffer)
  // 余剰ストック範囲(goal <= owned < goal+buf)の判定には常に buf(=stockBuffer)を使う。
  // stockEnabled はこの範囲内での重みの強度(次点0.3 / 目標1.0)だけを切り替える(D2)。
  if (owned >= goal + buf) return 0
  return opts.stockEnabled ? 1 : SECONDARY_WEIGHT
}

const rewardAmountOf = (q: { [k: string]: unknown }, field: string): number => {
  const v = q[field]
  return typeof v === 'number' && v > 0 ? v : 0
}

const buildDenomByQuest = (
  eligibleQuests: Drops['quests'],
  denominator: EfficiencyDenominator,
  activeCampaigns: Campaign[],
): Map<string, number> => {
  const denomByQuest = new Map<string, number>()
  for (const q of eligibleQuests) {
    let denom: number
    if (denominator === 'turn') {
      const turns = (q as { waveCount?: number }).waveCount
      denom = turns != null && turns > 0 ? turns : DEFAULT_TURNS
    } else {
      denom =
        activeCampaigns.length > 0
          ? computeEffectiveAp(q.ap, q.id, activeCampaigns)
          : q.ap
    }
    denomByQuest.set(q.id, denom)
  }
  return denomByQuest
}

const dropEff = (
  dr: { quest_id: string; drop_rate: number },
  denomByQuest: Map<string, number>,
): number | null => {
  const denom = denomByQuest.get(dr.quest_id)
  if (denom == null || denom <= 0) return null
  return dr.drop_rate / denom
}

const buildBestEffByItem = (
  dropRates: Drops['drop_rates'],
  denomByQuest: Map<string, number>,
): Map<string, number> => {
  const bestEffByItem = new Map<string, number>()
  for (const dr of dropRates) {
    if (dr.drop_rate <= 0) continue
    const eff = dropEff(dr, denomByQuest)
    if (eff != null && eff > (bestEffByItem.get(dr.item_id) ?? 0)) {
      bestEffByItem.set(dr.item_id, eff)
    }
  }
  return bestEffByItem
}

const accumulateQuestContributions = (
  dropRates: Drops['drop_rates'],
  denomByQuest: Map<string, number>,
  bestEffByItem: Map<string, number>,
  weightFor: (itemId: string) => number,
): Map<string, ItemContribution[]> => {
  const acc = new Map<string, ItemContribution[]>()
  for (const dr of dropRates) {
    if (dr.drop_rate <= 0) continue
    const eff = dropEff(dr, denomByQuest)
    const bestEff = bestEffByItem.get(dr.item_id)
    if (eff == null || bestEff == null || bestEff <= 0) continue
    const weight = weightFor(dr.item_id)
    if (weight <= 0) continue
    const relativeEff = eff / bestEff
    const list = acc.get(dr.quest_id) ?? []
    list.push({
      itemId: dr.item_id,
      dropRate: dr.drop_rate,
      relativeEff,
      weight,
      weighted: relativeEff * weight,
    })
    acc.set(dr.quest_id, list)
  }
  return acc
}

const buildBestEffReward = (
  eligibleQuests: Drops['quests'],
  enabledRewards: RewardDef[],
  denomByQuest: Map<string, number>,
): Map<string, number> => {
  const bestEffReward = new Map<string, number>()
  for (const rw of enabledRewards) {
    let best = 0
    for (const q of eligibleQuests) {
      const denom = denomByQuest.get(q.id)
      const amount = rewardAmountOf(q, rw.field)
      if (amount > 0 && denom != null && denom > 0) {
        best = Math.max(best, amount / denom)
      }
    }
    if (best > 0) bestEffReward.set(rw.key, best)
  }
  return bestEffReward
}

const appendRewardContributions = (
  contributions: ItemContribution[],
  quest: { [k: string]: unknown },
  denom: number | undefined,
  enabledRewards: RewardDef[],
  bestEffReward: Map<string, number>,
): void => {
  if (denom == null || denom <= 0) return
  for (const rw of enabledRewards) {
    const best = bestEffReward.get(rw.key)
    const amount = rewardAmountOf(quest, rw.field)
    if (best != null && best > 0 && amount > 0) {
      const relativeEff = amount / denom / best
      contributions.push({
        itemId: `${REWARD_ITEM_PREFIX}${rw.key}`,
        dropRate: amount,
        relativeEff,
        weight: 1,
        weighted: relativeEff,
      })
    }
  }
}

const scoreExtraQuest = (
  xq: ExtraQuest,
  bestEffByItem: Map<string, number>,
  weightFor: (itemId: string) => number,
): QuestEfficiency | null => {
  if (xq.ap <= 0) return null
  const contributions: ItemContribution[] = []
  for (const dr of xq.dropRates) {
    const bestEff = bestEffByItem.get(dr.itemId)
    if (dr.dropRate <= 0 || bestEff == null || bestEff <= 0) continue
    const weight = weightFor(dr.itemId)
    if (weight <= 0) continue
    const relativeEff = dr.dropRate / xq.ap / bestEff
    contributions.push({
      itemId: dr.itemId,
      dropRate: dr.dropRate,
      relativeEff,
      weight,
      weighted: relativeEff * weight,
    })
  }
  contributions.sort((a, b) => b.weighted - a.weighted)
  const score = contributions.reduce((s, c) => s + c.weighted, 0)
  return { questId: xq.questId, score, contributions }
}

/**
 * 全クエストの効率ポイントを算出し、score 降順で返す。
 * 規模は(クエスト数 数百)×(素材 ~95)で軽量。
 */
export const computeQuestEfficiency = (
  drops: Drops,
  options: QuestEfficiencyOptions = {},
): QuestEfficiency[] => {
  const {
    possession = {},
    goals = {},
    activeCampaigns = [],
    shortageOnly = true,
    includeSkillStones = true,
    includePieces = true,
    stockEnabled = false,
    purpose,
    denominator = 'ap',
    includeQp = false,
    includeBond = false,
    includeExp = false,
    excludePodQuests = false,
    podFreeQuestIds,
  } = options
  const resolvedStockBuffer = resolveStockBuffer(
    options.stockBuffer ?? null,
    options.surplusThreshold,
  )
  const rewardFlags = { qp: includeQp, bond: includeBond, exp: includeExp }
  const enabledRewards = REWARD_DEFS.filter((r) => rewardFlags[r.key])
  const itemById = new Map(drops.items.map((i) => [i.id, i]))
  const eligibleQuests = excludePodQuests
    ? drops.quests.filter((q) => questPodCost(q, podFreeQuestIds) === 0)
    : drops.quests

  const denomByQuest = buildDenomByQuest(eligibleQuests, denominator, activeCampaigns)
  const bestEffByItem = buildBestEffByItem(drops.drop_rates, denomByQuest)

  const weightByItem = new Map<string, number>()
  const weightOpts = {
    shortageOnly,
    includeSkillStones,
    includePieces,
    stockBuffer: resolvedStockBuffer,
    stockEnabled,
    purpose,
  }
  const weightFor = (itemId: string): number => {
    const cached = weightByItem.get(itemId)
    if (cached != null) return cached
    const item = itemById.get(itemId)
    const key = item ? possessionKey(item) : itemId
    const owned = possession[key]
    const w =
      item && !(purpose === 'reserve' && owned == null)
        ? computeItemWeight(item, owned ?? 0, goals[key] ?? 0, weightOpts)
        : 0
    weightByItem.set(itemId, w)
    return w
  }

  const acc = accumulateQuestContributions(
    drops.drop_rates,
    denomByQuest,
    bestEffByItem,
    weightFor,
  )
  const bestEffReward = buildBestEffReward(eligibleQuests, enabledRewards, denomByQuest)

  const result: QuestEfficiency[] = eligibleQuests.map((q) => {
    const contributions = [...(acc.get(q.id) ?? [])]
    appendRewardContributions(
      contributions,
      q,
      denomByQuest.get(q.id),
      enabledRewards,
      bestEffReward,
    )
    contributions.sort((a, b) => b.weighted - a.weighted)
    const score = contributions.reduce((s, c) => s + c.weighted, 0)
    return { questId: q.id, score, contributions }
  })

  for (const xq of options.extraQuests ?? []) {
    const scored = scoreExtraQuest(xq, bestEffByItem, weightFor)
    if (scored) result.push(scored)
  }
  result.sort((a, b) => b.score - a.score)
  return result
}

/**
 * 必要数(目標)を Atlas ID 空間に統合する。
 * - materialResult: 育成計算機の必要数(Atlas ID キー)= 主ソース。
 * - itemsRaw: 周回ソルバー目標(短縮ID キー、文字列可)→ atlasId に変換して補完。
 */
export const mergeGoals = (
  materialResult: Record<string, number>,
  itemsRaw: Record<string, string | number | undefined>,
  dropItems: { id: string; atlasId?: number }[],
): Record<string, number> => {
  const shortToAtlas = new Map<string, number>()
  for (const i of dropItems)
    if (i.atlasId != null) shortToAtlas.set(i.id, i.atlasId)

  const out: Record<string, number> = {}
  for (const [shortId, v] of Object.entries(itemsRaw)) {
    const atlas = shortToAtlas.get(shortId)
    const n = typeof v === 'number' ? v : parseInt(String(v ?? ''), 10)
    if (atlas != null && Number.isFinite(n) && n > 0) out[String(atlas)] = n
  }
  for (const [atlasId, n] of Object.entries(materialResult)) {
    if (Number.isFinite(n) && n > 0) out[atlasId] = n // material/result が優先
  }
  return out
}

/**
 * 必要数(目標)・所持数(いずれも atlasId キー)から、ストック込みの実効不足を
 * apiItemId キー(drops の短縮ID)で組み立てる。進捗レポートの周回換算(`lib/progress/lap-value.ts`)
 * は素材ごとの単価換算に `effectiveRequired` を直接使うため本関数は経由しない ──
 * 配布アドバイザー(material-selection-advisor.tsx)・周回ソルバー取り込み(material/result.tsx)
 * など、ストック目標を反映すべき全消費者がこの関数(or 同じ `effectiveDeficiency`)を
 * 経由することで、画面間の不足数の不整合を構造的に防ぐ(D3)。
 */
export const buildNeedByApiItemId = (
  targets: Record<string, number | string | undefined>,
  possession: Record<string, number | string | undefined>,
  drops: Drops,
  stockBuffer: StockBuffer,
  purpose: FarmingPurpose | boolean,
): Record<string, number> => {
  const toNum = (v: number | string | undefined): number => {
    const n = typeof v === 'string' ? Number(v) : v
    return Number.isFinite(n) ? (n as number) : 0
  }
  const need: Record<string, number> = {}
  for (const item of drops.items) {
    const atlasId = (item as { atlasId?: number }).atlasId
    if (atlasId == null) continue
    const key = String(atlasId)
    if ((purpose === true || purpose === 'reserve') && !(key in possession))
      continue
    const required = toNum(targets[key])
    const owned = toNum(possession[key])
    const finitePurpose =
      purpose === true || purpose === 'reserve' ? 'reserve' : 'training'
    const deficit = Math.max(
      0,
      computeFiniteTarget(item, required, stockBuffer, finitePurpose) - owned,
    )
    if (deficit > 0) need[item.id] = deficit
  }
  return need
}

/** 単一クエストの効率ポイント(詳細ページ用)。該当が無ければ null。 */
export const computeSingleQuestEfficiency = (
  drops: Drops,
  questId: string,
  options: QuestEfficiencyOptions = {},
): QuestEfficiency | null =>
  computeQuestEfficiency(drops, options).find((q) => q.questId === questId) ??
  null
