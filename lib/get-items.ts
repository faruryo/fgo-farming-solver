import { Item } from '../interfaces/atlas-academy'
import { orderBy } from '../utils/order-by'
import { fetchJsonWithCache } from './cache'
import { getUsableExchangeTickets } from './exchange-tickets'
import { getUrl } from './get-url'

const largeCategories: { [locale: string]: string[] } = {
  en: ['QP', 'Gems', 'Common Items', 'Monuments and Pieces'],
  ja: ['QP', 'スキル石', '強化素材', 'モニュピ'],
}
const categories: { [locale: string]: { [background: string]: string }[] } = {
  en: [
    { zero: 'QP' },
    { bronze: 'Shining', silver: 'Magic', gold: 'Secret' },
    { bronze: 'Bronze', silver: 'Silver', gold: 'Gold' },
    { silver: 'Piece', gold: 'Monument' },
  ],
  ja: [
    { zero: 'QP' },
    { bronze: '輝石', silver: '魔石', gold: '秘石' },
    { bronze: '銅素材', silver: '銀素材', gold: '金素材' },
    { silver: 'ピース', gold: 'モニュメント' },
  ],
}

export type EnrichedItem = Item & {
  largeCategory: string
  category: string
}

const getCategory = (item: Item, locale: string): { largeCategory: string; category: string } => {
  const index = Math.floor(item.priority / 100)
  const largeCategory =
    largeCategories[locale]?.[index] ??
    (locale == 'en' ? 'Event Item' : 'イベントアイテム')
  const category =
    categories[locale]?.[index]?.[item.background] ??
    (locale == 'en' ? 'Special Ascension Item' : '特殊霊基再臨素材')
  return { largeCategory, category }
}

const targetTypes = ['qp', 'skillLvUp', 'tdLvUp']

const toMaterialItems = (items: Item[], locale: string) =>
  items
    .filter((item) => targetTypes.includes(item.type))
    .map((item) => {
      const { id, name, icon, priority, type, background } = item
      return {
        id,
        name,
        icon,
        priority,
        type,
        background,
        ...getCategory(item, locale),
      } as EnrichedItem
    })
    .sort(orderBy(({ priority }) => priority, 'asc'))

const fetchNiceItems = (locale: string) =>
  fetchJsonWithCache<Item[]>(getUrl('nice_item', locale))

export const getItems = async (locale = 'ja') =>
  toMaterialItems(await fetchNiceItems(locale), locale)

/** 素材の一覧と、今使える交換券。約1.2MB の JSON を2回解析しないよう、1回の取得から両方を作る。 */
export const getItemsWithExchangeTickets = async (locale = 'ja', now = new Date()) => {
  const items = await fetchNiceItems(locale)
  return {
    items: toMaterialItems(items, locale),
    tickets: getUsableExchangeTickets(items, now),
  }
}
