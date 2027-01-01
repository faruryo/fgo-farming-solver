'use client'

import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  LUCKY_BAG_SORT_MODES,
  type LuckyBagSortMode,
} from '../../lib/lucky-bag'
import { Segmented } from '../gacha/segmented'

export const SortToggle = ({
  mode,
  onChange,
}: {
  mode: LuckyBagSortMode
  onChange: (mode: LuckyBagSortMode) => void
}) => {
  const { t } = useTranslation('luckyBag')
  const label = (m: LuckyBagSortMode) =>
    m === 'np'
      ? t('sort-np', '宝具を重ねたい順')
      : t('sort-unowned', '未所持が多い順')
  return (
    <Segmented
      label={t('sort-label', '並び順')}
      value={mode}
      options={LUCKY_BAG_SORT_MODES.map((m) => [m, label(m)] as const)}
      onChange={onChange}
    />
  )
}

type ClearProps = {
  count: number
  onClear: () => void
  /** 実行後はこのボタンが消えるので、フォーカスを「元に戻す」へ移す */
  undoRef: React.RefObject<HTMLButtonElement | null>
}

export const ClearWantedButton = ({ count, onClear, undoRef }: ClearProps) => {
  const { t } = useTranslation('luckyBag')
  const [open, setOpen] = useState(false)
  return (
    <>
      {count > 0 && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="min-h-11 cursor-pointer px-2 text-xs text-[color:var(--text2)] underline underline-offset-4"
        >
          {t('clear', 'ほしいをすべて外す')}
        </button>
      )}
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent finalFocus={() => undoRef.current ?? true}>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t('clear-title', 'ほしいをすべて外しますか？')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                'clear-description',
                '開催中の福袋の {{n}}騎の「ほしい」を外します。直後なら元に戻せます。',
                { n: count },
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11">
              {t('cancel', 'キャンセル')}
            </AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11"
              onClick={() => {
                onClear()
                setOpen(false)
              }}
            >
              {t('clear-confirm', 'すべて外す')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
