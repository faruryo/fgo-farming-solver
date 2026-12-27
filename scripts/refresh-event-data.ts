/**
 * 開催中＋直近終了のロト（ボックス）型・交換所イベントデータを Atlas Academy から取得し、
 * コンパクト化して KV 投入用ファイル (`event_data_json`) に書き出す。
 *
 * 背景: Cloudflare Workers 無料プランは CPU 10ms 超で kill されるため、
 * 重い fetch は GH Actions 側で行い、Worker は KV を読むだけにする
 * (`refresh-nice-war.yml` / `lib/master-data/update.ts` の方針を踏襲)。
 *
 * 実行: pnpm exec tsx scripts/refresh-event-data.ts [出力パス] [既存パス]
 *   出力: EventData 型の JSON（既定 ./event_data.json）。
 *   既存パス（任意）: ワークフローが `wrangler kv key get event_data_json` で取得した
 *     現行 KV の JSON。あれば「既存 + 今回フェッチ」を id キーで蓄積マージする
 *     （省略時は既存なし＝従来の全置換相当）。
 *   後続の `wrangler kv key put event_data_json --path <出力パス>` で KV へ投入する
 *   (.github/workflows/refresh-event-data.yml 参照)。
 *   環境変数 `EVENT_REWARDS_OUT`（任意）: 取り込んだイベントのポイント報酬・ミッション・
 *     ポイントの品目を、イベントごとのキー `event_rewards:<id>` の
 *     `wrangler kv bulk put` 用ファイル（[{ key, value }]）として書く。
 *     event_data_json に変化が無い日も書く。整形できなかったイベントは入れない（KV の前の値を残す）。
 *
 * 対象イベント:
 *   - Atlas `basic_event.json` から type='eventQuest' のイベントを取得。
 *   - 開催中 (now < endedAt) または終了後 30 日以内を対象。
 *   - 環境変数 `BACKFILL_SINCE`（ISO 日付 or Unix 秒）があれば、下限を
 *     `endedAt > BACKFILL_SINCE` に切り替えて過去ロトを一括バックフィルする。
 *   - `nice_event/{eventId}` の lotteries[] と交換所がどちらも空のものはスキップ。
 *     lotteries[] が空で交換所があるものは、ロトを空にして交換所イベントとして取り込む。
 *
 * 蓄積マージ思想（全置換しない）:
 *   - 既存イベントは id をキーに温存し、今回フェッチ分で upsert（新優先）。
 *   - 取り込み窓の外になった過去イベントも KV から削除しない。
 *   - マージ結果が既存と同一なら書き出さない（差分があるときだけ put）。
 *
 * バリデーション思想（lib/master-data/validation.ts の DRY_RUN 思想を踏襲）:
 *   - スキーマ不整合のイベントはスキップ（他イベントへの影響なし）。
 *   - `basic_event.json` が空（上流障害）なら書き出し拒否してエラー終了。
 *   - 既存 KV は本スクリプト外でのみ操作する（wrangler kv key put は GH Actions 側）。
 */
import { readFileSync, writeFileSync } from 'node:fs'

import { origin, region } from '../constants/atlasacademy'
import {
  eventsUnchanged,
  mergeEvents,
  parseBackfillSince,
  parseExistingEvents,
} from '../lib/refresh-event-data-merge'
import {
  attachBonusRarities,
  buildEventRewardsRows,
  compactDrops,
  compactMissions,
  compactPointRewards,
  compactSelectItems,
  compactShop,
  decideEventImport,
  findPointItemId,
  sortShopByPriority,
  tryCompact,
} from '../lib/refresh-event-data-compact'
import type {
  AtlasDrop,
  AtlasEquip,
  AtlasItemSelect,
  AtlasMission,
  AtlasPointReward,
  AtlasShopItem,
  EventRewardsEntry,
  ItemMap,
  SvtMap,
} from '../lib/refresh-event-data-compact'
import type {
  EventCurrency,
  EventData,
  EventFarmingNode,
  EventLotteryBox,
  EventPlannerEvent,
} from '../lib/master-data/types'

// ── 設定 ─────────────────────────────────────────────────────────────

