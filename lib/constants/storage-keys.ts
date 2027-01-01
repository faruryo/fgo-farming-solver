/**
 * Central registry for localStorage keys used throughout the application.
 *
 * NOTE: Historical typos (such as `posession`) are intentionally preserved
 * in their string values to ensure backward-compatibility with users' existing
 * local storage data and Cloudflare D1 cloud-sync snapshots.
 */
export const STORAGE_KEYS = {
  // Sync-targeted core user state
  MATERIAL: 'material',
  MATERIAL_RESULT: 'material/result',
  POSSESSION: 'posession',
  INPUT: 'input',
  OBJECTIVE: 'objective',
  ITEMS: 'items',
  QUESTS: 'quests',
  EXCLUDED_QUESTS: 'excludedQuests',
  HALF_DAILY_AP: 'halfDailyAp',
  DROP_MERGE_METHOD: 'dropMergeMethod',
  FARMING_RESULTS: 'farming/results',
  DROP_RATE_KEY: 'dropRateKey',
  DROP_RATE_STYLE: 'dropRateStyle',
  SURPLUS_THRESHOLD: 'efficiency/surplusThreshold',
  STOCK_ENABLED: 'efficiency/stockEnabled',
  STOCK_BUFFER: 'efficiency/stockBuffer',
  FARMING_PURPOSE: 'efficiency/farmingPurpose',
  MASTER_LEVEL: 'masterLevel',
  CLASS_SCORE: 'classScore',
  TODO_STATE: 'todoState',
  TODO_SETTINGS: 'todoSettings',
  BOND_TRACKER: 'bondTracker',
  /** 所持サーヴァントの Lv・宝具Lv（サーヴァントの ID ごと）。スクリーンショットから取り込む */
  SERVANT_LEVELS: 'servantLevels',

  // Local/UI-only state and metadata
  /**
   * 育成ぶんの必要数（サーヴァント育成だけ。クラススコアぶんは含めない）。
   * 同期されるサーヴァントの状態から各端末で求め直す導出値なのでクラウド同期しない。
   * 旧 `material/result` は育成ぶんとクラススコアぶんが混ざった値で、移行前のデータを読むためだけに残す。
   */
  MATERIAL_SERVANT_RESULT: 'material/servant-result',
  TRACKING_MODE: 'material/tracking-mode',
  TRACKING_SUGGEST_DISMISSED: 'material/tracking-suggest-dismissed',
  MOCK_CLOUD: 'fgo_mock_cloud_data',
  AUTO_SYNC: 'fgo_auto_sync_enabled',
  LOCAL_METADATA: 'fgo_sync_metadata',
  PUSH_ENABLED: 'fgo_push_enabled',
  /** 育成計画ページの絞り込みと並び順。端末ごとの見え方なのでクラウド同期しない。 */
  MATERIAL_VIEW: 'material/view',
  MATERIAL_SELECTION_ADVISOR: 'material/selection-advisor-config',
  EVENT_CRAFT_ADVISOR: 'material/event-craft-advisor-config',
  DASHBOARD_NEAR_GOAL_SORT_MODE: 'dashboard.nearGoal.sortMode',
  DASHBOARD_RECOMMENDED_QUEST_SORT_MODE: 'dashboard.recommendedQuest.sortMode',
  DASHBOARD_HIDE_COMPLETED_EVENTS: 'dashboard.eventSection.hideCompleted',
  EVENTS_GOLDEN_FRUIT: 'events/goldenFruit',
  EVENTS_SHOP_WANTED_ITEMS: 'events/shopWantedItems',
  /** 交換所の周回計算の入力。後ろにイベント ID を付けてイベントごとに保存する（`eventShopInputsKey`）。 */
  EVENTS_SHOP_INPUTS_PREFIX: 'events/shopInputs/',
  /** 箱計画の入力。イベント ID をキーにした object で持つ。端末だけに置き、クラウド同期しない（同期はキーの値を丸ごと置き換えるため、別の端末の別イベントの入力を消してしまう）。 */
  EVENTS_BOX_PLAN: 'events/boxPlan',
  /** ガチャおすすめで選んでいる区画（ピックアップ召喚か福袋）。端末ごとの見え方なのでクラウド同期しない。 */
  GACHA_TAB: 'gacha/tab',
  /** 召喚で「ほしい」と印を付けたサーヴァント（ID → true）。召喚の期間だけ使う入力なので、端末だけに置く。 */
  GACHA_WANTED: 'gacha/wanted',
  LUCKY_BAG_SORT_MODE: 'luckyBag/sortMode',
  /** 宝具を重ねたい順の比べ方（役割・バーサーカー・未入力の扱い） */
  LUCKY_BAG_NP_VIEW: 'luckyBag/npView',
  /** 「重ねなくていい」と印を付けたサーヴァント（ID → true） */
  LUCKY_BAG_NP_SKIP: 'luckyBag/npSkip',
  FARMING_RESULT_DEFAULT_PUBLIC: 'farming/defaultPublic',
  FARMING_MAX_PODS: 'farming/maxPods',

  // Quest efficiency filters
  QUEST_EFFICIENCY_SHORTAGE_ONLY: 'quests/efficiency/shortageOnly',
  QUEST_EFFICIENCY_INCLUDE_SKILL_STONES: 'quests/efficiency/includeSkillStones',
  QUEST_EFFICIENCY_INCLUDE_PIECES: 'quests/efficiency/includePieces',
  QUEST_EFFICIENCY_DENOMINATOR: 'quests/efficiency/denominator',
  QUEST_EFFICIENCY_INCLUDE_QP: 'quests/efficiency/includeQp',
  QUEST_EFFICIENCY_INCLUDE_BOND: 'quests/efficiency/includeBond',
  QUEST_EFFICIENCY_INCLUDE_EXP: 'quests/efficiency/includeExp',
  QUEST_EFFICIENCY_SHOW_LOW_KANNI: 'quests/efficiency/showLowKanni',
  QUEST_EFFICIENCY_EXCLUDE_POD_QUESTS: 'quests/efficiency/excludePodQuests',
} as const

