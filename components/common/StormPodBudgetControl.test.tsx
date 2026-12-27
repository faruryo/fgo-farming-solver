// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  StormPodBudgetControl,
  StormPodBudgetStatusBadge,
} from './StormPodBudgetControl'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string, options?: Record<string, unknown>) =>
      Object.entries(options ?? {}).reduce(
        (text, [key, value]) => text.replace(`{{${key}}}`, String(value)),
        fallback,
      ),
  }),
}))

describe('StormPodBudgetControl', () => {
  it('invokes onChange for presets and numeric input edits', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()

    const { rerender } = render(
      <StormPodBudgetControl maxPods={null} onChange={onChange} />,
    )

    await user.click(screen.getByRole('button', { name: '手持ち上限 (9)' }))
    expect(onChange).toHaveBeenLastCalledWith(9)

    rerender(<StormPodBudgetControl maxPods={9} onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: '使わない (0)' }))
    expect(onChange).toHaveBeenLastCalledWith(0)

    rerender(<StormPodBudgetControl maxPods={0} onChange={onChange} />)
    await user.click(screen.getByRole('button', { name: '制限なし' }))
    expect(onChange).toHaveBeenLastCalledWith(null)

    rerender(<StormPodBudgetControl maxPods={null} onChange={onChange} />)
    const input = screen.getByRole('spinbutton', {
      name: 'ストーム・ポッドの上限回数',
    })
    await user.type(input, '5')
    expect(onChange).toHaveBeenLastCalledWith(5)

    rerender(<StormPodBudgetControl maxPods={5} onChange={onChange} />)
    await user.clear(input)
    expect(onChange).toHaveBeenLastCalledWith(null)
  })
})

describe('StormPodBudgetStatusBadge', () => {
  it.each([
    { maxPods: null, expected: '制限なし' },
    { maxPods: 0, expected: 'ポッドなし' },
    { maxPods: 9, expected: 'ポッド上限 9個' },
  ])('renders $expected when maxPods is $maxPods', ({ maxPods, expected }) => {
    render(<StormPodBudgetStatusBadge maxPods={maxPods} />)
    expect(screen.getByText(expected)).toBeInTheDocument()
  })
})
