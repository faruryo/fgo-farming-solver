'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/common/page-header'
import { StrengthBoard } from '../../../components/strength/strength-board'

export default function StrengthRankingPage() {
  const { t } = useTranslation('gacha')

  return (
    <div className="c-page">
      <div className="c-page-inner">
        <div className="flex flex-col gap-6">
          <PageHeader
            backLabel={t('back-to-dashboard', 'ダッシュボードへ戻る')}
            en="RANKING"
            title={t('strength-title', '周回の強さランキング')}
          >
            <p className="text-[13px] text-[color:var(--text2)]">
              {t('strength-lead', '周回クエストの敵への強さと、その理由が分かります。')}
            </p>
          </PageHeader>
          <StrengthBoard />
        </div>
      </div>
    </div>
  )
}
