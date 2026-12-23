'use client'

import React, { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { Info } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { Skeleton } from '@/components/ui/skeleton'
import { useLocalStorage } from '../../hooks/use-local-storage'
import { useMasterLevel } from '../../hooks/use-master-level'
import { STORAGE_KEYS } from '../../lib/constants/storage-keys'
import { MAX_MASTER_LEVEL } from '../../lib/master-profile/max-ap'
import { computeApPace, NATURAL_AP_PER_DAY, type ApBudget } from '../../lib/ap-budget'

/** 所持黄金の果実数の localStorage キー（端末ローカル: KEYS 非登録）。 */
const GOLDEN_FRUIT_KEY = STORAGE_KEYS.EVENTS_GOLDEN_FRUIT

/**
 * AP予算に使うマスターレベル（→ 最大AP）と所持黄金の果実数。箱計画と交換所で同じ保存先を読む。
 * `loaded` は両方の保存値を読み終えたか（読む前の値は既定値なので、表示側はそれまで出さない）。
 */
export const useApBudgetProfile = () => {
  const { level: masterLevel, setLevel: setMasterLevel, maxAp, loaded: masterLevelLoaded } = useMasterLevel()
  const [goldenFruitOwned, setGoldenFruitOwned, goldenFruitLoaded] = useLocalStorage<number>(GOLDEN_FRUIT_KEY, 0)
  const loaded = masterLevelLoaded && goldenFruitLoaded
  return { masterLevel, setMasterLevel, maxAp, goldenFruitOwned, setGoldenFruitOwned, loaded }
}

export const StatBlock: React.FC<{ label: string; value: React.ReactNode; sub?: string }> = ({ label, value, sub }) => (
  <div className="flex flex-col gap-0.5">
    <p className="text-[10px] font-medium uppercase tracking-wide" style={{ color: 'var(--text3)' }}>
      {label}
    </p>
    <p className="text-xl font-bold" style={{ color: 'var(--text)' }}>
      {value}
    </p>
    {sub && (
      <p className="text-[10px]" style={{ color: 'var(--text3)' }}>
        {sub}
      </p>
    )}
  </div>
)

/** マスターレベルと所持黄金の果実の欄。 */
const ApBudgetFields: React.FC<{ profile: ReturnType<typeof useApBudgetProfile> }> = ({ profile }) => {
  const { t } = useTranslation('events')
  const { masterLevel, setMasterLevel, maxAp, goldenFruitOwned, setGoldenFruitOwned } = profile
  return (
    <>
      <div className="flex flex-col gap-1">
        <Label className="text-xs">
          {t('マスターレベル')}
        </Label>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={1}
            max={MAX_MASTER_LEVEL}
            value={masterLevel}
            onChange={e =>
              setMasterLevel(
                Math.min(MAX_MASTER_LEVEL, Math.max(1, Math.floor(Number(e.target.value)) || 1)),
              )
            }
            aria-label={t('マスターレベル')}
            className="w-24 text-sm"
          />
          <span className="text-xs" style={{ color: 'var(--text3)' }}>
            {t('最大APN', { ap: maxAp })}
          </span>
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <Label className="text-xs">
          {t('所持黄金の果実')}
        </Label>
        <Input
          type="number"
          min={0}
          value={goldenFruitOwned}
          onChange={e => setGoldenFruitOwned(Math.max(0, Math.floor(Number(e.target.value))))}
          aria-label={t('所持黄金の果実')}
          className="w-24 text-sm"
          placeholder="0"
        />
      </div>
    </>
  )
}

/** AP予算の入力欄（マスターレベル + 所持黄金の果実）。保存値を読み終えるまでは欄の代わりに読み込み中を出す。 */
export const ApBudgetInputs: React.FC = () => {
  const { t } = useTranslation('events')
  const profile = useApBudgetProfile()
  return (
    <div
      className="rounded-lg p-4 flex flex-col gap-3"
      style={{ background: 'var(--panel2)', border: '1px solid var(--border)' }}
    >
      <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>
        {t('AP予算')}
      </p>
      {profile.loaded ? (
        <ApBudgetFields profile={profile} />
      ) : (
        <div aria-busy="true" className="flex flex-col gap-3">
          <Skeleton className="h-14 w-48" />
          <Skeleton className="h-14 w-32" />
        </div>
      )}
      <p className="text-[10px]" style={{ color: 'var(--text3)' }}>
        {t('AP予算入力注記')}
      </p>
    </div>
  )
}

// 開いたまま操作しなくても、残り日数と終了後の非表示が追いつくよう1分ごとに読み直す。
const subscribeMinute = (onChange: () => void) => {
  const id = setInterval(onChange, 60_000)
  return () => clearInterval(id)
}
// getSnapshot は続けて呼ばれても同じ値を返す必要があるので分単位に丸める。SSR/hydration 中は 0（未判定）。
const getNowSec = () => Math.floor(Date.now() / 60_000) * 60

type EventPeriod = { startedAt: number; endedAt: number }
const ceil1 = (x: number) => (Math.ceil(x * 10) / 10).toFixed(1)

/** 残りの会期で必要AP を割った1日あたりのペース。開催中のイベントでだけ出す。 */
const ApPaceLine: React.FC<{ apBudget: ApBudget; period: EventPeriod }> = ({ apBudget, period }) => {
  const { t } = useTranslation('events')
  const nowSec = useSyncExternalStore(subscribeMinute, getNowSec, () => 0)
  // 開催前は、周回できない開始までの日数まで数えてしまうので出さない。
  const pace = nowSec >= period.startedAt && nowSec > 0 ? computeApPace(apBudget.needAp, apBudget.maxAp, period.endedAt, nowSec, apBudget.boxFruitAp) : null
  if (!pace) return null
  const values = {
    // 切り上げ: 終了間際の「0.0 日」と、わずかに足りないときの「回復 約 0.0 回」を出さない。
    days: ceil1(pace.daysLeft),
    ap: pace.apPerDay.toLocaleString(),
    restores: ceil1(pace.restoresPerDay),
  }
  const needsRestores = pace.restoresPerDay > 0
  // 自然回復だけで足りるなら果実は要らないので、果実入りの文面は自然回復で足りないときだけ出す。
  const naturalEnough = apBudget.needAp <= pace.daysLeft * NATURAL_AP_PER_DAY
  const withFruit = needsRestores
    ? t('event-ap-pace-box-fruit', '終了まで {{days}} 日。1日あたり {{ap}} AP（自然回復と箱の果実のほかに、回復 約 {{restores}} 回）', values)
    : t('event-ap-pace-natural-box-fruit', '終了まで {{days}} 日。1日あたり {{ap}} AP（自然回復と箱の果実で足ります）', values)
  const withoutFruit = needsRestores
    ? t('event-ap-pace', '終了まで {{days}} 日。1日あたり {{ap}} AP（自然回復のほかに、回復 約 {{restores}} 回）', values)
    : t('event-ap-pace-natural', '終了まで {{days}} 日。1日あたり {{ap}} AP（自然回復で足ります）', values)
  const text = apBudget.boxFruitAp > 0 && !naturalEnough ? withFruit : withoutFruit
  return (
    <p data-testid="ap-pace" className="text-xs" style={{ color: 'var(--text2)' }}>
      {text}
    </p>
  )
}

/**
 * AP予算内訳（回復の回数 → 黄金の果実 → 聖晶石 → 課金額）。箱計画と交換所で同じ項目・並び。
 * `period`（イベントの開始と終了の秒）を渡すと、会期内に終えるための1日あたりのペースも出す。
 */
export const ApBudgetBreakdown: React.FC<{ apBudget: ApBudget; period?: EventPeriod }> = ({ apBudget, period }) => {
  const { t } = useTranslation('events')
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <p className="text-xs font-semibold" style={{ color: 'var(--text3)' }}>
          {t('AP予算内訳')}
        </p>
        <Tooltip>
          <TooltipTrigger className="flex-shrink-0 cursor-default" style={{ color: 'var(--text3)' }}>
            <Info size={13} />
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-[260px] text-left leading-relaxed">
            {t('課金額換算説明')}
          </TooltipContent>
        </Tooltip>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {apBudget.boxFruitAp > 0 && (
          <StatBlock label={t('event-ap-box-fruit', '箱から出る果実')} value={`${apBudget.boxFruitAp.toLocaleString()} AP`} />
        )}
        <StatBlock
          label={t('event-ap-restores', '回復の回数')}
          value={apBudget.totalRestores.toLocaleString()}
          sub={t('最大AP基準', '最大AP {{maxAp}} 基準', { maxAp: apBudget.maxAp })}
        />
        <StatBlock
          label={t('黄金の果実消費', '黄金の果実')}
          value={apBudget.goldenFruitUsed.toLocaleString()}
          sub={t('所持N', '所持 {{count}}', { count: apBudget.goldenFruitOwned })}
        />
        <StatBlock
          label={t('必要聖晶石', '必要聖晶石')}
          value={apBudget.quartzCount.toLocaleString()}
        />
        <StatBlock
          label={t('課金額目安', '課金額目安')}
          value={`¥${apBudget.yen.toLocaleString()}`}
        />
      </div>
      {period && <ApPaceLine apBudget={apBudget} period={period} />}
    </div>
  )
}
