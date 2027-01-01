'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../components/common/page-header'
import { LuckyBagPicker } from '../../components/lucky-bag'

export default function GachaPage() {
  const { t } = useTranslation(['gacha', 'luckyBag'])

  return (
    <div className="c-page">
      <div className="c-page-inner">
        <div className="flex flex-col gap-6">
          <PageHeader
            backLabel={t('back-to-dashboard', 'ダッシュボードへ戻る')}
            en="GACHA"
            title={t('title', 'ガチャおすすめ')}
          />
          <section aria-labelledby="lucky-bag">
            <div className="u-section-header">
              <h2 id="lucky-bag" className="u-section-header-title">
                {t('luckyBag:title', '福袋選び')}
              </h2>
              <div className="u-section-header-line" />
            </div>
            <LuckyBagPicker />
          </section>
        </div>
      </div>
    </div>
  )
}
