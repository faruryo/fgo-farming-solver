// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { renderToString } from 'react-dom/server'
import { ApBudgetBreakdown, ApBudgetInputs } from './ApBudget'
import { computeApBudget } from '../../lib/ap-budget'

vi.mock('react-i18next', async () => (await import('./events-i18n-test-utils')).eventsTranslationMock())

describe('ApBudgetInputs', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => localStorage.clear())

  it('マスターレベルと黄金の果実の入力が保存先の値を変える', () => {
    render(<ApBudgetInputs />)

    fireEvent.change(screen.getByLabelText('マスターレベル'), { target: { value: '157' } })
    fireEvent.change(screen.getByLabelText('所持 黄金の果実'), { target: { value: '5' } })

    expect(localStorage.getItem('masterLevel')).toBe('157')
    expect(localStorage.getItem('events/goldenFruit')).toBe('5')
    expect(screen.getByText('最大AP 144')).toBeInTheDocument()
  })

  it('片方の入力欄で変えた所持数が、もう片方の入力欄にも同じ値で出る', () => {
    render(
      <>
        <div data-testid="a"><ApBudgetInputs /></div>
        <div data-testid="b"><ApBudgetInputs /></div>
      </>,
    )
    const a = within(screen.getByTestId('a'))
    const b = within(screen.getByTestId('b'))

    fireEvent.change(a.getByLabelText('所持 黄金の果実'), { target: { value: '5' } })
    expect(b.getByLabelText('所持 黄金の果実')).toHaveValue(5)

    fireEvent.change(b.getByLabelText('マスターレベル'), { target: { value: '157' } })
    expect(a.getByLabelText('マスターレベル')).toHaveValue(157)
  })

  it('保存値を読む前は既定のマスターレベルと黄金の果実の 0 の欄を出さず、読み終えたら保存値の欄になる', () => {
    localStorage.setItem('masterLevel', '157')
    localStorage.setItem('events/goldenFruit', '5')

    const container = document.createElement('div')
    container.innerHTML = renderToString(<ApBudgetInputs />)
    expect(within(container).queryByLabelText('マスターレベル')).toBeNull()
    expect(within(container).queryByLabelText('所持 黄金の果実')).toBeNull()
    expect(within(container).queryByDisplayValue('0')).toBeNull()
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull()

    render(<ApBudgetInputs />)
    expect(screen.getByLabelText('マスターレベル')).toHaveValue(157)
    expect(screen.getByLabelText('所持 黄金の果実')).toHaveValue(5)
    expect(document.querySelector('[aria-busy="true"]')).toBeNull()
  })

  it('アンマウントして描画し直しても、保存した値が出る', async () => {
    const { unmount } = render(<ApBudgetInputs />)
    fireEvent.change(screen.getByLabelText('所持 黄金の果実'), { target: { value: '5' } })
    unmount()

    render(<ApBudgetInputs />)
    expect(await screen.findByDisplayValue('5')).toBe(screen.getByLabelText('所持 黄金の果実'))
  })
})

describe('ApBudgetBreakdown', () => {
  const budget = computeApBudget(1000, 144, 3)

  it('computeApBudget の結果どおりに回復の回数・黄金の果実・聖晶石・課金額を出す', () => {
    render(<ApBudgetBreakdown apBudget={budget} />)

    expect(budget).toMatchObject({ totalRestores: 7, goldenFruitUsed: 3, quartzCount: 4, yen: 238 })
    const value = (label: string) => screen.getByText(label).nextElementSibling?.textContent
    expect(value('回復の回数')).toBe('7')
    expect(value('黄金の果実')).toBe('3')
    expect(screen.getByText('所持 3')).toBeInTheDocument()
    expect(value('必要聖晶石')).toBe('4')
    expect(value('課金額目安')).toBe('¥238')
  })

  it('回復の回数 → 黄金の果実 → 聖晶石 → 課金額の4項目をこの順で出す', () => {
    render(<ApBudgetBreakdown apBudget={budget} />)

    const labels = [...(screen.getByText('黄金の果実').closest('.grid')?.children ?? [])].map(
      c => c.firstElementChild?.textContent,
    )
    expect(labels).toEqual(['回復の回数', '黄金の果実', '必要聖晶石', '課金額目安'])
  })

  it('会期中はペースを出し、終了後・終了の時刻なしでは出さない', () => {
    const nowSec = 1_800_000_000 // 分の境目ちょうど
    vi.useFakeTimers({ toFake: ['Date'], now: nowSec * 1000 })
    const big = computeApBudget(10080, 144)
    const { unmount } = render(<ApBudgetBreakdown apBudget={big} endedAt={nowSec + 10 * 86400} />)
    expect(screen.getByTestId('ap-pace')).toHaveTextContent(/終了まで 10\.0 日。1日あたり 1,008 AP（自然回復のほかに、回復 約 5\.0 回）/)
    unmount()

    const small = render(<ApBudgetBreakdown apBudget={computeApBudget(1000, 144)} endedAt={nowSec + 10 * 86400} />)
    expect(screen.getByTestId('ap-pace')).toHaveTextContent('自然回復で足ります')
    small.unmount()

    const ended = render(<ApBudgetBreakdown apBudget={big} endedAt={nowSec} />)
    expect(screen.queryByTestId('ap-pace')).toBeNull()
    ended.unmount()

    render(<ApBudgetBreakdown apBudget={big} />)
    expect(screen.queryByTestId('ap-pace')).toBeNull()
    vi.useRealTimers()
  })
})
