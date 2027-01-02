'use client'

import { memo, useCallback, useRef, useState } from 'react'
import Image from 'next/image'
import NextLink from 'next/link'
import { useTranslation } from 'react-i18next'
import { ServantState } from '../../hooks/create-chaldea-state'
import { TargetKey } from '../../interfaces/atlas-academy'
import { MaterialCatalogServant } from '../../lib/material-catalog'
import { getClassInfo } from '../../constants/classes'
import { ServantStars } from '../common/ServantStars'

type Props = {
  servant: MaterialCatalogServant
  state: ServantState
  globalState: ServantState
  setState: (update: (prev: ServantState) => ServantState) => void
  onWillStartChange?: (
    target: TargetKey,
    idx: number,
    prevStart: number,
    newStart: number
  ) => boolean
  onStartChange?: (
    target: TargetKey,
    idx: number,
    prevStart: number,
    newStart: number
  ) => void
  /** 保存されている Lv・宝具Lv・フォウくん（所持のカードにだけ出す） */
  lv?: number
  npLv?: number
  fouAtk?: number
  /** 所持のカードの Lv・宝具Lv のボタンが押された（押されたボタンを戻り先のフォーカスに使う） */
  onEditLevel?: (servantId: number, button: HTMLButtonElement) => void
}

const LONG_PRESS_MS = 500

const TARGET_MIN: Record<TargetKey, number> = {
  ascension: 0,
  skill: 1,
  appendSkill: 0,
}
const TARGET_MAX: Record<TargetKey, number> = {
  ascension: 4,
  skill: 10,
  appendSkill: 10,
}

const updateRangeStart = (
  s: ServantState,
  targetKey: TargetKey,
  idx: number,
  val: number
): ServantState => {
  const ranges = [...s.targets[targetKey].ranges]
  const defaultStart = targetKey === 'appendSkill' ? 0 : 1
  while (ranges.length <= idx) {
    ranges.push({ start: defaultStart, end: 10 })
  }
  ranges[idx] = { ...ranges[idx], start: val }
  return {
    ...s,
    targets: {
      ...s.targets,
      [targetKey]: {
        ...s.targets[targetKey],
        ranges,
      },
    },
  }
}

const getTargetBounds = (target: TargetKey): { min: number; max: number } => {
  switch (target) {
    case 'ascension':
      return { min: TARGET_MIN.ascension, max: TARGET_MAX.ascension }
    case 'skill':
      return { min: TARGET_MIN.skill, max: TARGET_MAX.skill }
    case 'appendSkill':
      return { min: TARGET_MIN.appendSkill, max: TARGET_MAX.appendSkill }
  }
}

const decrementTarget = (target: TargetKey, cur: number): number => {
  if (target === 'ascension') return cur - 1
  const { min, max } = getTargetBounds(target)
  return cur <= min ? max : cur - 1
}

const getTierClass = (ascDone: boolean, skillDone: boolean, appendDone: boolean): string => {
  if (appendDone && skillDone && ascDone) return 'tier-full'
  if (skillDone && ascDone) return 'tier-skill'
  return ascDone ? 'tier-asc' : ''
}

const formatLevelText = (
  lv: number | undefined,
  npLv: number | undefined,
  fouAtk: number | undefined,
  t: ReturnType<typeof useTranslation<'material'>>['t'],
): string =>
  [
    lv === undefined ? null : t('servant-card-lv', 'Lv {{lv}}', { lv }),
    npLv === undefined ? null : t('servant-card-np-lv', '宝具 {{npLv}}', { npLv }),
    fouAtk === undefined ? null : t('servant-card-fou', 'フォウ {{fou}}', { fou: fouAtk.toLocaleString('ja-JP') }),
  ]
    .filter(Boolean)
    .join(t('servant-card-level-separator', '・')) || t('servant-card-level-empty', 'Lv –')

const ServantPortrait: React.FC<{
  servant: MaterialCatalogServant
  cls: ReturnType<typeof getClassInfo>
}> = ({ servant, cls }) => (
  <NextLink
    href={`/servants/${servant.id}`}
    className="c-servant-portrait"
    style={{ background: `linear-gradient(150deg,${cls.color}22 0%,${cls.color}08 100%)`, textDecoration: 'none' }}
  >
    {servant.face ? (
      <Image
        src={servant.face}
        alt={servant.name}
        width={72}
        height={72}
        className="c-servant-face-img"
      />
    ) : (
      <div className="c-portrait-hex" style={{ color: cls.color }} />
    )}
    <div className="c-portrait-class" style={{ color: cls.color }}>
      {cls.abbr}
    </div>
    <div className="c-portrait-stars"><ServantStars rarity={servant.rarity} /></div>
  </NextLink>
)

