'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import type { QuestHits } from '../../lib/np-quest-hits'
import { NP_ENEMIES, type NpJudgement, type NpRise, type NpSpecialRise } from '../../lib/np-top3'
import { EnemyMark, useClassName, useEnemyName, useRoleName } from './np-labels'

type Attack = Extract<NpJudgement, { kind: 'up' | 'special' | 'low' }>
type Support = Extract<NpJudgement, { kind: 'support' }>

const TONES = new Map([
  ['plain', 'border-[color:var(--border2)] text-[color:var(--text2)]'],
  ['up', 'border-[color:var(--green)]'],
  ['special', 'border-[color:var(--gold2)]'],
] as const)
const CARD_NAMES = new Map([['buster', 'Buster'], ['arts', 'Arts'], ['quick', 'Quick']])
const SPECIALS_SHOWN = 3
/** 味方への効果として書き添える下限（宝具の威力の倍率と、NP の%） */
const PARTY_BOOST_SHOWN = 1.2
const PARTY_CHARGE_SHOWN = 10

export const VerdictLine = ({ tone = 'plain', children }: { tone?: 'plain' | 'up' | 'special'; children: React.ReactNode }) => (
  <p className={`mt-1 border-l-[3px] pl-2.5 text-xs leading-relaxed [overflow-wrap:anywhere] ${TONES.get(tone)}`}>
    {children}
  </p>
)

const RiseLine = ({ rise }: { rise: NpRise }) => {
  const { t } = useTranslation('gacha')
  const roleName = useRoleName()
  const enemyName = useEnemyName()
  const rank =
    rise.enemies.length > 1
      ? t('rise-best', '最高{{top}}位に', { top: rise.top })
      : t('rise-to', '{{top}}位に', { top: rise.top })
  return (
    <VerdictLine tone="up">
      <b className="text-[color:var(--green)]">{roleName(rise.role)}</b>{' '}
      {rise.enemies.length === NP_ENEMIES.length ? (
        t('rise-any', 'どのクラスの敵でも')
      ) : (
        <>
          {rise.enemies.map((enemy, i) => (
            <React.Fragment key={enemy}>
              {i > 0 && <span className="sr-only">、</span>}
              <EnemyMark enemy={enemy} alt={enemyName(enemy)} size={17} />
            </React.Fragment>
          ))}
          {t('rise-enemies', 'の敵で')}
        </>
      )}
      {rank}
    </VerdictLine>
  )
}

const SpecialLines = ({ specials }: { specials: NpSpecialRise[] }) => {
  const { t } = useTranslation('gacha')
  const roleName = useRoleName()
  return [...new Set(specials.map((s) => s.role))].map((role) => {
    const group = specials.filter((s) => s.role === role)
    const list = group
      .slice(0, SPECIALS_SHOWN)
      .map((s) => t('special-item', '{{target}}で{{top}}位', { target: s.target, top: s.top }))
      .join('、')
    return (
      <VerdictLine key={role} tone="special">
        <b className="text-[color:var(--gold)]">{roleName(role)}</b> {t('special-lead', '特攻の相手なら：')}
        {list}
        {group.length > SPECIALS_SHOWN && ` ${t('special-more', 'ほか')}`}
      </VerdictLine>
    )
  })
}

/** 上がらないときの文 */
const LowLine = ({ best, drawn }: { best: Attack['best']; drawn?: boolean }) => {
  const { t } = useTranslation('gacha')
  const roleName = useRoleName()
  const enemyName = useEnemyName()
  const className = useClassName()
  if (!best) return <VerdictLine>{t('verdict-no-role', 'この役割の宝具ではありません。')}</VerdictLine>
  const where = { role: roleName(best.role), enemy: enemyName(best.enemy) }
  if (best.after <= 3) {
    return (
      <VerdictLine>
        {t('verdict-already', 'もう{{role}}の{{rank}}位（相手は{{enemy}}）。重ねても順位は変わりません。', {
          ...where,
          rank: best.before,
        })}
      </VerdictLine>
    )
  }
  const names = best.above.map(({ servant, npLv, assumed }) =>
    t('above-item', '{{name}}（{{className}}・{{np}}）', {
      name: servant.name,
      className: className(servant.className),
      np: assumed ? t('np-unknown', '宝具Lv未入力') : t('np-lv', '宝具{{lv}}', { lv: npLv }),
    }),
  )
  return (
    <VerdictLine>
      {drawn
        ? t('verdict-drawn-low', '引いて宝具1でも、最高で{{rank}}位（{{role}}、相手は{{enemy}}）。', { ...where, rank: best.after })
        : t('verdict-low', '重ねても、最高で{{rank}}位（{{role}}、相手は{{enemy}}）。', { ...where, rank: best.after })}
      <br />
      {t('verdict-above', '上：')}
      {names.join('、')}
    </VerdictLine>
  )
}

