import { origin, region } from '../constants/atlasacademy'
import { Servant } from '../interfaces/atlas-academy'
import { orderBy } from '../utils/order-by'
import { fetchJsonWithCache } from './cache'
import { kvGetJson } from './data-source'
import { getUrl } from './get-url'
import {
  MATERIAL_CATALOG_KEY,
  MATERIAL_CLASS_NAMES,
  type MaterialCatalogServant,
  type MaterialCatalogV1,
} from './material-catalog'

export const mapCatalogServantToServant = (
  servant: MaterialCatalogServant
): Servant => ({
  id: servant.id,
  collectionNo: servant.collectionNo,
  name: servant.name,
  type: 'normal',
  flag: 'normal',
  className: servant.className,
  attribute: '',
  rarity: servant.rarity,
  extraAssets: {
    faces: servant.face ? { ascension: { '1': servant.face } } : {},
    charaGraph: {},
  },
})

export const sortServantsByClassAndRarity = <
  T extends Pick<Servant, 'className' | 'rarity'>,
>(
  servants: readonly T[],
  classNames: readonly string[]
): T[] =>
  [...servants].sort(
    orderBy(
      ({ className, rarity }) => classNames.indexOf(className) * 10 - rarity,
      'asc'
    )
  )

export const getServants = async (locale = 'ja'): Promise<Servant[]> => {
  if (locale === 'ja') {
    try {
      const catalog = await kvGetJson<MaterialCatalogV1>(MATERIAL_CATALOG_KEY)
      if (Array.isArray(catalog?.servants) && catalog.servants.length > 0) {
        return sortServantsByClassAndRarity(
          catalog.servants.map(mapCatalogServantToServant),
          MATERIAL_CLASS_NAMES
        )
      }
    } catch {
      // Malformed KV payload — fall through to Atlas Academy fetch
    }
  }

  const enumUrl = `${origin}/export/${region}/nice_enums.json`
  const servantsUrl = getUrl('basic_servant', locale)
  const [enumsObj, rawServants] = await Promise.all([
    fetchJsonWithCache<{ SvtClass: Record<string, string> }>(enumUrl),
    fetchJsonWithCache<Servant[]>(servantsUrl),
  ])
  const classNames = Object.values(enumsObj.SvtClass)
  // exclude npc servants
  const playableServants = rawServants.filter(
    ({ type }) => type === 'normal' || type === 'heroine'
  )
  // sort by class name as a primary key and by rarity as a secondary key
  return sortServantsByClassAndRarity(playableServants, classNames)
}
