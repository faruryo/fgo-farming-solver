// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { SquareDialog } from './square-dialog'
import { getClassBoardData } from '../../lib/class-score/board-loader'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => fallback ?? key }),
}))
vi.mock('next/image', () => ({
  default: (props: { alt?: string }) => <span role="img" aria-label={props.alt} />,
}))

const square = getClassBoardData('saber')?.squares[0] ?? null
const noop = () => {}

describe('SquareDialog', () => {
  it('いまの状態を1つだけ出し、同じ状態への操作は出さない', () => {
    expect(square).not.toBeNull()
    render(
      <SquareDialog
        square={square}
        status="target"
        canRetargetBeyond={false}
        isOpen
        onClose={noop}
        onSetStatus={noop}
        onSetRouteTarget={noop}
        onSetRouteUnlocked={noop}
        onRetargetBeyond={noop}
      />,
    )
    expect(screen.getByTestId('square-status').textContent).toBe('目標')
    expect(screen.queryByRole('button', { name: 'ここまでを目標にする' })).toBeNull()
    expect(screen.getByRole('button', { name: 'ここまでを解放済にする' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'このマスを未解放に戻す' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'この先を目標に戻す' })).toBeNull()
  })
})
