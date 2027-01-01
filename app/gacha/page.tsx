'use client'

import React, { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../components/common/page-header'
import { GachaLoading } from '../../components/gacha/gacha-loading'
import { PickupSection } from '../../components/gacha/pickup-section'
import { Segmented } from '../../components/gacha/segmented'
import { LuckyBagPicker } from '../../components/lucky-bag'
import { useDashboardMeta } from '../../hooks/use-dashboard-meta'
import { useLocalStorage } from '../../hooks/use-local-storage'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { splitOpenGachas } from '../../lib/pickup-gacha'

const TABS = ['pickup', 'bag'] as const
type Tab = (typeof TABS)[number]

// まだ選んでいなければ、開催期間の短い福袋を出す
const toTab = (v: unknown): Tab => (v === 'pickup' ? 'pickup' : 'bag')

const useOpenGachas = () => {
  const { data, isLoading, error } = useDashboardMeta()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const open = useMemo(() => splitOpenGachas(data?.gachas ?? [], now), [data, now])
  // 元データが無いとき、API は 200 で updatedAt: 0 と空の gachas を返す。
  return { isLoading, failed: Boolean(error) || !data || data.updatedAt === 0, ...open }
}

type TabSwitchProps = { tab: Tab; onChange: (tab: Tab) => void; pickups: number; bags: number }

const TabSwitch = ({ tab, onChange, pickups, bags }: TabSwitchProps) => {
  const { t } = useTranslation('gacha')
  const label = (value: Tab) =>
    value === 'pickup'
      ? t('tab-pickup', 'ピックアップ召喚 {{n}}種', { n: pickups })
      : t('tab-bag', '福袋 {{n}}種', { n: bags })
  return (
    <Segmented
      label={t('tab-label', '召喚の種類')}
      value={tab}
      options={TABS.map(value => [value, label(value)] as const)}
      onChange={onChange}
    />
  )
}

const Section = ({ id, title, children }: { id: string; title: string; children: React.ReactNode }) => (
  <section aria-labelledby={id}>
    <div className="u-section-header">
      <h2 id={id} className="u-section-header-title">
        {title}
      </h2>
      <div className="u-section-header-line" />
    </div>
    {children}
  </section>
)

const Advisor = () => {
  const { t } = useTranslation(['gacha', 'luckyBag'])
  const { isLoading, failed, bags, pickups } = useOpenGachas()
  const [tab, setTab, tabLoaded] = useLocalStorage<Tab>(STORAGE_KEYS.GACHA_TAB, 'bag', {
    lazyWrite: true,
    onGet: toTab,
  })

  if (isLoading || !tabLoaded) return <GachaLoading />
  if (failed) {
    return <p role="alert">{t('load-error', '開催中の召喚を読み込めませんでした。時間をおいて再読み込みしてください。')}</p>
  }
  if (bags.length + pickups.length === 0) return <p>{t('none', '開催中の召喚はありません。')}</p>
  const both = bags.length > 0 && pickups.length > 0
  const only: Tab = pickups.length > 0 ? 'pickup' : 'bag'
  const shown = both ? tab : only

  return (
    <>
      {both && <TabSwitch tab={tab} onChange={setTab} pickups={pickups.length} bags={bags.length} />}
      {shown === 'pickup' ? (
        <Section id="pickup" title={t('pickup-title', 'ピックアップ召喚')}>
          <PickupSection gachas={pickups} />
        </Section>
      ) : (
        <Section id="lucky-bag" title={t('luckyBag:title', '福袋選び')}>
          <LuckyBagPicker bags={bags} />
        </Section>
      )}
    </>
  )
}

export default function GachaPage() {
  const { t } = useTranslation('gacha')

  return (
    <div className="c-page">
      <div className="c-page-inner">
        <div className="flex flex-col gap-6">
          <PageHeader
            backLabel={t('back-to-dashboard', 'ダッシュボードへ戻る')}
            en="GACHA"
            title={t('title', 'ガチャおすすめ')}
          />
          <Advisor />
        </div>
      </div>
    </div>
  )
}
