import { describe, expect, it } from 'vitest'
import { createItemIconUrlOf } from './item-icons'

const items = [
  { id: 5, name: '別のアイテム', icon: '999' },
  { id: 1, name: 'QP', icon: '5' },
  { id: 7101, name: 'セイバーモニュメント', icon: '7101' },
]

describe('createItemIconUrlOf', () => {
  it('文字列の ID で引き、ID と画像番号がずれても画像番号の URL を返す', () => {
    const iconUrlOf = createItemIconUrlOf(items)
    expect(iconUrlOf('1')).toMatch(/\/Items\/5\.png$/)
    expect(iconUrlOf('5')).toMatch(/\/Items\/999\.png$/)
    expect(iconUrlOf('7101')).toMatch(/\/Items\/7101\.png$/)
  })

  it('一覧に無い ID と、一覧の取得前は空を返す', () => {
    expect(createItemIconUrlOf(items)('9999')).toBe('')
    expect(createItemIconUrlOf([])('1')).toBe('')
    expect(createItemIconUrlOf(undefined)('1')).toBe('')
  })
})