/** 終了後何日以内のイベントを対象にするか */
const ENDED_GRACE_DAYS = 30

// ── Atlas 生データ型（最小限のフィールドのみ定義） ────────────────────

interface BasicEvent {
  id: number
  type: string
  name: string
  startedAt: number
  endedAt: number
}

interface AtlasGift {
  objectId: number
  num: number
  type?: string
}

interface AtlasBox {
  boxIndex: number
  maxNum: number
  isRare: boolean
  gifts: AtlasGift[]
}

interface AtlasLottery {
  cost: {
    item: { id: number; name: string; icon?: string }
    amount: number
  }
  /** false のとき最終箱が無限ループ（廃課金勢は箱種類数を超えて回せる）。 */
  limited?: boolean
  boxes: AtlasBox[]
}

interface AtlasQuest {
  id: number
  name: string
  type: string
  afterClear: string
  consume: number
  phases: number[]
  recommendLv?: string
}

interface AtlasSpot {
  quests: AtlasQuest[]
}

interface AtlasWar {
  spots: AtlasSpot[]
}

interface AtlasQuestDetail {
  id: number
  name: string
  consume: number
  drops?: AtlasDrop[]
}

interface AtlasEvent {
  id: number
  name: string
  type: string
  startedAt: number
  endedAt: number
  warIds: number[]
  lotteries: AtlasLottery[]
  shop: AtlasShopItem[]
  /** ポイント報酬（無いときは取れなかった扱いで event_rewards を書かない）。 */
  rewards?: AtlasPointReward[]
  /** ミッション（同上）。 */
  missions?: AtlasMission[]
}

// ── バリデーション ─────────────────────────────────────────────────────

/**
 * AtlasEvent の最低限の形状チェック。
 * 失敗した場合は reason 文字列を返し、呼び出し側がこのイベントをスキップする。
 */
function validateAtlasEvent(raw: unknown): { ok: true; data: AtlasEvent } | { ok: false; reason: string } {
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, reason: 'not an object' }
  }
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'number') return { ok: false, reason: 'missing id' }
  if (typeof r.name !== 'string') return { ok: false, reason: 'missing name' }
  if (typeof r.type !== 'string') return { ok: false, reason: 'missing type' }
  if (typeof r.startedAt !== 'number') return { ok: false, reason: 'missing startedAt' }
  if (typeof r.endedAt !== 'number') return { ok: false, reason: 'missing endedAt' }
  if (!Array.isArray(r.lotteries)) return { ok: false, reason: 'missing lotteries array' }
  if (!Array.isArray(r.shop)) return { ok: false, reason: 'missing shop array' }
  if (!Array.isArray(r.warIds)) return { ok: false, reason: 'missing warIds array' }
  // rewards / missions は任意。配列でなければ無し扱いにし、イベント自体は捨てない。
  return {
    ok: true,
    data: {
      ...(raw as AtlasEvent),
      rewards: Array.isArray(r.rewards) ? (r.rewards as AtlasPointReward[]) : undefined,
      missions: Array.isArray(r.missions) ? (r.missions as AtlasMission[]) : undefined,
    },
  }
}

/**
 * AtlasLottery の形状チェック。
 */
function validateLottery(raw: unknown, idx: number): { ok: true; data: AtlasLottery } | { ok: false; reason: string } {
  if (typeof raw !== 'object' || raw === null) {
    return { ok: false, reason: `lottery[${idx}] not an object` }
  }
  const r = raw as Record<string, unknown>
  if (typeof r.cost !== 'object' || r.cost === null) {
    return { ok: false, reason: `lottery[${idx}].cost missing` }
  }
  const cost = r.cost as Record<string, unknown>
  if (typeof cost.item !== 'object' || cost.item === null) {
    return { ok: false, reason: `lottery[${idx}].cost.item missing` }
  }
  const item = cost.item as Record<string, unknown>
  if (typeof item.id !== 'number') return { ok: false, reason: `lottery[${idx}].cost.item.id not number` }
  if (typeof cost.amount !== 'number') return { ok: false, reason: `lottery[${idx}].cost.amount not number` }
  if (!Array.isArray(r.boxes)) return { ok: false, reason: `lottery[${idx}].boxes not array` }
  return { ok: true, data: raw as AtlasLottery }
}

