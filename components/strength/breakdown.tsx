'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import type { Breakdown as Data, Factor, FactorKey } from '../../lib/np-strength'
import type { NpCard } from '../../lib/servant-np/types'

const CARD_NAMES = new Map<NpCard, string>([['buster', 'Buster'], ['arts', 'Arts'], ['quick', 'Quick']])

const short = (value: number): string => String(Number(value.toFixed(2)))
const percent = (value: number): number => Number((value * 100).toFixed(1))
const amount = (value: number): string => value.toLocaleString('ja-JP')

const useFactorName = () => {
  const { t } = useTranslation('gacha')
  const names = new Map<FactorKey, string>([
    ['np', t('strength-factor-np', '宝具の倍率（カードの補正込み）')],
    ['atk', t('strength-factor-atk', '攻撃力')],
    ['classRate', t('strength-factor-class', 'クラスの補正')],
    ['attack', t('strength-factor-attack', '攻撃力アップ')],
    ['cardPower', t('strength-factor-card', 'カード性能アップ')],
    ['npPower', t('strength-factor-np-power', '宝具威力アップ')],
    ['enemy', t('strength-factor-enemy', '敵への相性と特攻（平均）')],
  ])
  // 理由の文は後ろに倍率の括弧が付くので、括弧のある2つは短い名前にする
  const short = new Map<FactorKey, string>([
    ['np', t('strength-reason-np', '宝具の倍率')],
    ['enemy', t('strength-reason-enemy', '敵への相性と特攻')],
  ])
  return (key: FactorKey, inReason = false) => (inReason ? short.get(key) : undefined) ?? names.get(key) ?? key
}

/** 値の中身。3つのアップは、最終だけ礼装（黒の聖杯）の分が入る */
const FactorValue = ({ breakdown: { parts, npRate, atk }, factor: { key, value } }: { breakdown: Data; factor: Factor }) => {
  const { t } = useTranslation('gacha')
  const self = (n: number) => t('strength-self', '自分 {{n}}%', { n: percent(n) })
  const ally = (n: number) => t('strength-ally', '味方 {{n}}%', { n: percent(n) })
  const essence = atk.essence > 0
  const details = new Map<FactorKey, string[]>([
    ['np', [
      t('strength-np-rate', '宝具 {{n}}%', { n: percent(npRate) }),
      t('strength-card-rate', '{{card}}の補正 {{n}}', { card: CARD_NAMES.get(parts.card), n: parts.cardRate }),
    ]],
    ['atk', [
      t('strength-atk-lv', 'Lv{{lv}} {{atk}}', { lv: atk.lv, atk: amount(atk.base) }),
      t('strength-atk-fou', 'フォウ {{atk}}', { atk: amount(atk.fou) }),
      ...(essence ? [t('strength-atk-essence', '黒の聖杯 {{atk}}', { atk: amount(atk.essence) })] : []),
    ]],
    ['attack', [self(parts.attack.self), ally(parts.attack.ally)]],
    ['cardPower', [self(parts.cardPower.self), ally(parts.cardPower.ally)]],
    ['npPower', [
      self(parts.npPower.self),
      ...(essence ? [t('strength-essence', '黒の聖杯 {{n}}%', { n: percent(parts.npPower.essence) })] : []),
    ]],
  ])
  const head = key === 'atk' ? amount(value) : `×${short(value)}`
  const inner = details.get(key)
  if (!inner) return head
  // 「Lv90 12,836」のような1つの中身は、途中で折り返さない
  return (
    <>
      {head}
      {inner.map((part, i) => (
        <span key={part} className="inline-block">
          {i === 0 && '（'}
          {part}
          {i < inner.length - 1 ? '・' : '）'}
        </span>
      ))}
    </>
  )
}

const Detail = ({ breakdown }: { breakdown: Data }) => {
  const { t } = useTranslation('gacha')
  const name = useFactorName()
  const allies = new Map<NpCard, string>([
    ['buster', t('strength-ally-buster', '味方は光のコヤンスカヤ2騎の前提です。') + (breakdown.allySpecial
      ? t('strength-ally-special', '味方が付ける特攻は、敵への相性と特攻に入っています。')
      : t('strength-ally-no-special', '宝具の色が複数ある騎なので、味方が付ける特攻は計算に入れていません。'))],
    ['arts', t('strength-ally-arts', '味方はアルトリア・キャスター2騎の前提です。')],
    ['quick', t('strength-ally-quick', '味方はルーラーのスカサハ＝スカディ2騎の前提です。')],
  ])
  const reasons = breakdown.reasons.map((f) =>
    t('strength-reason-item', '{{name}}（{{ratio}}倍）', { name: name(f.key, true), ratio: short(f.ratio) }))
  return (
    <>
      {reasons.length > 0 && (
        <p className="font-bold text-[color:var(--navy)]">
          {t('strength-reasons', '強い理由: {{list}}', { list: reasons.join('、'), interpolation: { escapeValue: false } })}
        </p>
      )}
      <table className="my-1 w-full">
        <thead>
          <tr className="border-b border-[color:var(--border)] text-[11px] text-[color:var(--text2)]">
            <th scope="col" className="w-[7.5em] py-1 text-left">{t('strength-col-item', '項目')}</th>
            <th scope="col" className="px-2 text-left">{t('strength-col-value', '値')}</th>
            <th scope="col" className="whitespace-nowrap text-right">{t('strength-col-ratio', 'まん中の何倍')}</th>
          </tr>
        </thead>
        <tbody>
          {breakdown.factors.map((factor) => (
            <tr key={factor.key} className="border-b border-[color:var(--border)] align-top">
              <th scope="row" className="py-1 text-left font-semibold">{name(factor.key)}</th>
              <td className="px-2 py-1 [overflow-wrap:anywhere]">
                <FactorValue breakdown={breakdown} factor={factor} />
              </td>
              <td className="whitespace-nowrap py-1 text-right">
                {t('strength-ratio', '{{n}}倍', { n: short(factor.ratio) })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-[11px] text-[color:var(--text2)]">
        {allies.get(breakdown.parts.card)}
        {t('strength-median', '「まん中」は、同じ役割で比べた騎を値の順に並べた中央の値です。')}
      </p>
    </>
  )
}

/** 1騎の威力の内訳 */
export const Breakdown = ({ breakdown }: { breakdown: Data | null }) => {
  const { t } = useTranslation('gacha')
  return (
    <div className="rounded-lg bg-[color:var(--panel2)] p-2 mb-2 text-xs">
      {breakdown ? (
        <Detail breakdown={breakdown} />
      ) : (
        <p>{t('strength-no-parts', '内訳は、次のデータ更新のあとに出ます。')}</p>
      )}
    </div>
  )
}
