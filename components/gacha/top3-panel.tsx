'use client'

import React, { useState } from 'react'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import { region, staticOrigin } from '../../constants/atlasacademy'
import {
  isMid,
  NP_ENEMIES,
  NP_ROLES,
  type NpAttribute,
  type NpEnemy,
  type NpRanking,
  type NpRole,
  type NpView,
} from '../../lib/np-top3'
import { Link } from '../common/link'
import { EnemyMark, useClassName, useEnemyName, useRoleName } from './np-labels'

type Top3PanelProps = {
  ranking: NpRanking
  view: NpView
  /** 重ねると top3 に上がる騎を数える対象（「重ねなくていい」は除いて渡す） */
  candidateIds: readonly number[]
  /** 未所持が引いて入る分も数える（ピックアップ召喚） */
  drawn?: boolean
}

export const faceUrl = (id: number): string => `${staticOrigin}/${region}/Faces/f_${id * 10}.png`

type RoleColumnProps = Omit<Top3PanelProps, 'view'> & { role: NpRole; enemy: NpEnemy; attribute?: NpAttribute }

const RisersText = ({ count, drawn }: { count: number; drawn?: boolean }) => {
  const { t } = useTranslation('gacha')
  if (count === 0) {
    return drawn ? t('top-no-draw-risers', '引いて上がる対象はいません') : t('top-no-risers', '重ねて上がる対象はいません')
  }
  return drawn
    ? t('top-draw-risers', '引くと上がる対象：{{n}}騎', { n: count })
    : t('top-risers', '重ねると上がる対象：{{n}}騎', { n: count })
}

const RoleColumn = ({ ranking, role, enemy, attribute, candidateIds, drawn }: RoleColumnProps) => {
  const { t } = useTranslation('gacha')
  const roleName = useRoleName()
  const className = useClassName()
  const top = ranking.top(role, enemy, attribute)
  const strongest = top.at(0)?.power ?? 1
  const risers = ranking.countRisers(candidateIds, role, enemy, drawn, attribute)
  return (
    <div>
      <h4 className="mb-1 border-b border-[color:var(--border)] pb-1 text-xs font-bold text-[color:var(--text2)]">
        {isMid(role) ? t('role-by-power', '{{role}}（威力の順）', { role: roleName(role) }) : roleName(role)}
      </h4>
      {top.length === 0 && <p className="text-xs">{t('top-none', '手持ちにいません')}</p>}
      <ol>
        {top.map(({ id, servant, npLv, assumed, power }, index) => (
          <li key={id} className="grid grid-cols-[18px_32px_minmax(0,1fr)] items-center gap-2 py-0.5 text-xs">
            <b className="text-center text-[color:var(--gold)]">{index + 1}</b>
            <Image src={faceUrl(id)} alt="" width={32} height={32} unoptimized className="size-8 rounded-full border border-[color:var(--gold2)] object-cover" />
            <span className="[overflow-wrap:anywhere]">
              {servant.name}{' '}
              <span className="text-[11px] text-[color:var(--text2)]">
                {className(servant.className)}・
                {assumed ? t('np-unknown', '宝具Lv未入力') : t('np-lv', '宝具{{lv}}', { lv: npLv })}
              </span>
              <span aria-hidden className="mt-0.5 block h-1 rounded bg-[color:var(--gold2)]" style={{ width: `${(power / strongest) * 100}%` }} />
            </span>
          </li>
        ))}
      </ol>
      <p className={`mt-1 text-xs ${risers > 0 ? 'font-bold text-[color:var(--green)]' : 'text-[color:var(--text3)]'}`}>
        <RisersText count={risers} drawn={drawn} />
      </p>
    </div>
  )
}

