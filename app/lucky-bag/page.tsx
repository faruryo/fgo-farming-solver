'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../components/common/page-header'
import { LuckyBagPicker } from '../../components/lucky-bag'

export default function LuckyBagPage() {
  const { t } = useTranslation('luckyBag')

  return (
    <div className="c-page">
      <div className="c-page-inner">
        <div className="flex flex-col gap-6">
          <PageHeader
            backLabel={t('back-to-dashboard', 'ダッシュボードへ戻る')}
            en="LUCKY BAG"
            title={t('title', '福袋選び')}
          />
          <LuckyBagPicker />
        </div>
      </div>
    </div>
  )
}
