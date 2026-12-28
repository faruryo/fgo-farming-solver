'use client'

import React from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ComparisonView } from './comparison-view'
import { ShrinkDiff } from './shrink-diff'
import type { Stats } from './stats-logic'
import type { CloudData, KEYS } from '../../../hooks/use-cloud-sync'
import type { PayloadScale } from '../../../lib/cloud-sync/shrink-guard'
import type { EnrichedItem } from '../../../lib/get-items'

export type BlockedShrinkState = {
  next: PayloadScale
  cloud: PayloadScale | null
  missingKeys: string[]
}

const getHeaderTitle = (isShrinkBlocked: boolean, hasConflict: boolean, t: ReturnType<typeof useTranslation>['t']) => {
  if (isShrinkBlocked) return t('shrink-guard-blocked-title', '保存を中断しています')
  if (hasConflict) return 'Sync Conflict Detected'
  return 'Cloud Sync'
}

const HeaderStatusBody: React.FC<{ isShrinkBlocked: boolean; hasConflict: boolean }> = ({
  isShrinkBlocked,
  hasConflict,
}) => {
  const { t } = useTranslation('common')
  if (isShrinkBlocked) {
    return (
      <div className="flex flex-col gap-2 p-4 rounded-xl" style={{ background: 'rgba(255,0,0,0.05)' }}>
        <p className="text-sm font-bold" style={{ color: 'var(--red)' }}>
          {t('shrink-guard-title', 'クラウドのデータが大きく減ります')}
        </p>
        <p className="text-xs" style={{ color: 'var(--text2)' }}>
          {t(
            'shrink-guard-blocked-description',
            'クラウドのデータが大きく減る保存を止めています。解決するまで自動保存は止まったままです。下の件数を見比べて、クラウドから読み込むか、このまま保存するかを選んでください。',
          )}
        </p>
      </div>
    )
  }
  if (hasConflict) {
    return (
      <div className="flex flex-col gap-2 p-4 rounded-xl" style={{ background: 'rgba(255,0,0,0.05)' }}>
        <p className="text-sm font-bold" style={{ color: 'var(--red)' }}>
          {t('cloud-conflict-title', 'クラウドに新しいデータがあります')}
        </p>
        <p className="text-xs" style={{ color: 'var(--text2)' }}>
          {t('cloud-conflict-description', 'この端末のデータは、クラウドに保存されているデータより古い状態です（他の端末で更新された可能性があります）。新しいデータを上書きしないよう、自動保存を停止しています。「読み込み」でクラウドのデータを取り込んでください。')}
        </p>
      </div>
    )
  }
  return <p className="text-sm" style={{ color: 'var(--text2)' }}>{t('cloud-description')}</p>
}

