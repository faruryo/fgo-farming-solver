// @vitest-environment jsdom
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { BondEstimateTable } from './estimate-table'
import type { groupByQuest } from '../../lib/bond/estimate'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback?: string, params?: Record<string, string | number>) => {
      if (!fallback) return _key
      const values = new Map(Object.entries(params ?? {}))
      return fallback.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(values.get(k) ?? ''))
    },
  }),
}))

type Summary = ReturnType<typeof groupByQuest>

const makeSummary = (teapotRuns: number): Summary => ({
  groups: [
    {
      questId: '190',
      runs: 94,
      ap: 3760,
      pods: 94,
      teapotRuns,
      freeRuns: 0,
      freeEndsAt: null,
      servantCount: 1,
    },
  ],
  total: {
    runs: 322,
    ap: 12_880,
    pods: 322,
    teapotRuns,
    freeRuns: 0,
    freeEndsAt: null,
  },
})

describe('BondEstimateTable shared teapot usage note', () => {
  it('shows the shared teapot usage note when total.teapotRuns > 0', () => {
    render(
      <BondEstimateTable
        summary={makeSummary(20)}
        cards={[]}
        questsById={new Map()}
        plannedLaps={new Map()}
        useApples={false}
      />,
    )
    expect(screen.getByTestId('bond-teapot-note').textContent).toContain('20')
  })

  it('hides the shared teapot usage note when total.teapotRuns is 0', () => {
    render(
      <BondEstimateTable
        summary={makeSummary(0)}
        cards={[]}
        questsById={new Map()}
        plannedLaps={new Map()}
        useApples={false}
      />,
    )
    expect(screen.queryByTestId('bond-teapot-note')).toBeNull()
  })
})