// ── fetch ヘルパー ──────────────────────────────────────────────────

async function fetchJson<T>(url: string): Promise<T> {
  console.log(`  fetch ${url}`)
  const res = await fetch(url)
  if (!res.ok) throw new Error(`fetch ${url} failed: ${res.status}`)
  return res.json()
}

// ── アイテム名マップ ─────────────────────────────────────────────────

interface AtlasItemEntry {
  id: number
  name: string
  icon: string
  type: string
  individuality?: { id: number }[]
  itemSelects?: AtlasItemSelect[]
}

/** Atlas nice_item（全件、日本語）を取得して Map<id, {name, icon, type, individuality}> を返す */
async function fetchItemMap(): Promise<ItemMap> {
  const items = await fetchJson<AtlasItemEntry[]>(`${origin}/export/${region}/nice_item.json`)
  const map: ItemMap = new Map()
  for (const item of items) {
    map.set(item.id, {
      name: item.name,
      icon: item.icon,
      type: item.type,
      individuality: (item.individuality ?? []).map(i => i.id),
      itemSelects: item.itemSelects,
    })
  }
  return map
}

interface AtlasSvtEntry {
  id: number
  name: string
  rarity: number
  face: string
  type: string
  collectionNo: number
}

/** Atlas basic_svt（全件、日本語）を取得して Map<id, {name, rarity, face, type, collectionNo}> を返す */
async function fetchSvtMap(): Promise<SvtMap> {
  const svts = await fetchJson<AtlasSvtEntry[]>(`${origin}/export/${region}/basic_svt.json`)
  const map: SvtMap = new Map()
  for (const svt of svts) {
    map.set(svt.id, {
      name: svt.name,
      rarity: svt.rarity,
      face: svt.face,
      type: svt.type,
      collectionNo: svt.collectionNo,
    })
  }
  return map
}

/**
 * Atlas nice_equip（全件）を取得する。ボーナス礼装の ☆ と通貨の対応に使う。
 * 取れなければ undefined を返し、取り込みは続ける（前の対応を引き継ぐ）。
 */
async function fetchEquips(): Promise<AtlasEquip[] | undefined> {
  console.log(`Fetching equips from ${origin}/export/${region}/nice_equip.json...`)
  try {
    const equips = await fetchJson<AtlasEquip[]>(`${origin}/export/${region}/nice_equip.json`)
    console.log(`  Loaded ${equips.length} equips`)
    return equips
  } catch (e) {
    console.warn(`  equips unavailable (${e}); bonus rarities will be kept from existing data or omitted.`)
    return undefined
  }
}

// ── 変換ロジック ────────────────────────────────────────────────────

/** AtlasLottery → EventLotteryBox[] の変換（boxIndex でグルーピング） */
function compactLotteries(
  lottery: AtlasLottery,
  itemMap: ItemMap,
): EventLotteryBox[] {
  const { cost, boxes } = lottery
  const boxIndices = [...new Set(boxes.map(b => b.boxIndex))].sort((a, b) => a - b)

  return boxIndices.map(bi => {
    const biBoxes = boxes.filter(b => b.boxIndex === bi)
    const draws = biBoxes.reduce((s, b) => s + b.maxNum, 0)
    const costPerBox = draws * cost.amount

    const contents = new Map<number, number>()
    const rareRewards: EventLotteryBox['rareRewards'] = []

    for (const box of biBoxes) {
      for (const gift of box.gifts) {
        const objType = gift.type ?? 'item'
        // 非アイテム（サーヴァント/礼装/コマンドコード）は isRare に関係なく
        // 素材(contents)に混ぜず rareRewards 側へ。contents は通常箱の素材のみに保つ。
        if (objType !== 'item' || box.isRare) {
          const meta = itemMap.get(gift.objectId)
          rareRewards.push({
            itemId: gift.objectId,
            num: gift.num * box.maxNum,
            objType,
            name: meta?.name ?? '',
            ...(meta?.icon ? { icon: meta.icon } : {}),
          })
        } else {
          contents.set(gift.objectId, (contents.get(gift.objectId) ?? 0) + gift.num * box.maxNum)
        }
      }
    }

    const selectItems = compactSelectItems([...contents.keys()], itemMap)

    return {
      boxIndex: bi,
      costPerBox,
      contents: [...contents.entries()]
        .sort(([a], [b]) => a - b)
        .map(([itemId, num]) => {
          const meta = itemMap.get(itemId)
          return {
            itemId,
            num,
            name: meta?.name ?? '',
            ...(meta?.icon ? { icon: meta.icon } : {}),
          }
        }),
      rareRewards,
      ...(selectItems.length > 0 ? { selectItems } : {}),
    }
  })
}

