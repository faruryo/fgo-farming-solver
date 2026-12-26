'use client'

import React, { useState } from 'react'
import Image from 'next/image'
import { useTranslation } from 'react-i18next'
import Link from 'next/link'
import {
  Check,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  Network,
  Target,
  X,
} from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  ClassScoreBoardDefinition,
  ClassScoreStatus,
} from '../../lib/class-score/types'
import type { ClassBoardSquareCounts } from '../../lib/class-score/class-status'
import type { ItemIconUrlOf } from '../../lib/class-score/item-icons'
import { getClassIconUrl } from '../../lib/get-class-icon-url'
import { ClassName } from '../../interfaces/atlas-academy'
import { isMonumentId, ItemRows, ItemTiles, QP_ID, SAND_ID, TORCH_IDS } from './item-amounts'

const CLASS_TO_ICON_CLASS: Record<string, ClassName> = {
  saber: 'saber',
  archer: 'archer',
  lancer: 'lancer',
  rider: 'rider',
  caster: 'caster',
  assassin: 'assassin',
  berserker: 'berserker',
  extra1: 'ruler',
  extra2: 'alterEgo',
}

/** カードに出す必要数の種類。`target` は目標かつ未解放のマスぶん、`full-unlock` は全マス解放ぶん。 */
export type ClassCardMaterialsKind = 'target' | 'full-unlock'

export type ClassCardProps = {
  board: ClassScoreBoardDefinition
  /** 盤面から導出したステータス */
  status: ClassScoreStatus
  squareCounts: ClassBoardSquareCounts
  /** カードに出す必要数（アイテムID → 数）。`null` なら出さない */
  materials: Record<string, number> | null
  materialsKind: ClassCardMaterialsKind
  iconUrlOf: ItemIconUrlOf
  onChangeStatus: (status: ClassScoreStatus) => void
}

const isPieceId = (id: string) => /^70\d\d$/.test(id)
const isGenericId = (id: string) =>
  id !== QP_ID && id !== SAND_ID && !TORCH_IDS.includes(id) && !isPieceId(id) && !isMonumentId(id)

const pickItems = (
  materials: Record<string, number>,
  predicate: (id: string) => boolean,
): { id: string; amount: number }[] =>
  Object.entries(materials)
    .filter(([id, amount]) => amount > 0 && predicate(id))
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([id, amount]) => ({ id, amount }))

const getCardBorderClass = (status: ClassScoreStatus): string => {
  if (status === 'target') {
    return 'border-primary/80 bg-primary/5 shadow-md'
  }
  if (status === 'completed') {
    return 'border-sky-400/60 bg-sky-400/5 opacity-85'
  }
  return 'border-border/60 hover:border-border'
}

const ClassCardMaterials: React.FC<{
  materials: Record<string, number>
  iconUrlOf: ItemIconUrlOf
}> = ({ materials, iconUrlOf }) => {
  const { t } = useTranslation('classScore')
  const generic = pickItems(materials, isGenericId)
  const piecesAndMonuments = [
    ...pickItems(materials, isPieceId),
    ...pickItems(materials, isMonumentId),
  ]
  return (
    <div className="mt-2 space-y-2 text-xs">
      {generic.length > 0 && (
        <div>
          <span className="font-semibold text-muted-foreground block mb-1">
            {t('materials.generic', '通常強化素材')}
          </span>
          <ItemRows items={generic} iconUrlOf={iconUrlOf} />
        </div>
      )}
      {piecesAndMonuments.length > 0 && (
        <div>
          <span className="font-semibold text-muted-foreground block mb-1">
            {t('materials.pieces', 'ピース / モニュメント')}
          </span>
          <ItemRows items={piecesAndMonuments} iconUrlOf={iconUrlOf} />
        </div>
      )}
    </div>
  )
}

const useStatusLabel = (
  status: ClassScoreStatus,
  squareCounts: ClassBoardSquareCounts,
): string => {
  const { t } = useTranslation('classScore')
  if (status === 'completed') return t('status.completed', '解放済')
  if (status === 'target') {
    return squareCounts.remaining === 0
      ? t('status.all-target', '全マス目標')
      : t('status.detail-target', '{{count}}マス目標', { count: squareCounts.target })
  }
  return t('status.none', '未設定')
}