const QuestHitsLine = ({ hits }: { hits: QuestHits }) => {
  const { t } = useTranslation('gacha')
  const kindNames = new Map([
    ['lv90', t('quest-kind-90pp', '90++')],
    ['grandDuel', t('quest-kind-grand-duel', '冠位研鑽戦')],
    ['ordealCall', t('quest-kind-ordeal-call', 'オーディール・コール')],
  ] as const)
  return (
    <VerdictLine tone={hits.count > 0 ? 'up' : 'plain'}>
      {t('quest-hits', '上がる周回クエスト')}{' '}
      <span className="whitespace-nowrap">
        <b>{hits.count}</b> {t('quest-hits-total', '/ {{total}}件', { total: hits.total })}
      </span>{' '}
      <span className="block">
        {hits.kinds.map(({ kind, count }, i) => (
          <span key={kind} className="inline-block">
            {t('quest-hits-kind', '{{kind}} {{n}}件', { kind: kindNames.get(kind), n: count })}
            {i < hits.kinds.length - 1 && '、'}
          </span>
        ))}
      </span>
    </VerdictLine>
  )
}

const PartyLine = ({ party }: { party: NonNullable<Attack['party']> }) => {
  const { t } = useTranslation('gacha')
  const effects = [
    party.boost >= PARTY_BOOST_SHOWN &&
      t('party-boost', '味方の{{card}}宝具 約+{{n}}%', {
        card: CARD_NAMES.get(party.card ?? '') ?? '',
        n: Math.round((party.boost - 1) * 100),
      }),
    party.charge >= PARTY_CHARGE_SHOWN && t('party-charge', '味方のNP +{{n}}%', { n: party.charge }),
  ].filter(Boolean)
  return (
    <VerdictLine>
      {t('party-lead', '道中なら宝具1でも可：')}
      {effects.join('、')}
    </VerdictLine>
  )
}

const SupportLine = ({ effects }: { effects: Support['effects'] }) => {
  const { t } = useTranslation('gacha')
  const growing = effects
    .filter((e) => e.after !== e.before)
    .map((e) => t('support-item', '{{name}} {{before}}→{{after}}%', e))
  return (
    <VerdictLine>
      {t('verdict-support', '補助の宝具。宝具1でも使えます。')}
      {growing.length > 0 && t('support-grows', '重ねると {{effects}}', { effects: growing.join('、') })}
    </VerdictLine>
  )
}

const AttackVerdict = ({ judgement, drawn }: { judgement: Attack; drawn?: boolean }) => (
  <>
    {judgement.rises.map((rise) => (
      <RiseLine key={rise.role} rise={rise} />
    ))}
    <SpecialLines specials={judgement.specials} />
    {judgement.kind === 'low' && <LowLine best={judgement.best} drawn={drawn} />}
    {judgement.questHits && <QuestHitsLine hits={judgement.questHits} />}
    {judgement.party && <PartyLine party={judgement.party} />}
  </>
)

/** 福袋・召喚の、対象1騎あたりの件数 */
export const QuestHitsAverage = ({ hits, servants, questTotal }: { hits: number; servants: number; questTotal: number }) => {
  const { t } = useTranslation('gacha')
  if (questTotal === 0) return null
  return (
    <span>
      {t('quest-hits-average', '上がる周回クエスト 1騎平均 {{n}} / {{total}}件', {
        n: (hits / servants).toFixed(1),
        total: questTotal,
      })}
    </span>
  )
}

/** 未所持の騎を引いたとき。low は文そのものが「引いて」で始まり、判定の無いものには前置きを付けない */
const DrawnVerdict = ({ judgement }: { judgement: NpJudgement }) => {
  const { t } = useTranslation('gacha')
  return (
    <>
      {['up', 'special', 'support'].includes(judgement.kind) && (
        <p className="mt-1 text-xs font-bold">{t('verdict-drawn-lead', '引いて宝具1なら')}</p>
      )}
      <NpVerdict judgement={judgement} drawn />
    </>
  )
}

export const NpVerdict = ({ judgement, drawn }: { judgement: NpJudgement; drawn?: boolean }) => {
  const { t } = useTranslation('gacha')
  switch (judgement.kind) {
    case 'unowned':
      if (judgement.drawn) return <DrawnVerdict judgement={judgement.drawn} />
      return <VerdictLine>{t('verdict-unowned', '未所持。引けば新しく加わります。')}</VerdictLine>
    case 'noData':
      return <VerdictLine>{t('verdict-no-data', '宝具のデータがまだありません。')}</VerdictLine>
    case 'max':
      return <VerdictLine>{t('verdict-max', '宝具5。重ねても威力は上がりません。')}</VerdictLine>
    case 'excluded':
      return <VerdictLine>{t('verdict-excluded', 'バーサーカーは、比べる対象から外しています。')}</VerdictLine>
    case 'support':
      return <SupportLine effects={judgement.effects} />
    default:
      return <AttackVerdict judgement={judgement} drawn={drawn} />
  }
}
