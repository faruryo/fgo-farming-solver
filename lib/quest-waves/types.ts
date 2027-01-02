/**
 * 高難度クエストの敵のデータ。更新ジョブ（phase.ts）が作って KV に置き、`/api/quest-waves` がそのまま返す。
 */

/** `MASTER_DATA` の KV のキー */
export const QUEST_WAVES_KEY = 'quest_waves'

/** KV の値が無い環境で読む、git に入れないローカルのファイル（repo の根からの相対パス） */
export const QUEST_WAVES_LOCAL_PATH = 'cache/quest-waves.json'

/** 作り方を変えたら上げる。前回の値と違えば、時間によらず全部取り直す */
export const QUEST_WAVES_VERSION = 1

export type WaveEnemy = { hp: number; className: string; attribute: string; traits: number[] }

/** `group` はイベント名か、クエスト効率の `area` */
export type WaveQuest = { id: number; name: string; group: string; waves: WaveEnemy[][] }

export type QuestWavesData = { version: number; quests: WaveQuest[]; updatedAt: string }
