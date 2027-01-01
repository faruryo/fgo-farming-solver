import type { ClassName } from '../../interfaces/atlas-academy'
import type { IdRegistry } from './stable-ids'

export interface Item {
  category: string
  name: string
  id: string
  largeCategory?: string
  shortName?: string
  icon?: string
  /** Atlas Academy のアイテムID。育成計算機(material/result・所持数)と同じID空間で連動するために保持。 */
  atlasId?: number
}

export interface Enemy {
  name: string
  className: string
  hp: number
  attribute: string
}

export interface Wave {
  enemies: Enemy[]
}

export interface Quest {
  area: string
  ap: number
  name: string
  id: string
  section: string
  aaQuestId?: number
  waveCount?: number
  /** 新規ID割当日（ISO 8601 日付）。id_registry から射影。NEW バッジ判定に使う。 */
  addedAt?: string
}

export interface DropRate {
  quest_id: string
  item_id: string
  drop_rate: number
}

export type CampaignCalcType = 'multiplication' | 'fixedValue' | 'addition' | 'none'

export interface Campaign {
  id: number
  calcType: CampaignCalcType
  value: number
  validFrom: number
  validTo: number
  questIds: string[]
}

export interface MasterData {
  items: Item[]
  quests: Quest[]
  drop_rates: DropRate[]
  campaigns: Campaign[]
  /**
   * 短縮IDの世代間安定化のための append-only な採番レジストリ。
   * 更新ワーカーが前回公開ペイロードから引き継ぎ、同一対象に同一IDを割り当て続ける。
   * 既存消費者（lib/get-drops.ts 等）には不可視（後方互換）。
   */
  id_registry?: IdRegistry
}

// ── Event / Lottery planner types ───────────────────────────────────

/**
 * イベント通貨アイテム。Atlas Academy のアイテム ID を使用（atlasId 空間）。
 */
export interface EventCurrency {
  /** Atlas Academy item id */
  id: number
  name: string
  icon: string
}

/**
 * 1箱分（1 boxIndex 分）のロトボックス情報。
 * 11箱ロトなら boxIndex 0 〜 10 に相当する。
 */
export interface EventLotteryBox {
  /** 箱ラウンドインデックス（0 始まり）。 */
  boxIndex: number
  /** 1箱を開けるのに必要なイベント通貨の合計数。 */
  costPerBox: number
  /** 箱確定報酬の集計（素材。レア報酬は rareRewards に分離）。 */
  contents: { itemId: number; num: number; name: string; icon?: string }[]
  /**
   * レアボックス報酬。素材なら充当計算に含める。
   * サーヴァント/礼装/コマンドコード（objType で判定）は別バッジ表示する。
   */
  rareRewards: { itemId: number; num: number; objType: string; name: string; icon?: string }[]
  /** 箱から出る選択式アイテム（交換券）。1枚で options のどれか1つを選べる。旧データには無い。 */
  selectItems?: { itemId: number; options: { itemId: number; num: number; name: string; icon?: string }[] }[]
}

/**
 * 交換所の1エントリー（payType='eventItem' で、purchaseType='item' または 'servant' のもの）。
 * purchaseType='servant'（種火・フォウくん・礼装など）は kind='svt' を持ち、itemId は svt の番号。
 */
export interface EventShopItem {
  /** 獲得物の番号。アイテムなら Atlas Academy item id、kind='svt' なら svt id。 */
  itemId: number
  /** 獲得物がサーヴァント扱い（種火・フォウくん・礼装など）のとき 'svt'。無ければアイテム。 */
  kind?: 'svt'
  /** 獲得物のレア度（kind='svt' で取得できたときのみ）。 */
  rarity?: number
  /** 礼装の図鑑番号（kind='svt' の礼装で取得できたときのみ。旧 KV データには無い）。Atlas Academy DB の礼装ページに使う。 */
  collectionNo?: number
  /** 1回の購入で得られる個数（Atlas setNum）。 */
  qty: number
  /** 対価となるイベント通貨の Atlas Academy item id。 */
  costItemId: number
  /** 1回の購入に必要な通貨量。 */
  costAmount: number
  /** 購入上限（在庫数）。 */
  limitNum: number
  /** アイテム名（UI 表示用。旧 KV データとの後方互換のためオプショナル）。 */
  name?: string
  /** アイテムアイコン URL（UI 表示用。オプショナル）。 */
  icon?: string
  /** 対価の通貨の表示名（旧 KV データには無い）。 */
  costName?: string
  /** 対価の通貨のアイコン URL（旧 KV データには無い）。 */
  costIcon?: string
}

