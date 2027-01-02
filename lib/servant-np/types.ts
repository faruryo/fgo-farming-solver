/**
 * 宝具を重ねる価値の判定に使う、サーヴァントごとの宝具のデータ。
 * 更新ジョブ（phase.ts）が `nice_servant` から作って KV に置き、`/api/servant-np` がそのまま返す。
 */
import type { ClassName } from '../../interfaces/atlas-academy'

/** `MASTER_DATA` の KV のキー */
export const SERVANT_NP_KEY = 'servant_np'

/** KV の値が無い環境で読む、git に入れないローカルのファイル（repo の根からの相対パス） */
export const SERVANT_NP_LOCAL_PATH = 'cache/servant-np.json'

/** 相手のクラス（先頭の7つが七騎士） */
export const ENEMY_CLASSES = [
  'saber',
  'archer',
  'lancer',
  'rider',
  'caster',
  'assassin',
  'berserker',
  'ruler',
  'avenger',
  'moonCancer',
  'alterEgo',
  'foreigner',
  'pretender',
] as const
export type EnemyClass = (typeof ENEMY_CLASSES)[number]

/** クラスを表す特性 ID */
export const CLASS_TRAITS = new Map<number, EnemyClass>([
  [100, 'saber'], [101, 'lancer'], [102, 'archer'], [103, 'rider'], [104, 'caster'], [105, 'assassin'],
  [106, 'berserker'], [108, 'ruler'], [109, 'alterEgo'], [110, 'avenger'], [115, 'moonCancer'],
  [117, 'foreigner'], [120, 'pretender'],
])

export type NpCard = 'buster' | 'arts' | 'quick'

export type NpAttack = {
  /** all: 全体 / one: 単体 */
  range: 'all' | 'one'
  /** 宝具1〜5 の、攻撃力に掛ける倍率（カード・クラスの補正、自分のスキルの強化、宝具の色ごとの味方の強化を含む）。道中で使う */
  power: number[]
  /** `power` に礼装の宝具威力を足した、最終の値。`final*` は版3のデータに無いので省略可 */
  finalPower?: number[]
  /** `power` と `finalPower` の内訳。版4までのデータには無い */
  parts?: NpParts
}

export type NpParts = {
  card: NpCard
  /** 宝具1〜5 の、宝具そのものの倍率（6 は 600%） */
  np: number[]
  cardRate: number
  classRate: number
  /** 自分 / 味方 */
  attack: { self: number; ally: number }
  cardPower: { self: number; ally: number }
  /** essence は最終だけに足す礼装の分 */
  npPower: { self: number; essence: number }
}

export type ServantNp = {
  name: string
  className: ClassName
  rarity: number
  /** 天地人（human / sky / earth / star / beast） */
  attribute: string
  /** 再臨の上限 Lv から Lv120 までの攻撃力（先頭が上限 Lv） */
  atk: number[]
  /** 攻撃宝具。強化前後は強化後だけ。カードや範囲が違う宝具は別々に持つ。補助宝具だけなら空 */
  attacks: NpAttack[]
  /**
   * 特攻の相手と、宝具1〜5 の倍率（宝具とスキルを掛けた値）。
   * クラスへの特攻は、そのクラスの相手なら必ず乗るので `enemyClass` を付けて見分ける
   */
  specials: { target: string; rates: number[]; finalRates?: number[]; enemyClass?: EnemyClass }[]
  /**
   * 敵の特性と照らすための特攻。相手は特性の番号で、「300&303」はすべて、「!2076」は持たないこと。
   * `np` は宝具の特攻の、宝具1〜5 の倍率。当てはまるいちばん高いものだけを掛ける。
   * `skill` は強化1つにつき1要素で、`anyOf` のどれかに当てはまれば `add`（最終は `finalAdd`）が1回だけ乗る。合計して `1 + 合計` を掛ける。
   * 攻撃宝具がすべて Buster の騎の `skill` には、味方が付ける特攻も入る（`specials` には入れない）
   */
  versus: { np: { trait: string; rates: number[] }[]; skill: { anyOf: string[]; add: number; finalAdd?: number }[] }
  /** 味方にも掛かる強化。boost は宝具の威力の倍率、charge は味方に渡す NP（%） */
  party: { boost: number; charge: number; card: NpCard | null }
  /** 補助宝具の、宝具Lv で伸びる効果と、宝具1〜5 の値（%） */
  support: { name: string; values: number[] }[]
}

/** 作り方を変えたら上げる。前回の値と違えば、元のデータが変わっていなくても作り直す */
export const SERVANT_NP_VERSION = 5
/** 画面が件数を出せるいちばん古い版。版4は内訳（`parts`）が無いだけで、計算は同じ */
export const SERVANT_NP_OLDEST_VERSION = 4

export type ServantNpData = {
  version?: number
  /** サーヴァントの ID → 宝具のデータ */
  servants: Record<string, ServantNp>
  /** 攻撃側のクラス → 相手のクラス → 相性の倍率。13クラスのほかは、倍率が 1 でない相手だけ持つ */
  affinity: Record<string, Record<EnemyClass, number> & Record<string, number>>
  /** 攻撃側の天地人 → 相手の天地人 → 相性の倍率 */
  attributeAffinity: Record<string, Record<string, number>>
  /** `nice_servant` の応答の ETag（条件付きの取得の目印） */
  etag: string | null
  updatedAt: string
}