/** 交換所の周回計算の入力（交換回数・所持数・ボーナス）を保存するイベントごとのキー。端末だけに置き、クラウド同期しない。 */
export const eventShopInputsKey = (eventId: number): string => `${STORAGE_KEYS.EVENTS_SHOP_INPUTS_PREFIX}${eventId}`

export type StorageKey = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS]

/**
 * Keys synchronized to the cloud.
 */
export const CLOUD_SYNC_KEYS = [
  STORAGE_KEYS.MATERIAL,
  STORAGE_KEYS.MATERIAL_RESULT,
  STORAGE_KEYS.POSSESSION,
  STORAGE_KEYS.INPUT,
  STORAGE_KEYS.OBJECTIVE,
  STORAGE_KEYS.ITEMS,
  STORAGE_KEYS.QUESTS,
  STORAGE_KEYS.EXCLUDED_QUESTS,
  STORAGE_KEYS.HALF_DAILY_AP,
  STORAGE_KEYS.DROP_MERGE_METHOD,
  STORAGE_KEYS.FARMING_RESULTS,
  STORAGE_KEYS.DROP_RATE_KEY,
  STORAGE_KEYS.DROP_RATE_STYLE,
  STORAGE_KEYS.SURPLUS_THRESHOLD,
  STORAGE_KEYS.STOCK_ENABLED,
  STORAGE_KEYS.STOCK_BUFFER,
  STORAGE_KEYS.FARMING_PURPOSE,
  STORAGE_KEYS.MASTER_LEVEL,
  STORAGE_KEYS.CLASS_SCORE,
  STORAGE_KEYS.TODO_STATE,
  STORAGE_KEYS.TODO_SETTINGS,
  STORAGE_KEYS.BOND_TRACKER,
  STORAGE_KEYS.EVENTS_SHOP_WANTED_ITEMS,
  STORAGE_KEYS.SERVANT_LEVELS,
] as const

export type CloudSyncKey = (typeof CLOUD_SYNC_KEYS)[number]

const CLOUD_SYNC_KEY_SET = new Set<string>(CLOUD_SYNC_KEYS)

export const isCloudSyncKey = (key: string): key is CloudSyncKey =>
  CLOUD_SYNC_KEY_SET.has(key)