/**
 * 周回ノード（farmable quest）とそのドロップ情報。
 */
export interface EventFarmingNode {
  /** Atlas Academy quest id。 */
  questId: number
  name: string
  /** AP 消費。 */
  ap: number
  /** 推奨レベル（"90+"、"90++" など）。取り込み直す前のデータには無い。 */
  recommendLv?: string
  /**
   * 1周あたり期待ドロップ数。
   * Atlas ドロップデータ（dropCount / runs * num）から算出。
   * 新規イベント序盤は空配列（手入力フォールバック用）。
   * countPerRun は1周あたりのドロップ回数（dropCount / runs）。取り込み直す前のデータには無い。
   */
  drops: { itemId: number; perRun: number; countPerRun?: number; name?: string; icon?: string }[]
}

/**
 * コンパクト化されたイベントデータ（KV `event_data_json` の1エントリー）。
 * ロト（ボックス）型イベントと、ロトの無い交換所イベント（lotteries が空）を対象とする。
 */
export interface EventPlannerEvent {
  /** Atlas Academy event id。 */
  id: number
  name: string
  /** Atlas Academy event type（"eventQuest" 等）。 */
  type: string
  /** 開催開始 Unix timestamp（秒）。 */
  startedAt: number
  /** 開催終了 Unix timestamp（秒）。 */
  endedAt: number
  /**
   * ロトで使用するイベント通貨。
   * ロトの無いイベントでは交換所の最初のアイテムの品目（無ければ最初のサーヴァント扱いの品目）の対価の通貨（箱計画では使わない）。
   */
  currency: EventCurrency
  /**
   * 最終箱が無限ループするか（Atlas lottery.limited === false）。
   * true のとき目標箱数は箱種類数（lotteries.length）を超えて指定でき、
   * 超過分は最終箱の cost / contents の繰り返しとして計算する。
   */
  unlimitedBoxes: boolean
  /**
   * ロトボックスの箱ラウンドごとの情報（boxIndex 昇順）。
   * 11箱ロトなら 11 要素。
   */
  lotteries: EventLotteryBox[]
  /** 交換所のエントリー（payType='eventItem' で、purchaseType='item' または 'servant' のもの）。 */
  shop: EventShopItem[]
  /** イベント周回ノード。 */
  farmingNodes: EventFarmingNode[]
  /**
   * ボーナス礼装の ☆ と交換所の通貨の対応（ロトの無い交換所イベントのみ）。
   * 項目が無いのは対応を取り込む前のデータ、空の配列は対応が1つも無いことを表す。
   */
  bonusRarities?: EventBonusRarity[]
}

/**
 * ボーナス礼装の ☆ と、その ☆ の礼装がドロップを増やす交換所の通貨・その ☆ の礼装・礼装1枚あたりの +N。
 * `bonus` は、その ☆ の礼装すべてで無凸（condLimitCount 0）と凸（4）の AddCount がそろって取れたときだけ持つ。
 */
export interface EventBonusRarity {
  rarity: 3 | 4 | 5
  itemId: number
  craftEssences: EventBonusCraftEssence[]
  bonus?: { base: number; max: number }
}

/** ボーナス礼装の1種（Atlas nice_equip の id・名前・face の URL）。 */
export interface EventBonusCraftEssence {
  id: number
  name: string
  face?: string
}

/**
 * KV `event_data_json` のルート構造。
 */
