'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import { Check, CircleDashed, Lock, RotateCcw, Sparkles, Target, X } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import type {
  ClassBoardSquare,
  ClassBoardSquareStatus,
} from '../../lib/class-score/board-types'
import type { ItemIconUrlOf } from '../../lib/class-score/item-icons'
import { ItemRows, useItemIconUrlOf } from './item-amounts'

export type SquareDialogProps = {
  square: ClassBoardSquare | null
  status: ClassBoardSquareStatus
  canRetargetBeyond: boolean
  isOpen: boolean
  onClose: () => void
  onSetStatus: (status: ClassBoardSquareStatus) => void
  onSetRouteTarget: (squareId: number) => void
  onSetRouteUnlocked: (squareId: number) => void
  onRetargetBeyond: (squareId: number) => void
}

const SquareBadges: React.FC<{ square: ClassBoardSquare }> = ({ square }) => {
  const { t } = useTranslation('classScore')
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      {square.isStart && (
        <Badge variant="outline" className="text-[10px] border-amber-500/50 text-amber-500">
          <Sparkles className="w-3 h-3 mr-0.5" />
          {t('square.badge.start', '起点サイン')}
        </Badge>
      )}
      {square.isLock && (
        <Badge variant="outline" className="text-[10px] border-rose-500/50 text-rose-500">
          <Lock className="w-3 h-3 mr-0.5" />
          {t('square.badge.lock', 'ツアーロック')}
        </Badge>
      )}
    </div>
  )
}

const SquareItemsList: React.FC<{
  square: ClassBoardSquare
  iconUrlOf: ItemIconUrlOf
}> = ({ square, iconUrlOf }) => {
  const { t } = useTranslation('classScore')
  if (square.items.length === 0) return null

  return (
    <div className="space-y-1.5">
      <span className="text-xs font-semibold text-muted-foreground">
        {t('square.materials.title', '解放に必要な素材')}
      </span>
      <ItemRows items={square.items} iconUrlOf={iconUrlOf} />
    </div>
  )
}

type StatusView = { Icon: typeof Target; key: string; fallback: string; className: string }

const statusView = (status: ClassBoardSquareStatus): StatusView => {
  if (status === 'target') {
    return { Icon: Target, key: 'square.status.target', fallback: '目標', className: 'text-amber-600' }
  }
  if (status === 'unlocked') {
    return { Icon: Check, key: 'square.status.unlocked', fallback: '解放済', className: 'text-sky-600 dark:text-sky-400' }
  }
  return { Icon: CircleDashed, key: 'square.status.none', fallback: '未解放', className: 'text-muted-foreground' }
}

const ActionButton: React.FC<{
  Icon: typeof Target
  label: string
  onClick: () => void
}> = ({ Icon, label, onClick }) => (
  <Button
    type="button"
    variant="outline"
    className="w-full h-11 justify-start text-xs gap-2 cursor-pointer"
    onClick={onClick}
  >
    <Icon className="w-4 h-4" aria-hidden />
    {label}
  </Button>
)

const ActionGroup: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div role="group" aria-label={label} className="space-y-1.5">
    <span className="text-xs font-semibold text-muted-foreground block">{label}</span>
    {children}
  </div>
)

