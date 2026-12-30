'use client'

import { Button } from '@/components/ui/button'
import { Loader2 } from 'lucide-react'
import { signOut } from 'next-auth/react'
import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { AuthButton } from '../common/auth-button'
import { PageHeader } from '../common/page-header'
import { getStats } from './parts/stats-logic'
import { LocalSection } from './parts/local-section'
import {
  CloudAccountInfo,
  CloudDiffDialog,
  CloudSyncHeaderBanner,
  ConflictOrHealthyPanel,
  ShrinkBlockedPanel,
} from './parts/sync-panels'
import { useCloudSync, KEYS, CloudData, MOCK_CLOUD_KEY } from '../../hooks/use-cloud-sync'
import { normalizeCloudResponse } from '../../lib/cloud-sync/parse'
import { formatDate } from '../../lib/format-date'

const localStorageSnapshot = (): Record<string, string | null> =>
  Object.fromEntries(
    KEYS.map((key) => [
      key,
      typeof window === 'undefined' ? null : localStorage.getItem(key),
    ])
  )

const formatCloudSavedAt = (raw: string | undefined): string | null => {
  const time = raw ? new Date(raw).getTime() : NaN
  return Number.isFinite(time) && time > 0 ? formatDate(raw) : null
}

const exportLocalBackup = () => {
  const entries = KEYS.map((key) => [key, localStorage.getItem(key)] as const)
  const data = Object.fromEntries(entries.filter(([, value]) => value))
  const backup = {
    metadata: { version: '1.0', exportedAt: new Date().toISOString(), app: 'fgo-farming-solver' },
    storage: data,
  }
  const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `fgo_farming_backup_${new Date().toISOString().split('T')[0]}.json`
  a.click()
  URL.revokeObjectURL(url)
}

const fetchCloudPayload = async (hasSession: boolean): Promise<CloudData | null> => {
  if (hasSession) {
    const res = await fetch('/api/cloud', { credentials: 'include' })
    return normalizeCloudResponse(await res.json())
  }
  if (process.env.NODE_ENV === 'development') {
    const mock = localStorage.getItem(MOCK_CLOUD_KEY)
    if (mock) return normalizeCloudResponse(JSON.parse(mock))
  }
  return null
}

const CloudSyncBody: React.FC<{
  isCheckingStatus: boolean
  isLoading: boolean
  isSignedIn: boolean
  isShrinkBlocked: boolean
  blockedShrink: NonNullable<ReturnType<typeof useCloudSync>['blockedShrink']> | null
  localStats: ReturnType<typeof useCloudSync>['localStats']
  cloudStats: ReturnType<typeof useCloudSync>['cloudStats']
  cloudData: CloudData | null
  cloudSavedAt: string | null
  items: ReturnType<typeof useCloudSync>['items']
  isSaving: boolean
  hasConflict: boolean
  autoSyncEnabled: boolean
  saveStatus: ReturnType<typeof useCloudSync>['saveStatus']
  hasSession: boolean
  resolveShrinkByRestore: () => void
  resolveShrinkByForce: () => Promise<unknown>
  onLoad: () => void
  onManualSave: () => void
}> = (props) => {
  const { t } = useTranslation('common')
  if (props.isCheckingStatus) {
    return (
      <div className="flex flex-col items-center gap-3 py-4">
        <Loader2 className="animate-spin h-4 w-4" style={{ color: 'var(--gold)' }} />
        <p className="text-xs" style={{ color: 'var(--text2)' }}>
          {props.isLoading ? t('読み込み中...') : t('checking-sync-status', '同期状態を確認しています...')}
        </p>
      </div>
    )
  }
  if (!props.isSignedIn) {
    return <div className="flex justify-center pt-4"><AuthButton /></div>
  }
  const hasCloudStorage = Boolean(props.cloudData && Object.keys(props.cloudData.storage).length > 0)
  return (
    <div className="flex flex-col gap-6 w-full">
      {props.isShrinkBlocked && props.blockedShrink ? (
        <ShrinkBlockedPanel
          blockedShrink={props.blockedShrink}
          localStats={props.localStats}
          cloudStats={props.cloudStats}
          cloudData={props.cloudData}
          cloudSavedAt={props.cloudSavedAt}
          localSnapshot={localStorageSnapshot()}
          keys={KEYS}
          items={props.items}
          isSaving={props.isSaving}
          resolveShrinkByRestore={props.resolveShrinkByRestore}
          resolveShrinkByForce={props.resolveShrinkByForce}
        />
      ) : (
        <ConflictOrHealthyPanel
          hasConflict={props.hasConflict}
          autoSyncEnabled={props.autoSyncEnabled}
          isLoading={props.isLoading}
          isSaving={props.isSaving}
          saveStatus={props.saveStatus}
          hasCloudStorage={hasCloudStorage}
          onLoad={props.onLoad}
          onManualSave={props.onManualSave}
        />
      )}
      {props.hasSession && (
        <Button variant="ghost" size="sm" style={{ color: 'rgba(180,210,240,0.5)' }} onClick={() => signOut()}>
          {t('サインアウト')}
        </Button>
      )}
    </div>
  )
}