type SummaryControlsProps = {
  ascCur: number
  skillCur: number[]
  appendCur: number[]
  gtSkill: number
  gtAppend: number
  applyStart: (target: TargetKey, idx: number, prev: number, next: number) => void
}

const useSummaryInteractions = (
  ascCur: number,
  applyStart: SummaryControlsProps['applyStart'],
) => {
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const longPressFired = useRef(false)
  const [pressedKey, setPressedKey] = useState<string | null>(null)

  const clearLongPress = () => {
    if (!longPressTimer.current) return
    clearTimeout(longPressTimer.current)
    longPressTimer.current = null
  }

  const handlePointerDown = (target: TargetKey, idx: number, cur: number, key: string) => {
    longPressFired.current = false
    clearLongPress()
    setPressedKey(key)
    longPressTimer.current = setTimeout(() => {
      longPressFired.current = true
      applyStart(target, idx, cur, decrementTarget(target, cur))
    }, LONG_PRESS_MS)
  }

  const handlePointerEndOrLeave = () => { clearLongPress(); setPressedKey(null) }

  const handleContextMenu = (e: React.MouseEvent, target: TargetKey, idx: number, cur: number) => {
    e.preventDefault()
    clearLongPress()
    setPressedKey(null)
    if (longPressFired.current) return
    longPressFired.current = true
    applyStart(target, idx, cur, decrementTarget(target, cur))
  }

  const handlePipPointerDown = () => { longPressFired.current = false }

  const consumeLongPress = () => {
    if (!longPressFired.current) return false
    longPressFired.current = false
    return true
  }

  const handlePipClick = (val: number) => {
    if (!consumeLongPress()) applyStart('ascension', 0, ascCur, ascCur === val ? val - 1 : val)
  }

  const handleChipClick = (key: 'skill' | 'appendSkill', idx: number, cur: number, max: number) => {
    if (consumeLongPress()) return
    const min = key === 'appendSkill' ? 0 : 1
    applyStart(key, idx, cur, cur >= max ? min : cur + 1)
  }

  return { pressedKey, handlePointerDown, handlePointerEndOrLeave, handleContextMenu, handlePipPointerDown, handlePipClick, handleChipClick }
}

type ChipTargetKey = 'skill' | 'appendSkill'

type ChipGroupProps = {
  values: number[]
  targetKey: ChipTargetKey
  prefix: 'skill' | 'append'
  variantClass: 'sk' | 'ap'
  goal: number
  pressedKey: string | null
  onPointerDown: (key: TargetKey, idx: number, cur: number, pressKey: string) => void
  onPointerEndOrLeave: () => void
  onContextMenu: (e: React.MouseEvent, key: TargetKey, idx: number, cur: number) => void
  onChipClick: (key: ChipTargetKey, idx: number, cur: number, max: number) => void
}

const SummaryChipGroup: React.FC<ChipGroupProps> = ({
  values,
  targetKey,
  prefix,
  variantClass,
  goal,
  pressedKey,
  onPointerDown,
  onPointerEndOrLeave,
  onContextMenu,
  onChipClick,
}) => (
  <div className="c-sum-group">
    {values.map((v, i) => {
      const pressKey = `${prefix}-${i}`
      const doneClass = v >= goal ? ' done' : ''
      const pressingClass = pressedKey === pressKey ? ' is-pressing' : ''
      return (
        <div
          key={i}
          className={`c-sum-card ${variantClass}${doneClass}${pressingClass}`}
          onPointerDown={() => onPointerDown(targetKey, i, v, pressKey)}
          onPointerUp={onPointerEndOrLeave}
          onPointerLeave={onPointerEndOrLeave}
          onPointerCancel={onPointerEndOrLeave}
          onContextMenu={(e) => onContextMenu(e, targetKey, i, v)}
          onClick={() => onChipClick(targetKey, i, v, 10)}
        >
          {v}
        </div>
      )
    })}
  </div>
)

const ServantCompactSummary: React.FC<SummaryControlsProps> = ({
  ascCur,
  skillCur,
  appendCur,
  gtSkill,
  gtAppend,
  applyStart,
}) => {
  const {
    pressedKey,
    handlePointerDown,
    handlePointerEndOrLeave,
    handleContextMenu,
    handlePipPointerDown,
    handlePipClick,
    handleChipClick,
  } = useSummaryInteractions(ascCur, applyStart)

  return (
    <div className="c-summary-compact active">
      <div className="c-sum-group">
        {[1, 2, 3, 4].map(i => (
          <div
            key={i}
            className={`c-sum-pip${ascCur >= i ? ' lit' : ''}`}
            onPointerDown={handlePipPointerDown}
            onContextMenu={(e) => handleContextMenu(e, 'ascension', 0, ascCur)}
            onClick={() => handlePipClick(i)}
          />
        ))}
      </div>
      <div className="c-sum-div" />
      <SummaryChipGroup
        values={skillCur}
        targetKey="skill"
        prefix="skill"
        variantClass="sk"
        goal={gtSkill}
        pressedKey={pressedKey}
        onPointerDown={handlePointerDown}
        onPointerEndOrLeave={handlePointerEndOrLeave}
        onContextMenu={handleContextMenu}
        onChipClick={handleChipClick}
      />
      <div className="c-sum-div" />
      <SummaryChipGroup
        values={appendCur}
        targetKey="appendSkill"
        prefix="append"
        variantClass="ap"
        goal={gtAppend}
        pressedKey={pressedKey}
        onPointerDown={handlePointerDown}
        onPointerEndOrLeave={handlePointerEndOrLeave}
        onContextMenu={handleContextMenu}
        onChipClick={handleChipClick}
      />
    </div>
  )
}