/** AtlasWar + drop データ → EventFarmingNode[] の変換 */
async function compactFarmingNodes(
  warIds: number[],
  itemMap: ItemMap,
): Promise<EventFarmingNode[]> {
  const nodes: EventFarmingNode[] = []

  for (const warId of warIds) {
    let war: AtlasWar
    try {
      war = await fetchJson<AtlasWar>(`${origin}/nice/${region}/war/${warId}`)
    } catch (e) {
      console.warn(`  skipping war ${warId}: ${e}`)
      continue
    }

    for (const spot of war.spots ?? []) {
      for (const q of spot.quests ?? []) {
        if (q.type !== 'event' || q.afterClear !== 'repeatLast') continue

        const phases = q.phases ?? [1]
        // Atlas は最終フェーズのドロップが最も充実している
        const lastPhase = phases[phases.length - 1] ?? 1

        let drops: EventFarmingNode['drops'] = []
        try {
          const qd = await fetchJson<AtlasQuestDetail>(
            `${origin}/nice/${region}/quest/${q.id}/${lastPhase}`
          )
          drops = compactDrops(qd.drops ?? [], itemMap)
        } catch (e) {
          console.warn(`  skipping drops for quest ${q.id}: ${e}`)
        }

        nodes.push({
          questId: q.id,
          name: q.name,
          ap: q.consume,
          ...(q.recommendLv ? { recommendLv: q.recommendLv } : {}),
          drops,
        })
      }
    }
  }

  return nodes
}

/**
 * ポイント報酬・ミッション・ポイントの品目を整形する。
 * 失敗したものは undefined にしてログに出す（イベントの取り込みは続ける）。
 */
function compactEventRewards(
  event: AtlasEvent,
  farmingNodes: EventFarmingNode[],
  itemMap: ItemMap,
): EventRewardsEntry {
  const pointRewards = tryCompact(event.rewards, r => compactPointRewards(r, itemMap))
  const missions = tryCompact(event.missions, m => compactMissions(m, itemMap))
  const pointItemId = tryCompact(farmingNodes, n => findPointItemId(n, itemMap))
  if (pointRewards === undefined) console.warn(`  point rewards unavailable for event ${event.id}`)
  if (missions === undefined) console.warn(`  missions unavailable for event ${event.id}`)
  console.log(
    `  rewards: ${pointRewards?.length ?? '-'} point rewards, ${missions?.length ?? '-'} missions, ` +
    `point item ${pointItemId ?? '-'}`
  )
  return { eventId: event.id, pointRewards, missions, pointItemId }
}

function writeOut(path: string, data: string): void {
  writeFileSync(path, data)
}

// ── メイン ────────────────────────────────────────────────────────────

