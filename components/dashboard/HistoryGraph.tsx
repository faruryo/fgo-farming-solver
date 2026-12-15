import React, { useState, useEffect, useMemo } from 'react'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslation } from 'react-i18next'
import { FaChartLine } from 'react-icons/fa'
import { Link } from '../common/link'
import { FarmingHistoryChart, HistoryItem, StockFilter, deriveStockMeta, isStock } from '../farming/FarmingHistoryChart'
import { useDashboardFarmingContext } from './DashboardDataProvider'
import { fetchHistory } from '../../lib/dashboard-data'

const useHistoryGraphData = () => {
  const farmingCtx = useDashboardFarmingContext()
  const hasProvider = farmingCtx !== null
  const [standaloneHistory, setStandaloneHistory] = useState<HistoryItem[]>([])
  const [standaloneLoading, setStandaloneLoading] = useState(true)

  useEffect(() => {
    if (hasProvider) return
    let cancelled = false
    fetchHistory()
      .then(data => { if (!cancelled && data) setStandaloneHistory(data) })
      .catch(err => console.error(err))
      .finally(() => { if (!cancelled) setStandaloneLoading(false) })
    return () => {
      cancelled = true
    }
  }, [hasProvider])

  return {
    history: farmingCtx ? farmingCtx.history : standaloneHistory,
    loading: farmingCtx ? farmingCtx.loading : standaloneLoading,
  }
}

export const HistoryGraph: React.FC = () => {
  const { t } = useTranslation(['dashboard', 'common'])
  const { history, loading } = useHistoryGraphData()

  const [stockOverride, setStockOverride] = useState<StockFilter | null>(null)
  const stockMeta = useMemo(() => deriveStockMeta(history), [history])
  const stockFilter = stockOverride ?? stockMeta.defaultFilter

  const filteredHistory = useMemo(
    () => history.filter(h => isStock(h) === (stockFilter === 'stock')),
    [history, stockFilter],
  )

  if (loading) {
    return (
      <div className="u-fgo-card flex justify-center p-8">
        <Loader2 className="animate-spin" style={{ color: 'var(--gold)' }} />
      </div>
    )
  }

  if (history.length < 2) return null

  return (
    <div className="flex flex-col gap-6">
      <div className="flex justify-between items-center">
        <div className="u-section-header mb-0 flex-1">
          <h2 className="u-section-header-title">
            <FaChartLine className="inline-block mr-2 mb-1" />
            {t('計算履歴の推移')}
          </h2>
          <div className="u-section-header-line" />
        </div>
        <div className="flex gap-2">
          <Link href="/farming/history">
            <Button variant="ghost" className="h-6 px-2 text-[10px]" style={{ color: 'var(--gold-dim)' }}>
              {t('common:すべて見る')}
            </Button>
          </Link>
        </div>
      </div>

      <FarmingHistoryChart
        history={filteredHistory}
        stockFilter={stockFilter}
        showStockToggle={stockMeta.bothExist}
        onStockFilterChange={setStockOverride}
      />
    </div>
  )
}
