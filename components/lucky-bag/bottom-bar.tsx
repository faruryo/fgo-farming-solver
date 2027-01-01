'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'

type BottomBarProps = {
  canUndo: boolean
  stale: boolean
  wantedCount: number
  /** 「ほしい」の数の代わりに、並びが古くなったことを文で出す */
  staleNotice: boolean
  undoRef: React.RefObject<HTMLButtonElement | null>
  onUndo: () => void
  onResort: () => void
}

const BUTTON_CLASS =
  'min-h-11 shrink-0 cursor-pointer rounded-full px-4 font-bold'
const MAIN_CLASS = `${BUTTON_CLASS} bg-[color:var(--gold-on-dark)] text-[color:var(--text)]`
const SUB_CLASS = `${BUTTON_CLASS} border border-white/70 text-white`

/** 画面の下の1本。読み上げが拾えるよう、入れ物は常に置いて中身だけを出し入れする。 */
export const BottomBar = ({
  canUndo,
  stale,
  wantedCount,
  staleNotice,
  undoRef,
  onUndo,
  onResort,
}: BottomBarProps) => {
  const { t } = useTranslation('luckyBag')
  let message = t('count-wanted', 'ほしい {{n}}騎', { n: wantedCount })
  if (staleNotice) message = t('stale', '並びが古くなりました')
  if (canUndo) message = t('cleared', 'すべて外しました')
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(16px+env(safe-area-inset-bottom))] z-30 flex justify-center px-4"
    >
      {(canUndo || stale) && (
        <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-[color:var(--navy)] py-1 pl-4 pr-1 text-[13px] text-white shadow-lg">
          <span>{message}</span>
          {canUndo && (
            <button
              ref={undoRef}
              type="button"
              onClick={onUndo}
              className={MAIN_CLASS}
            >
              {t('undo', '元に戻す')}
            </button>
          )}
          {stale && (
            <button
              type="button"
              onClick={onResort}
              className={canUndo ? SUB_CLASS : MAIN_CLASS}
            >
              {t('resort', '並べ直す')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
