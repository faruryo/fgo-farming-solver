'use client'

import { useCallback, useRef, useState, type RefObject } from 'react'

/** Lv・宝具Lv の小窓の開閉と、閉じたあとのフォーカスの戻し先 */
export function useLevelDialogState(servantFilterRef: RefObject<HTMLSelectElement | null>) {
  const [levelDialogOpen, setLevelDialogOpen] = useState(false)
  const [levelEditing, setLevelEditing] = useState<{ servantId: number; button: HTMLButtonElement } | null>(null)
  const markedUnownedRef = useRef<number | null>(null)

  const handleEditLevel = useCallback((servantId: number, button: HTMLButtonElement) => {
    setLevelEditing({ servantId, button })
    setLevelDialogOpen(true)
  }, [])

  const handleLevelDialogOpenChangeComplete = useCallback(
    (open: boolean) => {
      if (open) return
      setLevelEditing(null)
      const id = markedUnownedRef.current
      if (id === null) {
        // 保存した値で絞り込みから外れたカードのボタンには、フォーカスを戻せない
        if (levelEditing && !levelEditing.button.isConnected) servantFilterRef.current?.focus()
        return
      }
      markedUnownedRef.current = null
      const ownedButton = document.getElementById(`svt-${id}`)?.querySelector<HTMLButtonElement>('.c-owned-btn')
      ;(ownedButton ?? servantFilterRef.current)?.focus()
    },
    [levelEditing, servantFilterRef],
  )

  const handleLevelDialogFinalFocus = () => (markedUnownedRef.current === null ? levelEditing?.button ?? null : false)

  const markPendingUnowned = useCallback((servantId: number) => {
    markedUnownedRef.current = servantId
  }, [])

  return {
    levelDialogOpen,
    setLevelDialogOpen,
    levelEditing,
    markPendingUnowned,
    handleEditLevel,
    handleLevelDialogOpenChangeComplete,
    handleLevelDialogFinalFocus,
  }
}
