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

export type NpCard = 'buster' | 'arts' | 'quick'

export type NpAttack = {
  /** all: 全体 / one: 単体 */
  range: 'all' | 'one'
  /** 宝具1〜5 の、攻撃力に掛ける倍率（カード・クラスの補正と、自分のスキルの強化を含む） */
  power: number[]
}

export type ServantNp = {
  name: string
  className: ClassName
  rarity: number
  /** 再臨の上限 Lv から Lv120 までの攻撃力（先頭が上限 Lv） */
  atk: number[]
  /** 攻撃宝具。強化前後は強化後だけ。カードや範囲が違う宝具は別々に持つ。補助宝具だけなら空 */
  attacks: NpAttack[]
  /**
   * 特攻の相手と、宝具1〜5 の倍率（宝具とスキルを掛けた値）。
   * クラスへの特攻は、そのクラスの相手なら必ず乗るので `enemyClass` を付けて見分ける
   */
  specials: { target: string; rates: number[]; enemyClass?: EnemyClass }[]
  /** 味方にも掛かる強化。boost は宝具の威力の倍率、charge は味方に渡す NP（%） */
  party: { boost: number; charge: number; card: NpCard | null }
  /** 補助宝具の、宝具Lv で伸びる効果と、宝具1〜5 の値（%） */
  support: { name: string; values: number[] }[]
}

/** 作り方を変えたら上げる。前回の値と違えば、元のデータが変わっていなくても作り直す */
export const SERVANT_NP_VERSION = 2

export type ServantNpData = {
  version?: number
  /** サーヴァントの ID → 宝具のデータ */
  servants: Record<string, ServantNp>
  /** 攻撃側のクラス → 相手のクラス → 相性の倍率 */
  affinity: Record<string, Record<EnemyClass, number>>
  /** `nice_servant` の応答の ETag（条件付きの取得の目印） */
  etag: string | null
  updatedAt: string
}
