export type Params = {
  objective: string
  items: { [key: string]: number }
  quests: string[]
  /** 余剰ストックを含めた実効目標で解いたか(既定 false・未設定は false 扱い)。 */
  stockIncluded?: boolean
  /** ストーム・ポッド消費クエストの合計周回上限(0以上の整数。未指定は無制限)。 */
  maxPods?: number
}

export type SolveOptions = {
  applyCampaigns?: boolean
  /** Reference time (Unix seconds) for campaign validity filtering. Defaults to current time. */
  nowSec?: number
  /** ストーム・ポッド消費なし期間中のクエスト ID 集合。該当クエストはポッド消費 0 として扱う。 */
  podFreeQuestIds?: ReadonlySet<string>
}
export type Quest = {
  id: string
  section: string
  area: string
  name: string
  ap: number
  lap: number
  aaQuestId?: number
}
export type Item = { id: string; category: string; name: string; count: number }
export type DropRate = {
  quest_id: string
  quest_name: string
  item_id: string
  item_name: string
  drop_rate: number
}
export type Result = {
  params: Params
  quests: Quest[]
  items: Item[]
  drop_rates: DropRate[]
  total_lap: number
  total_ap: number
  /** ポッド消費クエストの切り上げ後合計周回数（＝必要ストーム・ポッド数）。旧保存データでは未設定。 */
  total_pods?: number
  /** 端数切り上げの結果、合計ポッド消費が maxPods 上限を超えた場合に true。 */
  pod_budget_exceeded_by_rounding?: boolean
  skipped_items?: string[]
}

export type BothResult = {
  ap: Result
  lap: Result
}

export const isBothResult = (r: Result | BothResult): r is BothResult =>
  'ap' in r && 'lap' in r
