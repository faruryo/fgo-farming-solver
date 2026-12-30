import { origin, region } from '../../constants/atlasacademy'
import { Item as AtlasItem } from '../../interfaces/atlas-academy'
import { assignItemId, assignQuestIds, questKey, registryFromPrevious } from './stable-ids'
import type { PreviousMasterData } from './stable-ids'
import { populateWaveCounts } from './wave-count'
import { normalizeItemName, getCategory } from './item-naming'
import { loadNiceWarQuests, type NiceWarCache, type NiceWarQuest } from './nice-war-source'
import { fetchActiveEvents, extractApCampaigns, type AtlasEvent } from './atlas-events'
import { filterCandidateQuests } from './quest-selection'
import { auditFarmableCraftGaps, parseCraftAuditInputs } from '../event-craft-data-check'
import type {
  Item,
  Quest,
  DropRate,
  Campaign,
  MasterData,
} from './types'

const SHEET_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vQerC77YrlI1wQaJHUlDl3VBNh3zx6YDWbF8syDM3DsoG3npubnlG68VY9GlYwRAiP5RCOqQEHZoF4c/pub?gid=1085791724&output=csv'

type AAItem = Pick<AtlasItem, 'id' | 'name' | 'background' | 'priority' | 'icon'> & { type: string }

export type SheetItemColumn = {
  column: number
  shortName: string
  atlasId: number | null
}

/**
 * シート見出しの素材略称を列ごとに Atlas 素材へ結び付ける。
 * 同じ素材に結び付く列が複数あっても、すべての列を返す。
 */
export function matchSheetItemColumns(
  header: string[],
  aaItems: Pick<AAItem, 'id' | 'name' | 'type' | 'priority'>[]
): SheetItemColumn[] {
  return header.map((shortName, column) => {
    if (!shortName || shortName === 'AP' || shortName === 'データ数') {
      return { column, shortName, atlasId: null }
    }

    // Try to find matching AA item
    const fullName = normalizeItemName(shortName)
    let aaItem = aaItems.find(i => i.name === fullName)

    // If not found, try substring match (e.g. "蹄鉄" in "隕蹄鉄")
    // Exclude eventItem and high-priority items (priority > 9900 = events, > 399 = non-farmable)
    if (!aaItem) {
      const nfkcShortName = shortName.normalize('NFKC')
      aaItem = aaItems.find(i =>
        i.name.includes(nfkcShortName) &&
        (i.type === 'material' || i.type === 'skill' || i.type === 'qp' || i.type === 'skillLvUp') &&
        i.priority < 400
      )
    }

    return { column, shortName, atlasId: aaItem?.id ?? null }
  })
}

export interface FetchAndTransformDataOptions {
  events?: AtlasEvent[]
  waveCountSeed?: Map<number, number>
  waveCountMaxFetch?: number
  niceWarCache?: NiceWarCache
  /**
   * 前回公開済みペイロード。短縮IDの世代間安定化（採番の永続化）に使う。
   * 未指定/不正時は空レジストリ = 現行の位置ベース採番と完全一致。
   */
  previous?: PreviousMasterData
}

