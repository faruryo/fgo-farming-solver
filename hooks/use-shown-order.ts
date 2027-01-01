'use client'

import { useState } from 'react'

type Placed = { id: number; quiet?: boolean }

const signature = (items: readonly Placed[]) => items.map(item => `${item.id}${item.quiet ? '-' : ''}`).join()

/**
 * 表示中の順と折りたたみの中身（`quiet`）は、開いたとき・`key` が変わったとき・`resort` を呼んだときだけ取り直す。
 * `current` は今の状態で並べ直した結果。
 */
export const useShownOrder = <T extends Placed>(current: readonly T[], key: string) => {
  const [saved, setSaved] = useState({ key, items: current })
  if (saved.key !== key) setSaved({ key, items: current })
  const byId = new Map(current.map(item => [item.id, item]))
  const shown = saved.items.flatMap(({ id, quiet }) => {
    const item = byId.get(id)
    return item ? [{ ...item, quiet }] : []
  })
  return {
    shown,
    // 終了して消えた分だけ違うときは、並びは変わっていない
    stale: signature(current) !== signature(shown),
    resort: () => setSaved({ key, items: current }),
  }
}