export interface EventData {
  /** ロト型イベントの一覧（開催中＋直近終了を含む）。 */
  events: EventPlannerEvent[]
  /** この KV が最後に更新された Unix timestamp（秒）。 */
  updatedAt: number
}

/**
 * ポイント報酬・ミッション報酬の1品目。
 * objType は Atlas gift の type（item / servant / commandCode 等）。名前とアイコンはアイテムのみ。
 */
export interface EventGift {
  objType: string
  itemId: number
  num: number
  name?: string
  icon?: string
}

/** ポイント報酬の1段（累計ポイントの昇順で並ぶ）。 */
export interface EventPointReward {
  /** 必要な累計ポイント。 */
  point: number
  gifts: EventGift[]
}

/** ミッション（表示順で並ぶ）。 */
export interface EventMission {
  id: number
  dispNo: number
  /** Atlas mission type（event 等）。 */
  type: string
  /** 表示名。 */
  name: string
  gifts: EventGift[]
  /** 達成の条件（missionProgressType が clear のものだけ）の要点。 */
  conds: {
    condType: string
    targetIds: number[]
    targetNum: number
    details?: { missionCondType: number; targetIds: number[] }[]
  }[]
}

/**
 * KV `event_rewards:<イベント ID>` の値。
 * イベントページだけが読む（一覧・ダッシュボード・通知は読まない）。
 */
export interface EventRewards {
  pointRewards: EventPointReward[]
  missions: EventMission[]
  /** イベントポイントの品目 ID（周回ドロップに eventPoint が無ければ無し）。 */
  pointItemId?: number
  /** 書き出した Unix timestamp（秒）。 */
  updatedAt: number
}

export interface DashboardCampaignInfo {
  target: string
  calcType: string
  value: number
  targetIds?: number[]
}

export interface DashboardEvent {
  id: number
  name: string
  /**
   * バナー画像 URL。`type=questCampaign` などのバナーレスイベントでは `null`。
   * EventSection はバナーあり、CampaignSection はバナーレスをそれぞれフィルタする。
   */
  banner: string | null
  startedAt: number
  endedAt: number
  shopFinishedAt: number
  type: string
  drops: { id: number; name: string; icon: string }[]
  /**
   * Atlas Academy `event.campaigns` の主要フィールドのみを保持。
   * バナーレスキャンペーンを CampaignSection で分類するために使う。
   */
  campaigns?: DashboardCampaignInfo[]
  /** Atlas Academy `event.campaignQuests` の件数 (`isExcepted=true` を含む生件数)。 */
  campaignQuestsCount?: number
  /**
   * ボックスガチャ(抽選 `lotteries`)を持つイベントか。
   * ダッシュボードの「ボックス計画」導線を出すのはこれが true のときだけ。
   * 旧 KV データには無いため optional（未定義時は導線を出さない安全側）。
   */
  hasLottery?: boolean
}

export interface DashboardGacha {
  id: number
  name: string
  banner: string
  openedAt: number
  closedAt: number
  /** className は旧 KV データと、サーヴァントの一覧に無い ID では付かない。 */
  pickupServants: { id: number; name: string; rarity: number; face: string; className?: ClassName }[]
}

export interface RecentServant {
  id: number
  name: string
  rarity: number
  face: string
  releasedAt: number
  collectionNo: number
}

export interface PodFreePeriod {
  /** Source event id (Atlas Academy event.id), useful for deduplication & debugging. */
  id: number
  name: string
  startedAt: number
  endedAt: number
  /** Target quests projected into our app-internal short quest ID space. */
  questIds: string[]
}

export interface DashboardMeta {
  events: DashboardEvent[]
  gachas: DashboardGacha[]
  recentServants: RecentServant[]
  updatedAt: number
  /**
   * "ストーム・ポッド消費なし" キャンペーン期間。Atlas Academy 上で event name に
   * 「ストーム・ポッド消費なし」を含む `questCampaign` から抽出する。
   * 旧データとの後方互換のためオプショナル。
   */
  podFreePeriods?: PodFreePeriod[]
}