const getStatusBadgeClass = (status: ClassScoreStatus): string => {
  if (status === 'target') return 'bg-amber-500 text-amber-950'
  if (status === 'completed') return 'bg-sky-400 text-sky-950'
  return 'border border-border text-muted-foreground'
}

const StatusIcon: React.FC<{ status: ClassScoreStatus }> = ({ status }) => {
  if (status === 'target') return <Target className="w-3.5 h-3.5" />
  if (status === 'completed') return <Check className="w-3.5 h-3.5" />
  return <CircleDashed className="w-3.5 h-3.5" />
}

const SquareProgress: React.FC<{ squareCounts: ClassBoardSquareCounts }> = ({ squareCounts }) => {
  const { t } = useTranslation('classScore')
  const { unlocked, target, remaining } = squareCounts
  // 色は盤面のマスの状態の色とそろえる
  const segments = [
    {
      key: 'unlocked',
      count: unlocked,
      color: 'bg-sky-400',
      label: t('status.count-unlocked', '解放済 {{count}}', { count: unlocked }),
    },
    {
      key: 'target',
      count: target,
      color: 'bg-amber-500',
      label: t('status.count-target', '目標 {{count}}', { count: target }),
    },
    {
      key: 'remaining',
      count: remaining,
      color: 'bg-muted-foreground/30',
      label: t('status.count-remaining', '残り {{count}}', { count: remaining }),
    },
  ]
  return (
    <span className="block w-full space-y-1.5">
      <span className="flex h-2 w-full overflow-hidden rounded-full" aria-hidden>
        {segments.map(({ key, count, color }) => (
          <span
            key={key}
            data-testid={`progress-${key}`}
            className={color}
            style={{ flexGrow: count, flexBasis: 0 }}
          />
        ))}
      </span>
      <span className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        {segments.map(({ key, color, label }) => (
          <span key={key} className="inline-flex items-center gap-1">
            <span className={`h-2 w-2 rounded-sm ${color}`} aria-hidden />
            <span>{label}</span>
          </span>
        ))}
      </span>
    </span>
  )
}

