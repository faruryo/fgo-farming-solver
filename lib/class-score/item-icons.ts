import { getItemIconUrl } from '../get-item-icon-url'
import type { MaterialCatalogItem } from '../material-catalog'

export type ItemIconUrlOf = (id: string) => string

/**
 * 素材の一覧から、アイテム ID で画像の URL を引く関数を作る純関数。
 * 盤面の ID は文字列、一覧の ID は数値なので文字列にそろえて引く。
 * 一覧に無い ID と、一覧が無いあいだは空文字を返す。
 */
export const createItemIconUrlOf = (
  items: MaterialCatalogItem[] | undefined,
): ItemIconUrlOf => {
  const icons = new Map((items ?? []).map((item) => [String(item.id), item.icon]))
  return (id) => getItemIconUrl(icons.get(id))
}
