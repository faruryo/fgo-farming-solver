import { getAllClassBoards } from './board-loader'
import { CLASS_SCORE_BOARDS } from './data'

const buildItemNameMap = (): Map<string, string> => {
  const names = new Map<string, string>()
  for (const def of Object.values(CLASS_SCORE_BOARDS)) {
    for (const it of [...def.materials, ...def.pieces, ...def.monuments, ...def.specialItems]) {
      names.set(it.id, it.name)
    }
  }
  for (const boardData of Object.values(getAllClassBoards())) {
    for (const sq of boardData.squares) {
      for (const it of sq.items) {
        if (!names.has(it.id)) names.set(it.id, it.name)
      }
    }
  }
  return names
}

const ITEM_NAMES = buildItemNameMap()

/** クラススコアで使うアイテムの名前を ID で引く。素材の一覧を取得できなくても引ける。 */
export const getClassScoreItemName = (id: string): string => ITEM_NAMES.get(id) ?? id