const ClassCardStatus: React.FC<{
  status: ClassScoreStatus
  squareCounts: ClassBoardSquareCounts
  expanded: boolean
  onToggle: () => void
}> = ({ status, squareCounts, expanded, onToggle }) => {
  const label = useStatusLabel(status, squareCounts)
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onToggle}
      className="w-full flex flex-col items-start gap-2 rounded-md bg-muted/40 p-2.5 text-left cursor-pointer hover:bg-muted/70"
    >
      <span
        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-sm font-semibold ${getStatusBadgeClass(status)}`}
      >
        <StatusIcon status={status} />
        <span>{label}</span>
      </span>
      <SquareProgress squareCounts={squareCounts} />
    </button>
  )
}

const ClassCardHeader: React.FC<{
  board: ClassScoreBoardDefinition
}> = ({ board }) => {
  const { t } = useTranslation('classScore')
  const iconClass =
    (Reflect.get(CLASS_TO_ICON_CLASS, board.key) as ClassName | undefined) ?? 'saber'
  const iconUrl = getClassIconUrl(iconClass, 5)

  return (
    <div className="flex items-center gap-3">
      {iconUrl ? (
        <div className="relative w-10 h-10 shrink-0">
          <Image
            src={iconUrl}
            alt={board.name}
            width={40}
            height={40}
            className="object-contain"
          />
        </div>
      ) : null}
      <div>
        <h3 className="font-bold text-base leading-tight">
          {t(`class-name.${board.key}`, board.name)}
        </h3>
        <span className="text-xs text-muted-foreground">{board.enName}</span>
      </div>
    </div>
  )
}

const ClassCardSummary: React.FC<{
  materials: Record<string, number>
  kind: ClassCardMaterialsKind
  iconUrlOf: ItemIconUrlOf
}> = ({ materials, kind, iconUrlOf }) => {
  const { t } = useTranslation('classScore')
  const monumentIds = pickItems(materials, isMonumentId).map(({ id }) => id)
  return (
    <div className="space-y-1">
      <span className="block text-xs font-semibold text-muted-foreground">
        {kind === 'target'
          ? t('card.materials-target', '目標ぶんに必要')
          : t('card.materials-full-unlock', '全マス解放に必要')}
      </span>
      <ItemTiles
        ids={[QP_ID, SAND_ID, ...TORCH_IDS, ...monumentIds]}
        materials={materials}
        iconUrlOf={iconUrlOf}
        qpTestId="class-card-qp"
      />
    </div>
  )
}

// 3列に収めるため、アイコンの下に文言を置いて折り返す
const ACTION_BUTTON_CLASS =
  'h-auto min-h-12 flex-col gap-1 px-1 py-1.5 text-[11px] leading-tight whitespace-normal text-balance'

const ClassCardActions: React.FC<{
  onChangeStatus: (status: ClassScoreStatus) => void
}> = ({ onChangeStatus }) => {
  const { t } = useTranslation('classScore')
  return (
    <div
      role="group"
      aria-label={t('status.class-actions', 'クラス全体への操作')}
      className="grid grid-cols-3 gap-1.5"
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={ACTION_BUTTON_CLASS}
        onClick={() => onChangeStatus('target')}
      >
        <Target className="w-4 h-4 text-amber-500" aria-hidden />
        <span>{t('action.all-target', '全マスを目標に')}</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={ACTION_BUTTON_CLASS}
        onClick={() => onChangeStatus('completed')}
      >
        <Check className="w-4 h-4 text-sky-400" aria-hidden />
        <span>{t('action.all-completed', '全マスを解放済に')}</span>
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={ACTION_BUTTON_CLASS}
        onClick={() => onChangeStatus('none')}
      >
        <X className="w-4 h-4 text-muted-foreground" aria-hidden />
        <span>{t('action.clear-all', 'すべて外す')}</span>
      </Button>
    </div>
  )
}

const ClassCardMaterialsToggle: React.FC<{
  materials: Record<string, number>
  iconUrlOf: ItemIconUrlOf
}> = ({ materials, iconUrlOf }) => {
  const { t } = useTranslation('classScore')
  const [expanded, setExpanded] = useState(false)
  return (
    <div className="pt-1 border-t border-border/40">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="w-full text-xs text-muted-foreground h-7 hover:text-foreground flex items-center justify-center gap-1"
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? (
          <>
            <span>{t('materials.hide', '必要素材を閉じる')}</span>
            <ChevronUp className="w-3 h-3" />
          </>
        ) : (
          <>
            <span>{t('materials.show', '必要素材の内訳を見る')}</span>
            <ChevronDown className="w-3 h-3" />
          </>
        )}
      </Button>

      {expanded && <ClassCardMaterials materials={materials} iconUrlOf={iconUrlOf} />}
    </div>
  )
}

export const ClassCard: React.FC<ClassCardProps> = ({
  board,
  status,
  squareCounts,
  materials,
  materialsKind,
  iconUrlOf,
  onChangeStatus,
}) => {
  const { t } = useTranslation('classScore')
  const [actionsOpen, setActionsOpen] = useState(false)

  return (
    <div
      className={`rounded-xl bg-card text-card-foreground transition-all duration-200 border-2 ${getCardBorderClass(
        status,
      )}`}
    >
      <div className="p-4 flex flex-col gap-3">
        <ClassCardHeader board={board} />
        <ClassCardStatus
          status={status}
          squareCounts={squareCounts}
          expanded={actionsOpen}
          onToggle={() => setActionsOpen((open) => !open)}
        />
        {actionsOpen && (
          <ClassCardActions
            onChangeStatus={(next) => {
              setActionsOpen(false)
              onChangeStatus(next)
            }}
          />
        )}
        {materials && (
          <ClassCardSummary materials={materials} kind={materialsKind} iconUrlOf={iconUrlOf} />
        )}

        <Link
          href={`/material/class-score/${board.key}`}
          className={cn(
            buttonVariants({ variant: 'outline', size: 'sm' }),
            'w-full text-xs h-8 flex items-center justify-center gap-1.5 font-medium hover:bg-accent hover:text-accent-foreground cursor-pointer',
          )}
        >
          <Network className="w-3.5 h-3.5 text-primary" />
          <span>{t('action.open-board-map', '盤面マップで個別指定')}</span>
        </Link>

        {materials && <ClassCardMaterialsToggle materials={materials} iconUrlOf={iconUrlOf} />}
      </div>
    </div>
  )
}