const Cloud = () => {
  const { t } = useTranslation('common')
  const {
    session,
    cloudData,
    localStats,
    cloudStats,
    isSaving,
    saveStatus,
    isLoading,
    setIsLoading,
    handleSave,
    applyData,
    isInitializing,
    autoSyncEnabled,
    toggleAutoSync,
    hasConflict,
    blockedShrink,
    resolveShrinkByRestore,
    resolveShrinkByForce,
    items,
  } = useCloudSync()

  const isShrinkBlocked = blockedShrink != null
  const isAlert = isShrinkBlocked || hasConflict
  const cloudSavedAt = formatCloudSavedAt(cloudData?.metadata?.updatedAt)
  const isSignedIn = session != null || (process.env.NODE_ENV === 'development' && Boolean(cloudData))
  const isCheckingStatus = isInitializing || (session != null && !cloudData && !isLoading) || isLoading

  const [isDiffOpen, setIsDiffOpen] = useState(false)
  const [modalMode, setModalMode] = useState<'load' | 'save'>('load')
  const [pendingCloudData, setPendingCloudData] = useState<CloudData | null>(null)

  const handleLoad = async () => {
    setIsLoading(true)
    setModalMode('load')
    try {
      const data = await fetchCloudPayload(session != null)
      if (!data || Object.keys(data.storage).length === 0) return
      setPendingCloudData(data)
      setIsDiffOpen(true)
    } catch (e) {
      console.error(e)
    } finally {
      setIsLoading(false)
    }
  }

  const handleManualSave = async () => {
    if (hasConflict) {
      setModalMode('save')
      setPendingCloudData(cloudData)
      setIsDiffOpen(true)
    } else {
      await handleSave()
    }
  }

  const confirmAction = () => {
    if (modalMode === 'load') {
      if (!pendingCloudData) return
      applyData(pendingCloudData.storage, pendingCloudData.metadata)
    } else {
      void handleSave(true)
    }
    setIsDiffOpen(false)
  }

  const comparisonTarget = modalMode === 'load' ? pendingCloudData : cloudData
  const comparisonStats = comparisonTarget ? getStats(comparisonTarget.storage, items) : null

  return (
    <div className="c-page">
      <div className="c-page-inner">
        <PageHeader en="DATA MANAGEMENT" title={<>{t('クラウドセーブ')} & {t('local-backup-title')}</>} />

        <div className="flex flex-col items-center gap-8 py-8">
          <div className="c-card max-w-[600px] w-full p-8" style={{ border: isAlert ? '1px solid var(--red)' : '1px solid var(--border)' }}>
            <div className="flex flex-col gap-6">
              <CloudSyncHeaderBanner isShrinkBlocked={isShrinkBlocked} hasConflict={hasConflict} />

              {isSignedIn && (
                <CloudAccountInfo
                  userName={session?.user?.name}
                  userEmail={session?.user?.email}
                  autoSyncEnabled={autoSyncEnabled}
                  isAlert={isAlert}
                  toggleAutoSync={toggleAutoSync}
                />
              )}

              <CloudSyncBody
                isCheckingStatus={isCheckingStatus}
                isLoading={isLoading}
                isSignedIn={isSignedIn}
                isShrinkBlocked={isShrinkBlocked}
                blockedShrink={blockedShrink}
                localStats={localStats}
                cloudStats={cloudStats}
                cloudData={cloudData}
                cloudSavedAt={cloudSavedAt}
                items={items}
                isSaving={isSaving}
                hasConflict={hasConflict}
                autoSyncEnabled={autoSyncEnabled}
                saveStatus={saveStatus}
                hasSession={session != null}
                resolveShrinkByRestore={resolveShrinkByRestore}
                resolveShrinkByForce={resolveShrinkByForce}
                onLoad={() => void handleLoad()}
                onManualSave={() => void handleManualSave()}
              />
            </div>
          </div>

          <LocalSection exportLocal={exportLocalBackup} />
        </div>

        <CloudDiffDialog
          open={isDiffOpen}
          modalMode={modalMode}
          localStats={localStats}
          comparisonStats={comparisonStats}
          onClose={() => setIsDiffOpen(false)}
          onConfirm={confirmAction}
        />
      </div>
    </div>
  )
}

export default Cloud