export const CloudSyncHeaderBanner: React.FC<{
  isShrinkBlocked: boolean
  hasConflict: boolean
}> = ({ isShrinkBlocked, hasConflict }) => {
  const { t } = useTranslation('common')
  const isAlert = isShrinkBlocked || hasConflict
  const title = getHeaderTitle(isShrinkBlocked, hasConflict, t)

  return (
    <>
      <div className="flex items-center gap-3">
        <div className="p-2 rounded-lg" style={{ background: isAlert ? 'rgba(255,0,0,0.1)' : 'rgba(154,114,36,0.1)' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={isAlert ? 'var(--red)' : 'var(--gold)'} strokeWidth="2">
            <path d="M17.5 19c.7 0 1.3-.2 1.8-.7.5-.5.7-1.1.7-1.8 0-.5-.1-.9-.4-1.3-.2-.4-.6-.7-1-.9 0-.1 0-.2.1-.3 0-1.4-.5-2.6-1.5-3.5-1-.9-2.1-1.4-3.5-1.4-.9 0-1.8.2-2.6.7-.8.5-1.4 1.1-1.8 1.9-.3-.1-.6-.2-.9-.2-1.1 0-2.1.4-2.8 1.2s-1.1 1.7-1.1 2.8c0 1.1.4 2.1 1.2 2.8.8.8 1.7 1.2 2.8 1.2h10z" />
          </svg>
        </div>
        <p className="font-bold" style={{ color: isAlert ? 'var(--red)' : 'var(--gold)' }}>{title}</p>
      </div>
      <HeaderStatusBody isShrinkBlocked={isShrinkBlocked} hasConflict={hasConflict} />
    </>
  )
}

export const CloudAccountInfo: React.FC<{
  userName?: string | null
  userEmail?: string | null
  autoSyncEnabled: boolean
  isAlert: boolean
  toggleAutoSync: () => void
}> = ({ userName, userEmail, autoSyncEnabled, isAlert, toggleAutoSync }) => {
  const { t } = useTranslation('common')
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 px-4 py-3 rounded-xl" style={{ background: 'rgba(154,114,36,0.04)', border: '1px solid rgba(154,114,36,0.1)' }}>
        <div className="flex items-center gap-3">
          <div className="w-2 h-2 rounded-full" style={{ background: '#60c890' }} />
          <p className="text-xs font-medium" style={{ color: 'var(--text)' }}>
            {userName || 'Local Dev User'}
          </p>
        </div>
        {userEmail && (
          <p className="text-[10px] pl-5" style={{ color: 'var(--text2)' }}>{userEmail}</p>
        )}
      </div>

      <div className="flex items-center px-1">
        <label htmlFor="auto-sync" className="text-sm flex-1 cursor-pointer" style={{ color: 'var(--text2)' }}>
          {t('auto-sync-label', 'クラウド同期を自動化する')}
        </label>
        <Switch
          id="auto-sync"
          checked={autoSyncEnabled}
          disabled={isAlert}
          onCheckedChange={() => toggleAutoSync()}
          size="sm"
          className="gold-switch"
        />
      </div>
    </div>
  )
}

const ShrinkScaleCards: React.FC<{
  blockedShrink: BlockedShrinkState
  cloudSavedAt: string | null
  deviceId?: string
}> = ({ blockedShrink, cloudSavedAt, deviceId }) => {
  const { t } = useTranslation('common')
  const summarizeScale = (scale: PayloadScale | null) =>
    scale == null
      ? t('shrink-guard-unknown', '読み取れません')
      : `${t('shrink-guard-servants', 'サーヴァント')} ${scale.servants} / ${t('shrink-guard-possessions', '所持素材の種類')} ${scale.possessions}`
  const summarizeLevels = (scale: PayloadScale) =>
    `${t('shrink-guard-servant-levels', 'Lv・宝具Lv を持つサーヴァント')} ${scale.leveledServants}`

  return (
    <>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-xl p-3" style={{ border: '1px solid var(--border)' }}>
          <div className="mb-1 font-medium" style={{ color: 'var(--text2)' }}>{t('shrink-guard-next', '保存しようとした内容')}</div>
          <div style={{ color: 'var(--text)' }}>{summarizeScale(blockedShrink.next)}</div>
          <div style={{ color: 'var(--text)' }}>{summarizeLevels(blockedShrink.next)}</div>
        </div>
        <div className="rounded-xl p-3" style={{ border: '1px solid var(--border)' }}>
          <div className="mb-1 font-medium" style={{ color: 'var(--text2)' }}>{t('shrink-guard-cloud', 'クラウド')}</div>
          <div style={{ color: 'var(--text)' }}>{summarizeScale(blockedShrink.cloud)}</div>
          {blockedShrink.cloud != null && <div style={{ color: 'var(--text)' }}>{summarizeLevels(blockedShrink.cloud)}</div>}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-xl p-3" style={{ border: '1px solid var(--border)' }}>
          <div className="mb-1 font-medium" style={{ color: 'var(--text2)' }}>{t('shrink-guard-cloud-saved-at', 'クラウドの最終保存')}</div>
          <div style={{ color: 'var(--text)' }}>{cloudSavedAt ?? t('shrink-guard-unknown', '読み取れません')}</div>
        </div>
        <div className="rounded-xl p-3" style={{ border: '1px solid var(--border)' }}>
          <div className="mb-1 font-medium" style={{ color: 'var(--text2)' }}>{t('shrink-guard-cloud-device', '保存した端末')}</div>
          <div className="break-all" style={{ color: 'var(--text)' }}>{deviceId || t('shrink-guard-unknown', '読み取れません')}</div>
        </div>
      </div>
    </>
  )
}

export const ShrinkBlockedPanel: React.FC<{
  blockedShrink: BlockedShrinkState
  localStats: Stats | null
  cloudStats: Stats | null
  cloudData: CloudData | null
  cloudSavedAt: string | null
  localSnapshot: Record<string, string | null>
  keys: typeof KEYS
  items: EnrichedItem[]
  isSaving: boolean
  resolveShrinkByRestore: () => void
  resolveShrinkByForce: () => Promise<unknown>
}> = ({
  blockedShrink,
  localStats,
  cloudStats,
  cloudData,
  cloudSavedAt,
  localSnapshot,
  keys,
  items,
  isSaving,
  resolveShrinkByRestore,
  resolveShrinkByForce,
}) => {
  const { t } = useTranslation('common')
  return (
    <div className="flex flex-col gap-4 w-full">
      {localStats != null && cloudStats != null && blockedShrink.cloud != null && (
        <ComparisonView localStats={localStats} cloudStats={cloudStats} show={true} />
      )}
      <ShrinkScaleCards
        blockedShrink={blockedShrink}
        cloudSavedAt={cloudSavedAt}
        deviceId={cloudData?.metadata?.deviceId}
      />
      {blockedShrink.missingKeys.length > 0 && (
        <div className="rounded-xl p-3 text-xs" style={{ border: '1px solid var(--border)', color: 'var(--text2)' }}>
          {t('shrink-guard-missing-keys', '保存内容から消えている項目')} {blockedShrink.missingKeys.length}
          <div className="mt-1 break-all" style={{ color: 'var(--text)' }}>{blockedShrink.missingKeys.join(', ')}</div>
        </div>
      )}
      {cloudData != null && (
        <ShrinkDiff next={localSnapshot} cloud={cloudData.storage} keys={keys} items={items} />
      )}
      <div className="flex flex-col sm:flex-row gap-3 w-full">
        <Button
          className="sm:flex-1 h-11 text-sm"
          variant="outline"
          style={{ borderColor: 'var(--gold-dim)', color: 'var(--gold)' }}
          onClick={resolveShrinkByRestore}
        >
          {t('読み込み')}
        </Button>
        <Button
          className="sm:flex-1 h-11 text-sm"
          variant="destructive"
          onClick={() => void resolveShrinkByForce()}
          disabled={isSaving}
        >
          {isSaving && <Loader2 className="animate-spin h-3 w-3 mr-1" />}
          {t('shrink-guard-force', 'このまま保存する')}
        </Button>
      </div>
    </div>
  )
}

export const ConflictOrHealthyPanel: React.FC<{
  hasConflict: boolean
  autoSyncEnabled: boolean
  isLoading: boolean
  isSaving: boolean
  saveStatus: unknown
  hasCloudStorage: boolean
  onLoad: () => void
  onManualSave: () => void
}> = ({ hasConflict, autoSyncEnabled, isLoading, isSaving, saveStatus, hasCloudStorage, onLoad, onManualSave }) => {
  const { t } = useTranslation('common')
  if (hasConflict) {
    return (
      <div className="flex flex-col sm:flex-row gap-3 w-full">
        <Button
          className="sm:flex-1 h-11 text-sm"
          variant="outline"
          style={{ borderColor: 'var(--gold-dim)', color: 'var(--gold)' }}
          onClick={onLoad}
          disabled={isLoading || !hasCloudStorage}
        >
          {isLoading && <Loader2 className="animate-spin h-3 w-3 mr-1" />}
          {t('読み込み')}
        </Button>
        <Button
          className="sm:flex-1 h-11 text-sm"
          variant="destructive"
          onClick={onManualSave}
          disabled={isSaving || saveStatus === true}
        >
          {isSaving && <Loader2 className="animate-spin h-3 w-3 mr-1" />}
          {t('cloud-force-overwrite', 'クラウドを強制上書き')}
        </Button>
      </div>
    )
  }
  return (
    <div
      className="w-full p-4 rounded-xl"
      style={{ background: autoSyncEnabled ? 'rgba(154,114,36,0.05)' : 'rgba(255,255,255,0.02)', border: '1px dashed var(--gold-dim)' }}
    >
      <div className="flex items-center gap-3">
        {autoSyncEnabled ? (
          <>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--gold)" strokeWidth="2">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
            <p className="font-bold" style={{ fontSize: '14px', color: 'var(--gold)' }}>{t('cloud-sync-healthy', 'クラウドとの同期は正常です')}</p>
          </>
        ) : (
          <>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--text2)" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <p style={{ fontSize: '14px', color: 'var(--text2)' }}>{t('cloud-auto-sync-stopped', '自動同期が停止しています')}</p>
          </>
        )}
      </div>
    </div>
  )
}