async function main() {
  const outPath = process.argv[2] ?? './event_data.json'
  const existingPath = process.argv[3]
  const rewardsOutPath = process.env.EVENT_REWARDS_OUT
  const nowSec = Math.floor(Date.now() / 1000)
  const graceSec = ENDED_GRACE_DAYS * 24 * 60 * 60

  // ── マージのベース（既存 KV）を読む（任意） ──
  // ファイルが無い／読めない＝ベース未供給 → 既存なしにフォールバック（従来動作相当）。
  // ファイルはあるが非空で壊れている＝ベース供給を期待されたのに不正 → strict で
  // throw し実行を失敗させる（空配列に倒すとフェッチ分のみで KV を上書きし履歴を失う）。
  let existingEvents: EventPlannerEvent[] = []
  if (existingPath) {
    let raw = ''
    try {
      raw = readFileSync(existingPath, 'utf8')
    } catch (e) {
      console.warn(`  existing file ${existingPath} not readable (${e}); treating as none.`)
    }
    existingEvents = parseExistingEvents(raw, { strict: true })
    console.log(`Loaded ${existingEvents.length} existing event(s) from ${existingPath}`)
  }

  // ── 取り込み窓の下限: 通常は now-30日、バックフィル時は BACKFILL_SINCE ──
  const backfillSince = parseBackfillSince(process.env.BACKFILL_SINCE)
  const sinceSec = backfillSince ?? nowSec - graceSec
  if (backfillSince !== undefined) {
    console.log(
      `BACKFILL mode: lower bound = endedAt > ${backfillSince} ` +
      `(${new Date(backfillSince * 1000).toISOString()})`
    )
  }

  console.log(`Fetching item map from ${origin}/export/${region}/nice_item.json...`)
  const itemMap = await fetchItemMap()
  console.log(`  Loaded ${itemMap.size} items`)

  // 交換所のサーヴァント扱いの品目（種火・フォウくん・礼装など）の名前・レア度・アイコン。
  // 取れなくても交換所の見出しを名前にして取り込みを続ける。
  console.log(`Fetching svt map from ${origin}/export/${region}/basic_svt.json...`)
  let svtMap: SvtMap | undefined
  try {
    svtMap = await fetchSvtMap()
    console.log(`  Loaded ${svtMap.size} svts`)
  } catch (e) {
    console.warn(`  svt map unavailable (${e}); servant shop items will use shop entry names.`)
  }

  const equips = await fetchEquips()

  console.log(`Fetching ${origin}/export/${region}/basic_event.json...`)
  const basicEvents = await fetchJson<BasicEvent[]>(
    `${origin}/export/${region}/basic_event.json`
  )

  // 対象フィルタ: eventQuest 型 & endedAt > 下限（通常 now-30日／バックフィル時は指定下限）
  const targets = basicEvents.filter(
    e => e.type === 'eventQuest' && e.endedAt > sinceSec
  )
  console.log(
    `Found ${targets.length} eventQuest event(s) to fetch within window ` +
    `(now=${nowSec}, since=${sinceSec})`
  )

  const results: EventPlannerEvent[] = []
  const rewardsEntries: EventRewardsEntry[] = []

  for (const [idx, basic] of targets.entries()) {
    console.log(`\n[${idx + 1}/${targets.length}] Processing event ${basic.id} "${basic.name}"...`)
    let rawEvent: unknown
    try {
      rawEvent = await fetchJson<unknown>(`${origin}/nice/${region}/event/${basic.id}`)
    } catch (e) {
      console.warn(`  skip: fetch failed: ${e}`)
      continue
    }

    const validated = validateAtlasEvent(rawEvent)
    if (!validated.ok) {
      console.warn(`  skip: validation failed: ${validated.reason}`)
      continue
    }
    const event = validated.data

    // lotteries のバリデーション
    const validLotteries: AtlasLottery[] = []
    for (let i = 0; i < event.lotteries.length; i++) {
      const vl = validateLottery(event.lotteries[i], i)
      if (!vl.ok) {
        console.warn(`  lottery[${i}] validation failed: ${vl.reason} — skipping lottery`)
        continue
      }
      validLotteries.push(vl.data)
    }

    // イベントの通貨とボーナスの対応は Atlas の順の品目から決め、保存はゲーム内の順にする
    const atlasOrderShop = compactShop(event.shop, itemMap, svtMap)
    const shop = compactShop(sortShopByPriority(event.shop), itemMap, svtMap)

    const decision = decideEventImport(event.lotteries.length, validLotteries.length, atlasOrderShop, itemMap)
    if (decision.kind === 'skip') {
      console.log(`  skip: ${decision.reason}`)
      continue
    }

    if (decision.kind === 'shop') {
      const farmingNodes = await compactFarmingNodes(event.warIds, itemMap)
      const shopEvent = attachBonusRarities(
        {
          id: event.id,
          name: event.name,
          type: event.type,
          startedAt: event.startedAt,
          endedAt: event.endedAt,
          currency: decision.currency,
          unlimitedBoxes: decision.unlimitedBoxes,
          lotteries: decision.lotteries,
          shop,
          farmingNodes,
        },
        equips,
        itemMap,
        existingEvents,
        atlasOrderShop,
      )
      results.push(shopEvent)
      rewardsEntries.push(compactEventRewards(event, farmingNodes, itemMap))
      console.log(
        `  ok (shop only): ${shop.length} shop items, ${farmingNodes.length} farming nodes, ` +
        `bonus rarities ${JSON.stringify(shopEvent.bonusRarities)}`
      )
      continue
    }

    // currency は最初のロトから取得（複数ロトの場合は同じ通貨を前提）
    const firstLot = validLotteries[0]
    const currency: EventCurrency = {
      id: firstLot.cost.item.id,
      name: firstLot.cost.item.name,
      icon: firstLot.cost.item.icon ?? '',
    }

    // ロトの全 boxIndex を結合して lotteries に格納
    // 複数ロトがある場合は最初の1つのみ対応（MVP スコープ）
    const lotteries = compactLotteries(firstLot, itemMap)

    const farmingNodes = await compactFarmingNodes(event.warIds, itemMap)

    results.push({
      id: event.id,
      name: event.name,
      type: event.type,
      startedAt: event.startedAt,
      endedAt: event.endedAt,
      currency,
      // limited=false（最終箱が無限ループ）のとき箱数上限を解放する。
      // Atlas で未指定なら無限ループ扱い（FGO の箱ガチャの既定挙動）。
      unlimitedBoxes: firstLot.limited === false || firstLot.limited === undefined,
      lotteries,
      shop,
      farmingNodes,
    })
    rewardsEntries.push(compactEventRewards(event, farmingNodes, itemMap))

    console.log(
      `  ok: ${lotteries.length} boxes, ${shop.length} shop items, ${farmingNodes.length} farming nodes`
    )
  }

  // basic_event.json 自体が空なら Atlas 側の障害の可能性が高い。既存 KV を
  // 空書きで壊さないよう失敗扱いにする（毎日の cron でも本当の異常は赤くする）。
  if (basicEvents.length === 0) {
    throw new Error('Refusing to write: basic_event.json was empty (likely upstream issue)')
  }

  // ポイント報酬・ミッションはイベントごとのキーなのでマージ不要。event_data_json 側の
  // 途中終了（変化なし・0件）に関係なく書く。
  if (rewardsOutPath) {
    const rows = buildEventRewardsRows(rewardsEntries, nowSec)
    writeOut(rewardsOutPath, JSON.stringify(rows))
    console.log(
      `Wrote ${rows.length} event_rewards row(s) to ${rewardsOutPath} ` +
      `(${rewardsEntries.length - rows.length} skipped) ` +
      `[${rows.map(r => r.key + '=' + r.value.length + 'B').join(', ')}]`
    )
  }

  // 蓄積マージ: 既存 + 今回フェッチを id upsert（過去イベントは温存）。
  const merged = mergeEvents(existingEvents, results)

  if (merged.length === 0) {
    // 既存も今回も 0 件（初回・完全空）。従来どおりファイル未書き込みで no-op。
    console.log(
      `No events at all (fetched 0, existing 0). Leaving KV untouched and exiting successfully.`
    )
    return
  }

  if (eventsUnchanged(existingEvents, merged)) {
    // マージ結果が既存と同一。不要 put を避けるためファイルを書かずスキップ
    // （ワークフローが `if -f` で put を飛ばし、既存 KV を温存する）。
    console.log(
      `Merge result identical to existing (${merged.length} event(s), ` +
      `${results.length} fetched, none changed). Skipping write.`
    )
    return
  }

  const output: EventData = {
    events: merged,
    updatedAt: nowSec,
  }

  writeOut(outPath, JSON.stringify(output))
  console.log(
    `\nWrote ${merged.length} event(s) to ${outPath} ` +
    `(${results.length} fetched, +${merged.length - existingEvents.length} net new, ` +
    `${JSON.stringify(output).length} bytes)`
  )
}

main().catch(e => {
  console.error(e)
  process.exit(1)
})
