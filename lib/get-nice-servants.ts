import { NiceServant } from '../interfaces/atlas-academy'
import { fetchJsonWithCache } from './cache'
import { getNiceServantUrl, getUrl } from './get-url'
import { fetchData } from './data-source'

const CANONICAL_SERVANT_ID_RE = /^[1-9]\d*$/

export type SimpleServant = {
  id: number
  name: string
  rarity: number
}

export const isPlayableServant = (
  servant: Pick<NiceServant, 'type' | 'collectionNo'>
): boolean =>
  ['normal', 'heroine'].includes(servant.type) && servant.collectionNo > 0

export const getNiceServant = async (
  id: string | number,
  locale = 'ja'
): Promise<NiceServant | null> => {
  const normalizedId = String(id)
  if (!CANONICAL_SERVANT_ID_RE.test(normalizedId)) {
    return null
  }
  const url = getNiceServantUrl(normalizedId, locale)
  const res = await fetch(url)
  if (res.status === 404) {
    return null
  }
  if (!res.ok) {
    throw new Error(`Failed to fetch servant ${normalizedId}: ${res.status}`)
  }
  const servant = (await res.json()) as NiceServant
  if (!servant || !isPlayableServant(servant)) {
    return null
  }
  return servant
}

export const getNiceServants = async (locale?: string, original = false) => {
  const url = getUrl('nice_servant', locale)
  const servants = await fetchJsonWithCache<NiceServant[]>(url)
  const filtered = servants.filter(isPlayableServant)
  if (original) return filtered
  return filtered.map(({ id, name, className, collectionNo, type, rarity, extraAssets }) => ({
    id,
    name,
    className,
    collectionNo,
    type,
    rarity,
    extraAssets,
  })) as NiceServant[]
}

export const getServantsList = async (): Promise<SimpleServant[]> => {
  const data = await fetchData<SimpleServant[]>('servants_list', 'mocks/servants.json')
  if (!data) {
    const fallback = await import('../mocks/servants.json')
    return fallback.default
  }
  return data
}