export const CloudDiffDialog: React.FC<{
  open: boolean
  modalMode: 'load' | 'save'
  localStats: Stats | null
  comparisonStats: Stats | null
  onClose: () => void
  onConfirm: () => void
}> = ({ open, modalMode, localStats, comparisonStats, onClose, onConfirm }) => {
  const { t } = useTranslation('common')
  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent
        className="max-w-xl overflow-y-auto max-h-[80vh] rounded-[20px]"
        style={{ background: 'var(--bg)', border: '1px solid var(--border)' }}
      >
        <DialogHeader>
          <DialogTitle style={{ color: 'var(--gold)' }}>
            {modalMode === 'load' ? t('data-comparison') : t('cloud-overwrite-confirm-title', 'クラウド上書きの確認')}
          </DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-6">
          <p className="text-sm" style={{ color: 'var(--text2)' }}>
            {modalMode === 'load'
              ? t('cloud-load-confirm-message')
              : t('cloud-overwrite-confirm-message', 'クラウドにある新しいデータを、現在のローカルデータで強制的に上書きします。よろしいですか？')}
          </p>
          {localStats && comparisonStats && (
            <ComparisonView localStats={localStats} cloudStats={comparisonStats} show={true} />
          )}
        </div>
        <DialogFooter className="gap-3">
          <Button variant="ghost" onClick={onClose}>{t('キャンセル')}</Button>
          <Button variant={modalMode === 'load' ? 'default' : 'destructive'} onClick={onConfirm}>
            {modalMode === 'load' ? t('データを適用する') : 'クラウドを上書きする'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
