'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'
import { Skeleton } from '@/components/ui/skeleton'

export const GachaLoading = () => {
  const { t } = useTranslation('gacha')
  return (
    <div role="status" aria-label={t('loading', '読み込み中')} className="flex flex-col gap-3">
      <Skeleton className="h-5 w-3/4" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-40 w-full" />
    </div>
  )
}