const AttributePicker = ({ value, onChange }: { value?: NpAttribute; onChange: (value?: NpAttribute) => void }) => {
  const { t } = useTranslation('gacha')
  const label = t('attribute-label', '最終の敵の天地人')
  const options: [NpAttribute | undefined, string][] = [
    [undefined, t('attribute-none', '指定なし')],
    ['sky', t('attribute-sky', '天')],
    ['earth', t('attribute-earth', '地')],
    ['human', t('attribute-human', '人')],
  ]
  return (
    <div role="group" aria-label={label} className="mb-2 flex flex-wrap items-center gap-1">
      <span className="mr-1 w-full text-xs font-bold text-[color:var(--text2)] sm:w-auto">{label}</span>
      {options.map(([a, text]) => (
        <button
          key={a ?? 'none'}
          type="button"
          aria-pressed={a === value}
          onClick={() => onChange(a)}
          className="h-11 min-w-11 cursor-pointer rounded-lg border border-[color:var(--border)] px-2 text-xs font-semibold aria-pressed:border-[color:var(--navy)] aria-pressed:bg-[#e3e8f4]"
        >
          {text}
        </button>
      ))}
    </div>
  )
}

/** 相手を選んで、役割ごとの手持ちの上位3騎を見る */
export const Top3Panel = ({ ranking, view, candidateIds, drawn }: Top3PanelProps) => {
  const { t } = useTranslation('gacha')
  const enemyName = useEnemyName()
  const [enemy, setEnemy] = useState<NpEnemy>('mix')
  const [attribute, setAttribute] = useState<NpAttribute>()
  const roles = view.role === 'every' ? NP_ROLES : [view.role]
  // 道中には天地人が効かないので、道中だけを見ているときは選ばせない
  const hasFinal = roles.some((role) => !isMid(role))
  const title = t('top-title', '手持ちの top3')
  return (
    <section aria-label={title} className="rounded-xl border border-[color:var(--gold-dim)] bg-[color:var(--panel2)] p-3">
      <h3 className="text-sm font-bold text-[color:var(--navy)]">{title}</h3>
      <Link href="/servants/ranking" className="inline-flex min-h-11 items-center text-xs underline underline-offset-4">
        {t('strength-why-link', '強さの理由を見る（周回の強さランキング）')}
      </Link>
      <p className="text-xs text-[color:var(--text2)]">
        {t('top-lead', '戦う相手を選ぶと、役割ごとの上位3騎が出ます。「混成」は、七騎士のクラスが混ざるクエストです。威力は、定番のサポート1騎ぶんの強化（最終は黒の聖杯も）を受ける前提です。')}
        {hasFinal && t('top-lead-attribute', '天地人を選ぶと、最終の順位にその相性（1.1倍・0.9倍）と特攻を入れます。')}
      </p>
      {ranking.outdated && (
        <p className="mt-1 text-xs font-semibold">
          {t('top-outdated', 'いまの順位は、前の前提で計算したものです。次のデータ更新のあと、この説明のとおりになります。')}
        </p>
      )}
      <div role="group" aria-label={t('enemy-label', '相手のクラス')} className="my-2 flex flex-wrap gap-1">
        {NP_ENEMIES.map((e) => {
          const label = e === 'mix' ? t('enemy-mix-label', '七騎士が混ざる敵') : t('enemy-button', '{{name}}の敵', { name: enemyName(e) })
          return (
            <button
              key={e}
              type="button"
              aria-pressed={e === enemy}
              title={label}
              aria-label={label}
              onClick={() => setEnemy(e)}
              className="flex size-11 cursor-pointer items-center justify-center rounded-lg border border-transparent aria-pressed:border-[color:var(--navy)] aria-pressed:bg-[#e3e8f4]"
            >
              <EnemyMark enemy={e} alt="" size={28} />
            </button>
          )
        })}
      </div>
      {hasFinal && <AttributePicker value={attribute} onChange={setAttribute} />}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(250px,100%),1fr))] gap-x-5 gap-y-3">
        {roles.map((role) => (
          <RoleColumn key={role} ranking={ranking} role={role} enemy={enemy} attribute={attribute} candidateIds={candidateIds} drawn={drawn} />
        ))}
      </div>
    </section>
  )
}
