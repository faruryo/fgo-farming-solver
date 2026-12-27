'use client'

import React, { useMemo } from 'react'
import NextLink from 'next/link'
import { useTranslation } from 'react-i18next'
import { QuestIdentity } from '../common/QuestIdentity'
import { useDrops } from '../../hooks/use-drops'
import { useActiveCampaigns } from '../../hooks/use-active-campaigns'
import { useQuestEfficiencyOptions } from '../../hooks/use-quest-efficiency-options'
import { mergeGoals } from '../../lib/quest-efficiency'
import { efficiencyScoreColorVar } from '../../lib/quest-efficiency-display'
import { questConsumesPod } from '../../lib/quest-consumes-pod'
import { rankLapEfficiency, TOP_COUNT, type BoxLapCandidate, type LapQuestRow } from './rank-lap-efficiency'

const scoreColor = efficiencyScoreColorVar('ap')

export type BoxLapInput = BoxLapCandidate & { name: string; recommendLv?: string; ap: number }

const ScoreCell: React.FC<{ score: number }> = ({ score }) => {
  const { t } = useTranslation('events')
  return (
    <div className="text-right flex-shrink-0">
      <p className="text-[9px]" style={{ color: scoreColor }}>
        {t('lap-efficiency-score-label', 'AP効率ポイント')}
      </p>
      <p className="text-[15px] font-bold tabular-nums" style={{ color: scoreColor }}>
        {score.toFixed(2)}
      </p>
    </div>
  )
}

const QuestRow: React.FC<{ row: LapQuestRow; index?: number }> = ({ row, index }) => (
  <NextLink
    href={`/quests/${row.quest.id}`}
    className="u-fgo-card flex items-center gap-3 py-2.5 px-4 rounded-md no-underline hover:no-underline"
    style={{ borderLeft: '3px solid var(--gold)' }}
  >
    {index !== undefined && (
      <span className="w-5 text-[11px] font-bold tabular-nums select-none text-right flex-shrink-0" style={{ color: 'var(--text3)' }}>
        {index + 1}
      </span>
    )}
    <QuestIdentity
      area={row.quest.area}
      name={row.quest.name}
      ap={row.effAp}
      originalAp={row.quest.ap}
      className="flex-1 min-w-0"
      consumesPod={questConsumesPod(row.quest.area)}
    />
    <ScoreCell score={row.score} />
  </NextLink>
)

const BoxLapCard: React.FC<{ score: number; children: React.ReactNode }> = ({ score, children }) => (
  <div className="u-fgo-card flex items-center gap-3 py-2.5 px-4 rounded-md" style={{ borderLeft: '3px solid var(--gold)' }}>
    <div className="flex-1 min-w-0">{children}</div>
    <ScoreCell score={score} />
  </div>
)

// クエスト名は前半が共通のことが多いので、省略せず折り返す。
const BoxLapRow: React.FC<{ lap: BoxLapInput; score: number; afterShopScore?: number }> = ({ lap, score, afterShopScore }) => {
  const { t } = useTranslation('events')
  return (
    <BoxLapCard score={score}>
      <p className="text-[13px] font-bold break-words" style={{ color: 'var(--navy)' }}>
        {lap.name}
      </p>
      <p className="flex gap-1.5 text-[9px]" style={{ color: 'var(--text3)' }}>
        {lap.recommendLv && <span>{t('lap-efficiency-box-lv', 'Lv {{lv}}', { lv: lap.recommendLv })}</span>}
        <span>{lap.ap} AP</span>
      </p>
      {afterShopScore !== undefined && (
        <p className="text-[9px] tabular-nums" style={{ color: 'var(--text3)' }}>
          {t('lap-efficiency-after-shop', '交換所を買い切った後 {{score}}', { score: afterShopScore.toFixed(2) })}
        </p>
      )}
    </BoxLapCard>
  )
}

type Ranked = ReturnType<typeof rankLapEfficiency>

/** 箱の中身を何箱目で数えたか。`repeating` は最終箱のくり返しに入っている。 */
export type BoxBasis = { box: number; repeating: boolean }

/** 箱の周回の点に何を足したかと、何箱目の中身で数えたか。 */
const BoxLapNote: React.FC<{ withShop?: boolean; boxBasis?: BoxBasis }> = ({ withShop, boxBasis }) => {
  const { t } = useTranslation('events')
  const note = withShop
    ? t('lap-efficiency-box-row-note-shop', '通常ドロップ＋1周で集まる通貨で開けられる箱の中身＋交換所で回数を選んだ品目のうち1周分')
    : t('lap-efficiency-box-row-note', '通常ドロップ＋1周で集まる通貨で開けられる箱の中身')
  const basis =
    boxBasis &&
    (boxBasis.repeating
      ? t('lap-efficiency-box-basis-repeat', '箱の中身は{{box}}箱目以降で計算', { box: boxBasis.box })
      : t('lap-efficiency-box-basis', '箱の中身は{{box}}箱目で計算', { box: boxBasis.box }))
  return (
    <p className="text-[9px]" style={{ color: 'var(--text3)' }}>
      {note}
      {basis && <span className="block">{basis}</span>}
    </p>
  )
}