const parseReward = (s: string | undefined): number | undefined => {
  const n = parseInt((s ?? '').replace(/,/g, ''), 10)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

const warNameMatchesArea = (w: string | undefined, area: string): boolean =>
  (w !== undefined &&
    (w.includes(area) ||
      area.includes(w) ||
      (area === '冠位研鑽戦' && w.includes('冠位戴冠戦')))) ||
  (area.includes('修練場') && w === '曜日クエスト')

function buildItemsAndMap(
  itemNamesInHeader: string[],
  aaItems: AAItem[],
  aaItemsForId: AAItem[],
  registry: ReturnType<typeof registryFromPrevious>
): { items: Item[]; itemMap: Map<string, string> } {
  const items: Item[] = []
  const itemMap = new Map<string, string>()
  const aaItemById = new Map(aaItems.map(i => [i.id, i]))
  for (const { shortName, atlasId } of matchSheetItemColumns(itemNamesInHeader, aaItems)) {
    const aaItem = atlasId === null ? undefined : aaItemById.get(atlasId)
    if (!aaItem) continue
    const id = assignItemId(aaItem as AtlasItem, aaItemsForId as AtlasItem[], registry)
    if (!id) continue
    if (!items.some(i => i.id === id)) {
      const cat = getCategory(aaItem.priority, aaItem.background)
      items.push({
        id,
        category: cat.category,
        largeCategory: cat.largeCategory,
        shortName,
        name: aaItem.name,
        icon: aaItem.icon,
        atlasId: aaItem.id,
      })
    }
    itemMap.set(shortName, id)
  }
  return { items, itemMap }
}

function createAreaCandidateFinder(aaQuests: NiceWarQuest[]): (area: string) => NiceWarQuest[] {
  const distinctWarNames = [...new Set(aaQuests.map(q => q.warLongName))]
  const areaCandidatesCache = new Map<string, NiceWarQuest[]>()
  return (area: string): NiceWarQuest[] => {
    let list = areaCandidatesCache.get(area)
    if (!list) {
      const wars = new Set(distinctWarNames.filter(w => warNameMatchesArea(w, area)))
      list = aaQuests.filter(q => wars.has(q.warLongName))
      areaCandidatesCache.set(area, list)
    }
    return list
  }
}

function resolveQuestSearchName(area: string, questName: string): string {
  if (
    area.includes('修練場') &&
    questName.length === 3 &&
    (questName.endsWith('極級') || questName.endsWith('超級') || questName.endsWith('上級'))
  ) {
    return `${questName[0]}の修練場 ${questName.slice(1)}`
  }
  return questName
}

function appendRowDropRates(
  row: string[],
  questId: string,
  itemNamesInHeader: string[],
  itemMap: Map<string, string>,
  allDropRates: DropRate[]
): void {
  for (let j = 4; j < row.length; j++) {
    const rateStr = row[j]
    if (!rateStr) continue
    const rate = parseFloat(rateStr.replace(/,/g, ''))
    const itemId = !isNaN(rate) && rate > 0 ? itemMap.get(itemNamesInHeader[j - 4]) : undefined
    if (itemId) {
      allDropRates.push({ quest_id: questId, item_id: itemId, drop_rate: rate / 100 })
    }
  }
}

function parseSheetQuestsAndDrops(
  rows: string[][],
  itemNamesInHeader: string[],
  itemMap: Map<string, string>,
  candidatesForArea: (area: string) => NiceWarQuest[]
): { quests: Quest[]; allDropRates: DropRate[] } {
  const rewardHeader = rows[1] ?? []
  const rewardCol = (label: string) => rewardHeader.findIndex(c => (c ?? '').trim() === label)
  const bondCol = rewardCol('基本絆P')
  const expCol = rewardCol('EXP')
  const qpCol = rewardCol('QP')

  const quests: Quest[] = []
  const allDropRates: DropRate[] = []
  for (let i = 3; i < rows.length; i++) {
    const row = rows[i]
    if (row.length < 4) continue
    const area = row[0]
    const questName = row[1]
    const ap = parseInt(row[2])
    if (!questName || isNaN(ap) || ap < 5) continue

    const questId = `${area}_${questName}`.replace(/\s/g, '_')
    if (!quests.some(q => q.id === questId)) {
      const searchName = resolveQuestSearchName(area, questName)
      const aaQuestInWar = candidatesForArea(area).find(
        q => q.name === searchName || q.name.includes(searchName) || q.spotName === searchName
      )
      quests.push({
        area,
        ap,
        name: questName,
        id: questId,
        section: area.includes('修練場') ? 'Daily' : 'Free',
        aaQuestId: aaQuestInWar?.id,
        qp: qpCol >= 0 ? parseReward(row[qpCol]) : undefined,
        bondPoints: bondCol >= 0 ? parseReward(row[bondCol]) : undefined,
        exp: expCol >= 0 ? parseReward(row[expCol]) : undefined,
      } as any)
    }
    appendRowDropRates(row, questId, itemNamesInHeader, itemMap, allDropRates)
  }
  return { quests, allDropRates }
}

function projectQuestShortIds(
  quests: Quest[],
  allDropRates: DropRate[],
  registry: ReturnType<typeof registryFromPrevious>
): void {
  const prevQuestIds = new Set(Object.values(registry.quests).map(e => e.id))
  const longToShortQuestId = assignQuestIds(quests, registry)
  let reusedQuestIds = 0
  for (const id of longToShortQuestId.values()) {
    if (prevQuestIds.has(id)) reusedQuestIds++
  }
  console.log(
    `Quest IDs: reused ${reusedQuestIds}, new ${longToShortQuestId.size - reusedQuestIds} (registry ${Object.keys(registry.quests).length} quests, ${Object.keys(registry.items).length} items)`
  )
  for (const q of quests) {
    q.id = longToShortQuestId.get(q.id) ?? q.id
    const addedAt = registry.quests[questKey(q.area, q.name)]?.addedAt
    if (addedAt != null) q.addedAt = addedAt
  }
  for (const dr of allDropRates) {
    dr.quest_id = longToShortQuestId.get(dr.quest_id) ?? dr.quest_id
  }
}

async function loadApCampaigns(
  finalQuests: Quest[],
  aaQuests: NiceWarQuest[],
  eventsOverride?: AtlasEvent[]
): Promise<Campaign[]> {
  const aaQuestIdToShortId = new Map<number, string>()
  for (const q of finalQuests) {
    if (typeof q.aaQuestId === 'number') aaQuestIdToShortId.set(q.aaQuestId, q.id)
  }
  const aaQuestIdToAfterClear = new Map<number, string>()
  for (const q of aaQuests) {
    if (typeof q.id === 'number' && typeof q.afterClear === 'string') {
      aaQuestIdToAfterClear.set(q.id, q.afterClear)
    }
  }
  try {
    console.log('Fetching event data for AP campaigns from Atlas Academy...')
    const allEvents = eventsOverride ?? (await fetchActiveEvents())
    const campaigns = extractApCampaigns(allEvents, aaQuestIdToShortId, aaQuestIdToAfterClear)
    console.log(`Extracted ${campaigns.length} questAp campaigns covering ${aaQuestIdToShortId.size} mappable quests.`)
    return campaigns
  } catch (e) {
    console.warn('Failed to fetch/parse active events for campaigns:', e)
    return []
  }
}

export async function fetchAndTransformData(
  opts: FetchAndTransformDataOptions = {}
): Promise<MasterData> {
  console.log('Fetching item metadata from Atlas Academy...')
  const itemsResponse = await fetch(`${origin}/export/${region}/nice_item.json`)
  const aaItems: AAItem[] = await itemsResponse.json()
  console.log(`Fetched ${aaItems.length} items from Atlas Academy.`)

  const aaQuests = await loadNiceWarQuests({ niceWarCache: opts.niceWarCache })
  const FARMING_ITEM_TYPES = new Set(['qp', 'skillLvUp', 'tdLvUp'])
  const aaItemsForId = aaItems
    .filter(i => FARMING_ITEM_TYPES.has(i.type))
    .sort((a, b) => a.priority - b.priority)
  const registry = registryFromPrevious(opts.previous)

  console.log('Fetching drop data from spreadsheet...')
  const sheetResponse = await fetch(SHEET_URL)
  const rows = parseCSV(await sheetResponse.text())
  console.log(`Fetched and parsed spreadsheet data: ${rows.length} rows.`)

  const itemNamesInHeader = rows[2].slice(4)
  const { items, itemMap } = buildItemsAndMap(itemNamesInHeader, aaItems, aaItemsForId, registry)
  const candidatesForArea = createAreaCandidateFinder(aaQuests)
  const { quests, allDropRates } = parseSheetQuestsAndDrops(
    rows,
    itemNamesInHeader,
    itemMap,
    candidatesForArea
  )
  console.log(`Matched ${items.length} items and ${quests.length} raw quests.`)

  projectQuestShortIds(quests, allDropRates, registry)

  const { quests: finalQuests, drop_rates: filteredDropRates } = filterCandidateQuests(
    quests,
    allDropRates
  )
  console.log(`Filtering complete: ${finalQuests.length} quests and ${filteredDropRates.length} drop rate records selected.`)

  const campaigns = await loadApCampaigns(finalQuests, aaQuests, opts.events)

  try {
    const { pod, fetched, cached, deferred } = await populateWaveCounts(finalQuests, {
      seed: opts.waveCountSeed,
      maxFetch: opts.waveCountMaxFetch,
    })
    console.log(
      `Wave counts: ${pod} pod quests (1 turn), ${cached} from cache, ${fetched} fetched from Atlas, ${deferred} deferred to next run.`
    )
  } catch (e) {
    console.warn('Failed to populate wave counts:', e)
  }

  const result: MasterData = {
    items,
    quests: finalQuests,
    drop_rates: filteredDropRates,
    campaigns,
    id_registry: registry,
  }
  warnFarmableItemGaps(result, aaItems)
  return result
}

// 周回対象素材が drops から落ちていたら更新ジョブの annotation に出す。
// Atlas 実装からシート列追加までの間も更新を続けるため、書き込みは止めない。
function warnFarmableItemGaps(data: MasterData, aaItems: unknown): void {
  const parsed = parseCraftAuditInputs(data, aaItems)
  if (!parsed) {
    console.warn('::warning::farmable item audit skipped: Atlas items or drops could not be parsed')
    return
  }
  for (const gap of auditFarmableCraftGaps(parsed.drops, parsed.items)) {
    // 素材名は Atlas 由来なので、改行で別のワークフローコマンドを作れないよう Actions の規則でエスケープする。
    const name = gap.name.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')
    console.warn(`::warning title=farmable items missing from drops::${gap.atlasId} ${name} ${gap.reason}`)
  }
}

export function parseCSV(csv: string): string[][] {
  const rows: string[][] = []
  let currentRow: string[] = []
  let currentField = ''
  let inQuotes = false

  for (let i = 0; i < csv.length; i++) {
    const char = csv[i]
    const nextChar = csv[i + 1]

    if (inQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          currentField += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        currentField += char
      }
    } else {
      if (char === '"') {
        inQuotes = true
      } else if (char === ',') {
        currentRow.push(currentField)
        currentField = ''
      } else if (char === '\r' || char === '\n') {
        currentRow.push(currentField)
        if (currentRow.length > 0) rows.push(currentRow)
        currentRow = []
        currentField = ''
        if (char === '\r' && nextChar === '\n') i++
      } else {
        currentField += char
      }
    }
  }
  if (currentRow.length > 0 || currentField) {
    currentRow.push(currentField)
    rows.push(currentRow)
  }
  return rows
}