// いまの状態は1つだけ見せ、操作は動詞で、いまと違う状態へのものだけ出す
const SquareStatusSelector: React.FC<{
  status: ClassBoardSquareStatus
  canRetargetBeyond: boolean
  onSetStatus: (status: ClassBoardSquareStatus) => void
  onSetRouteTarget: () => void
  onSetRouteUnlocked: () => void
  onRetargetBeyond: () => void
}> = ({ status, canRetargetBeyond, onSetStatus, onSetRouteTarget, onSetRouteUnlocked, onRetargetBeyond }) => {
  const { t } = useTranslation('classScore')
  const view = statusView(status)
  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <span className="text-xs font-semibold text-muted-foreground block">
          {t('square.status.label', 'このマスの状態')}
        </span>
        <div
          data-testid="square-status"
          className={`flex items-center gap-2 text-lg font-bold ${view.className}`}
        >
          <view.Icon className="w-5 h-5" aria-hidden />
          {t(view.key, view.fallback)}
        </div>
      </div>

      {/* 解放済のマスでは経路がすべて解放済で、押しても何も変わらないので出さない */}
      {status !== 'unlocked' && (
        <ActionGroup label={t('square.status.route-label', '起点からここまで')}>
          {status === 'none' && (
            <ActionButton
              Icon={Target}
              label={t('square.status.route-target', 'ここまでを目標にする')}
              onClick={onSetRouteTarget}
            />
          )}
          <ActionButton
            Icon={Check}
            label={t('square.status.route-unlocked', 'ここまでを解放済にする')}
            onClick={onSetRouteUnlocked}
          />
        </ActionGroup>
      )}

      {(status !== 'none' || canRetargetBeyond) && (
        <ActionGroup label={t('square.status.beyond-label', 'このマスから先')}>
          {status !== 'none' && (
            <ActionButton
              Icon={X}
              label={
                status === 'unlocked'
                  ? t('square.status.lock-beyond', 'このマスと先の解放済を未解放に戻す')
                  : t('square.status.clear-target', 'このマスの目標を外す')
              }
              onClick={() => onSetStatus('none')}
            />
          )}
          {canRetargetBeyond && (
            <ActionButton
              Icon={RotateCcw}
              label={t('square.status.retarget-beyond', 'この先を目標に戻す')}
              onClick={onRetargetBeyond}
            />
          )}
        </ActionGroup>
      )}
    </div>
  )
}

const SquareIcon: React.FC<{ square: ClassBoardSquare }> = ({ square }) => {
  if (square.icon) {
    return (
      <div className="relative w-12 h-12 shrink-0 rounded-lg overflow-hidden border border-border/60 bg-muted/20">
        <Image
          src={square.icon}
          alt={square.name}
          width={48}
          height={48}
          className="object-contain"
          unoptimized
        />
      </div>
    )
  }

  if (square.isLock) {
    return (
      <div className="w-12 h-12 shrink-0 rounded-lg border border-rose-500/40 bg-rose-950/30 flex items-center justify-center text-rose-400">
        <Lock className="w-6 h-6" />
      </div>
    )
  }

  return null
}

const SquareDialogHeader: React.FC<{ square: ClassBoardSquare }> = ({ square }) => (
  <DialogHeader className="flex flex-row items-start gap-3 space-y-0">
    <SquareIcon square={square} />
    <div className="flex-1 min-w-0">
      <DialogTitle className="text-base font-bold leading-tight truncate">
        {square.name}
      </DialogTitle>
      <SquareBadges square={square} />
    </div>
  </DialogHeader>
)

export const SquareDialog: React.FC<SquareDialogProps> = ({
  square,
  status,
  canRetargetBeyond,
  isOpen,
  onClose,
  onSetStatus,
  onSetRouteTarget,
  onSetRouteUnlocked,
  onRetargetBeyond,
}) => {
  const iconUrlOf = useItemIconUrlOf()
  if (!square) return null

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md bg-card border-border/80 p-5">
        <SquareDialogHeader square={square} />

        <div className="space-y-4 py-2">
          {square.detail && (
            <div className="text-xs text-muted-foreground bg-muted/30 p-2.5 rounded-lg border border-border/30 whitespace-pre-wrap leading-relaxed">
              {square.detail}
            </div>
          )}

          <SquareItemsList square={square} iconUrlOf={iconUrlOf} />

          <div className="pt-1">
            <SquareStatusSelector
              status={status}
              canRetargetBeyond={canRetargetBeyond}
              onSetStatus={onSetStatus}
              onSetRouteTarget={() => onSetRouteTarget(square.id)}
              onSetRouteUnlocked={() => onSetRouteUnlocked(square.id)}
              onRetargetBeyond={() => onRetargetBeyond(square.id)}
            />
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
