// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SquareDialog, type SquareDialogProps } from './square-dialog'
import { getClassBoardData } from '../../lib/class-score/board-loader'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, fallback?: string) => fallback ?? key }),
}))
vi.mock('next/image', () => ({
  default: (props: { alt?: string; src?: string }) => (
    <span role="img" aria-label={props.alt} data-src={props.src} />
  ),
}))

const catalogMock = vi.hoisted(() => ({
  current: { catalog: null, failed: true } as {
    catalog: { items: { id: number; name: string; icon: string }[] } | null
    failed: boolean
  },
}))
vi.mock('../../hooks/use-material-catalog', () => ({
  useMaterialCatalog: () => catalogMock.current,
}))

const saberSquares = getClassBoardData('saber')?.squares ?? []
const square = saberSquares[0] ?? null
const noop = () => {}

const renderDialog = (props: Partial<SquareDialogProps>) =>
  render(
    <SquareDialog
      square={square}
      status="none"
      canRetargetBeyond={false}
      isOpen
      onClose={noop}
      onSetStatus={noop}
      onSetRouteTarget={noop}
      onSetRouteUnlocked={noop}
      onRetargetBeyond={noop}
      {...props}
    />,
  )

/** 組の見出し → その組のボタンの文言 */
const actionGroups = (): Record<string, (string | null)[]> =>
  Object.fromEntries(
    screen.getAllByRole('group').map((group) => [
      group.getAttribute('aria-label'),
      within(group).getAllByRole('button').map((button) => button.textContent),
    ]),
  ) as Record<string, (string | null)[]>

describe('SquareDialog', () => {
  beforeEach(() => {
    catalogMock.current = { catalog: null, failed: true }
  })

  it.each([
    {
      name: '未解放',
      status: 'none' as const,
      canRetargetBeyond: false,
      groups: { 起点からここまで: ['ここまでを目標にする', 'ここまでを解放済にする'] },
    },
    {
      name: '目標',
      status: 'target' as const,
      canRetargetBeyond: false,
      groups: {
        起点からここまで: ['ここまでを解放済にする'],
        このマスから先: ['このマスの目標を外す'],
      },
    },
    {
      name: '解放済',
      status: 'unlocked' as const,
      canRetargetBeyond: false,
      groups: { このマスから先: ['このマスと先の解放済を未解放に戻す'] },
    },
    {
      name: '解放済',
      status: 'unlocked' as const,
      canRetargetBeyond: true,
      groups: { このマスから先: ['このマスと先の解放済を未解放に戻す', 'この先を目標に戻す'] },
    },
  ])(
    '$name のマス（先を戻せる: $canRetargetBeyond）では、変わる範囲の組ごとに操作を出し、空の組は出さない',
    ({ name, status, canRetargetBeyond, groups }) => {
      expect(square).not.toBeNull()
      renderDialog({ status, canRetargetBeyond })
      expect(screen.getByTestId('square-status').textContent).toBe(name)
      expect(actionGroups()).toEqual(groups)
    },
  )

  it.each([
    { status: 'target' as const, label: 'このマスの目標を外す' },
    { status: 'unlocked' as const, label: 'このマスと先の解放済を未解放に戻す' },
  ])('「$label」は未解放に戻す操作を呼ぶ', async ({ status, label }) => {
    const onSetStatus = vi.fn()
    renderDialog({ status, onSetStatus })
    await userEvent.setup().click(screen.getByRole('button', { name: label }))
    expect(onSetStatus).toHaveBeenCalledExactlyOnceWith('none')
  })

  it('解放に必要な素材を、画像・名前・数で出す', () => {
    catalogMock.current = {
      catalog: { items: (square?.items ?? []).map((it) => ({ id: Number(it.id), name: it.name, icon: it.id === '1' ? '5' : it.id })) },
      failed: false,
    }
    renderDialog({})
    expect(square?.items.length).toBeGreaterThan(0)
    for (const it of square?.items ?? []) {
      const row = screen.getByTestId(`item-row-${it.id}`)
      expect(within(row).getByRole('img', { name: it.name }).dataset.src)
        .toContain(`/Items/${it.id === '1' ? '5' : it.id}.png`)
      expect(within(row).getByText(it.name)).toBeTruthy()
      expect(within(row).getByText(`×${it.amount.toLocaleString()}`)).toBeTruthy()
      // Tooltip のボタンがあると、開いたときに焦点を取り、Escape を1回消費する
      expect(within(row).queryByRole('button')).toBeNull()
    }
  })

  it.each([
    { id: '51', name: '新星のトーチ' },
    { id: '52', name: '明星のトーチ' },
    { id: '53', name: '極星のトーチ' },
  ])('画像の情報を取れないときも、$name を名前で見分けられる', ({ id, name }) => {
    const torchSquare = saberSquares.find((sq) => sq.items.some((it) => it.id === id)) ?? null
    expect(torchSquare).not.toBeNull()
    renderDialog({ square: torchSquare })
    const row = screen.getByTestId(`item-row-${id}`)
    expect(within(row).getByText(name)).toBeTruthy()
    expect(within(row).queryByRole('img')).toBeNull()
  })
})