const ServantCardComponent = ({
  servant,
  state,
  globalState,
  setState,
  onWillStartChange,
  onStartChange,
  lv,
  npLv,
  fouAtk,
  onEditLevel,
}: Props) => {
  const { t } = useTranslation('material')
  const cls = getClassInfo(servant.className)
  const owned = !state.disabled
  const ascCur = state.targets.ascension.ranges[0]?.start ?? 0
  const skillCur = state.targets.skill.ranges.map(r => r.start)
  const appendCur = Array.from({ length: 5 }, (_, i) => state.targets.appendSkill.ranges[i]?.start ?? 0)

  const gtAsc = globalState.targets.ascension.ranges[0]?.end ?? 4
  const gtSkill = globalState.targets.skill.ranges[0]?.end ?? 10
  const gtAppend = globalState.targets.appendSkill.ranges[0]?.end ?? 10

  const ascDone = owned && ascCur >= gtAsc
  const skillDone = owned && skillCur.every(v => v >= gtSkill)
  const appendDone = owned && appendCur.every(v => v >= gtAppend)
  const tierClass = getTierClass(ascDone, skillDone, appendDone)

  const markOwned = useCallback(
    () => setState(s => ({ ...s, disabled: false })),
    [setState]
  )

  const applyStart = useCallback(
    (target: TargetKey, idx: number, prev: number, next: number) => {
      const { min, max } = getTargetBounds(target)
      const clamped = Math.max(min, Math.min(max, next))
      if (clamped === prev) return
      if (onWillStartChange && !onWillStartChange(target, idx, prev, clamped)) return
      setState(s => updateRangeStart(s, target, idx, clamped))
      onStartChange?.(target, idx, prev, clamped)
    },
    [setState, onWillStartChange, onStartChange]
  )

  const levelText = formatLevelText(lv, npLv, fouAtk, t)

  return (
    <div id={`svt-${servant.id}`} className={`c-servant-card${state.disabled ? ' unowned' : ''}${tierClass ? ` ${tierClass}` : ''}`}>
      <div className="c-card-bar">
        <div className={`c-bar-seg${ascDone ? ' done-asc' : ''}`} />
        <div className={`c-bar-seg${skillDone ? ' done-skill' : ''}`} />
        <div className={`c-bar-seg${appendDone ? ' done-append' : ''}`} />
      </div>

      <ServantPortrait servant={servant} cls={cls} />

      <div className="c-servant-body">
        <div className="c-servant-name">{servant.name}</div>
        <div className="c-servant-class-tag" style={{ color: cls.color }}>
          {cls.label}
          {owned && (
            <button
              type="button"
              className="relative ml-1.5 cursor-pointer rounded-sm tabular-nums outline-none after:absolute after:-inset-x-1 after:-inset-y-2 hover:underline focus-visible:underline focus-visible:ring-2 focus-visible:ring-ring"
              style={{ color: 'var(--text2)' }}
              data-testid="servant-card-level"
              aria-label={t('servant-card-level-edit', '{{text}}、{{name}} の Lv・宝具Lv を入れる', {
                text: levelText,
                name: servant.name,
              })}
              onClick={e => onEditLevel?.(servant.id, e.currentTarget)}
            >
              {levelText}
            </button>
          )}
        </div>
      </div>

      {owned && (
        <ServantCompactSummary
          ascCur={ascCur}
          skillCur={skillCur}
          appendCur={appendCur}
          gtSkill={gtSkill}
          gtAppend={gtAppend}
          applyStart={applyStart}
        />
      )}

      {/* 所持から未所持へ戻すのは Lv・宝具Lv の小窓で行うので、所持のカードにはボタンを出さない */}
      {!owned && (
        <div className="c-servant-controls">
          <button type="button" className="c-owned-btn" onClick={markOwned}>
            {t('servant-card-not-owned', '未所持')}
          </button>
        </div>
      )}
    </div>
  )
}

export const ServantCard = memo(ServantCardComponent)