/** 箱の周回の見出し・注記と、点の高い順の行。候補が無いときは 0.00 の1行だけ。 */
const BoxLaps: React.FC<{ boxLaps: BoxLapInput[]; box: Ranked['box']; withShop?: boolean; boxBasis?: BoxBasis }> = ({
  boxLaps,
  box,
  withShop,
  boxBasis,
}) => {
  const { t } = useTranslation('events')
  const heading = t('lap-efficiency-box-row', '箱の周回（1周）')
  const note = <BoxLapNote withShop={withShop} boxBasis={boxBasis} />
  if (box.length === 0) {
    return (
      <BoxLapCard score={0}>
        <p className="text-[13px] font-bold" style={{ color: 'var(--navy)' }}>
          {heading}
        </p>
        {note}
      </BoxLapCard>
    )
  }
  const lapById = new Map(boxLaps.map((lap) => [lap.id, lap]))
  return (
    <>
      <div>
        <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>
          {heading}
        </p>
        {note}
      </div>
      <div className="flex flex-col gap-2">
        {box.flatMap(({ id, score, afterShopScore }) => {
          const lap = lapById.get(id)
          return lap ? [<BoxLapRow key={id} lap={lap} score={score} afterShopScore={afterShopScore} />] : []
        })}
      </div>
    </>
  )
}

// 目標も所持数も無い（プレビューや初回など）と全部 0 点になる。0.00 と「該当なし」だけでは壊れて見えるので、入力先を案内する。
const NothingScoresHint: React.FC = () => {
  const { t } = useTranslation('events')
  return (
    <div className="text-xs flex flex-col gap-1" style={{ color: 'var(--text3)' }}>
      <p>{t('lap-efficiency-empty', '点の付く素材がありません。育成の目標か所持数を入れると、箱の周回と他のクエストを比べられます。')}</p>
      <p className="flex gap-3">
        <NextLink href="/material" className="underline">
          {t('lap-efficiency-empty-material', '育成の目標を決める')}
        </NextLink>
        <NextLink href="/quests" className="underline">
          {t('lap-efficiency-empty-quests', '所持数を入れる')}
        </NextLink>
      </p>
    </div>
  )
}

const RankedRows: React.FC<{ ranked: Ranked; boxLaps: BoxLapInput[]; withShop?: boolean; boxBasis?: BoxBasis }> = ({
  ranked,
  boxLaps,
  withShop,
  boxBasis,
}) => {
  const { t } = useTranslation('events')
  return (
    <>
      <p className="text-[10px]" style={{ color: 'var(--text3)' }}>
        {t('lap-efficiency-note', '手持ちと目標から、周回1周あたりの効率を「クエスト効率」と同じ式で比べます（AP効率）。')}{' '}
        <NextLink href="/quests" className="underline">
          {t('lap-efficiency-note-link', 'クエスト効率を開く')}
        </NextLink>
      </p>

      <BoxLaps boxLaps={boxLaps} box={ranked.box} withShop={withShop} boxBasis={boxBasis} />

      <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>
        {t('lap-efficiency-top-heading', '他のクエスト上位{{count}}件', { count: TOP_COUNT })}
      </p>
      {ranked.top.length === 0 ? (
        <p className="text-xs" style={{ color: 'var(--text3)' }}>
          {t('lap-efficiency-none', '該当するクエストがありません')}
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          {ranked.top.map((row, i) => (
            <QuestRow key={row.quest.id} row={row} index={i} />
          ))}
        </div>
      )}

      {ranked.pod && (
        <>
          <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>
            {t('lap-efficiency-pod-heading', 'ストームポッドを使うクエストの最上位')}
          </p>
          <QuestRow row={ranked.pod} />
        </>
      )}
    </>
  )
}

interface Props {
  /** 周回クエストごとの箱の周回の候補。ドロップのある周回クエストが無いときは空。 */
  boxLaps: BoxLapInput[]
  /** 交換所にサーヴァント扱いでない品目があるか（箱の周回の注記を変える）。 */
  withShop?: boolean
  boxBasis?: BoxBasis
}

/** 箱の周回の効率ポイントと、`/quests` と同じ式・設定での他のクエスト上位3件・ポッドを使うクエストの最上位1件。 */
export const EventLapEfficiency: React.FC<Props> = ({ boxLaps, withShop, boxBasis }) => {
  const { t } = useTranslation('events')
  const drops = useDrops()
  const { activeCampaigns } = useActiveCampaigns(drops.campaigns)
  const { possession, materialResult, itemsRaw, purpose, resolvedStockBuffer, includeSkillStones, includePieces, showLowKanni } =
    useQuestEfficiencyOptions()
  const goals = useMemo(() => mergeGoals(materialResult, itemsRaw, drops.items ?? []), [materialResult, itemsRaw, drops.items])

  const ranked = useMemo(
    () =>
      drops.isLoading || !drops.quests?.length
        ? null
        : rankLapEfficiency(
            drops,
            boxLaps,
            { possession, goals, activeCampaigns, purpose, includeSkillStones, includePieces, stockBuffer: resolvedStockBuffer },
            showLowKanni,
          ),
    [drops, boxLaps, possession, goals, activeCampaigns, purpose, includeSkillStones, includePieces, resolvedStockBuffer, showLowKanni],
  )
  if (!ranked) return null

  const nothingScores = ranked.box.every((b) => b.score === 0) && ranked.top.length === 0 && !ranked.pod
  return (
    <div className="rounded-lg p-4 flex flex-col gap-3" style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}>
      <p className="text-sm font-semibold" style={{ color: 'var(--text)' }}>
        {t('lap-efficiency-heading', '周回の効率')}
      </p>
      {nothingScores ? <NothingScoresHint /> : <RankedRows ranked={ranked} boxLaps={boxLaps} withShop={withShop} boxBasis={boxBasis} />}
    </div>
  )
}
