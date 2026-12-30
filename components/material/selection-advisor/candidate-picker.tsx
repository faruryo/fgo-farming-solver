'use client'

import Image from 'next/image'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import type { Item } from '../../../interfaces/atlas-academy'
import { getItemIconUrl } from '../../../lib/get-item-icon-url'

export type AddableItem = {
  it: Item
  id: string
  required: number
  deficiency: number
}

const PickerOptionList = ({
  items,
  activeIndex,
  listRef,
  onHover,
  onSelect,
}: {
  items: AddableItem[]
  activeIndex: number
  listRef: React.RefObject<HTMLDivElement | null>
  onHover: (index: number) => void
  onSelect: (id: string) => void
}) => (
  <div
    ref={listRef}
    id="material-picker-list"
    role="listbox"
    className="flex max-h-64 flex-col overflow-y-auto"
  >
    {items.length === 0 ? (
      <div className="px-2 py-3 text-center text-xs" style={{ color: 'var(--text3)' }}>
        該当する素材がありません
      </div>
    ) : (
      items.map(({ it, id, deficiency }, i) => (
        <button
          key={id}
          id={`material-picker-opt-${id}`}
          type="button"
          role="option"
          aria-selected={i === activeIndex}
          onMouseMove={() => onHover(i)}
          onClick={() => onSelect(id)}
          className="flex items-center gap-2 rounded px-2 py-1.5 text-left text-sm transition-colors aria-selected:bg-[var(--accent)]"
        >
          {it.icon ? (
            <Image
              src={getItemIconUrl(it.icon)}
              alt=""
              width={24}
              height={24}
              className="flex-shrink-0 rounded"
            />
          ) : (
            <span className="h-6 w-6 flex-shrink-0 rounded" style={{ background: 'var(--border)' }} />
          )}
          <span className="min-w-0 flex-1 truncate" style={{ color: 'var(--text)' }}>
            {it.name}
          </span>
          {deficiency > 0 && (
            <span className="flex-shrink-0 text-xs" style={{ color: 'var(--red)' }}>
              不足 {deficiency}
            </span>
          )}
        </button>
      ))
    )}
  </div>
)

function handlePickerKeyDown(params: {
  e: React.KeyboardEvent<HTMLInputElement>
  compositionEndAt: number
  filteredAddable: AddableItem[]
  activeIndex: number
  setActiveIndex: (idx: number) => void
  listEl: HTMLDivElement | null
  onPick: (id: string) => void
}) {
  const { e, compositionEndAt, filteredAddable, activeIndex, setActiveIndex, listEl, onPick } = params
  // IME 変換確定の Enter / 変換候補移動の矢印キーは素通しする。
  // Safari は確定 Enter の keydown を compositionend の直後に isComposing=false で送るため、
  // 変換終了から 100ms 以内のキーも変換中として扱う。
  if (e.nativeEvent.isComposing || e.timeStamp - compositionEndAt < 100 || filteredAddable.length === 0) {
    return
  }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const n = filteredAddable.length
    const next = (activeIndex + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
    setActiveIndex(next)
    listEl?.children.item(next)?.scrollIntoView?.({ block: 'nearest' })
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const picked = filteredAddable.at(activeIndex)
    if (picked) onPick(picked.id)
  }
}

const PickerSearchInput = ({
  inputRef,
  query,
  activeItemId,
  onQueryChange,
  onCompositionEnd,
  onKeyDown,
}: {
  inputRef: React.RefObject<HTMLInputElement | null>
  query: string
  activeItemId: string | undefined
  onQueryChange: (value: string) => void
  onCompositionEnd: (timeStamp: number) => void
  onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void
}) => (
  <Input
    ref={inputRef}
    type="search"
    value={query}
    placeholder="素材名で検索…"
    onChange={(e) => onQueryChange(e.target.value)}
    onCompositionEnd={(e) => onCompositionEnd(e.timeStamp)}
    onKeyDown={onKeyDown}
    role="combobox"
    aria-expanded
    aria-controls="material-picker-list"
    aria-activedescendant={activeItemId ? `material-picker-opt-${activeItemId}` : undefined}
    aria-label="素材名で検索"
  />
)

function useAutoFocusOnOpen(open: boolean, ref: React.RefObject<HTMLInputElement | null>) {
  // autoFocus だと Portal が body 先頭にレンダリングされる都合でページ最上部へスクロールしてしまうため、
  // Popover が開いた後にプログラムでフォーカスする。
  useEffect(() => {
    if (!open) return
    const id = setTimeout(() => ref.current?.focus(), 30)
    return () => clearTimeout(id)
  }, [open, ref])
}

export const CandidatePicker = ({
  addableItems,
  onAdd,
}: {
  addableItems: AddableItem[]
  onAdd: (id: string) => void
}) => {
  const [pickerOpen, setPickerOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const pickerListRef = useRef<HTMLDivElement>(null)
  const compositionEndAtRef = useRef(Number.NEGATIVE_INFINITY)

  useAutoFocusOnOpen(pickerOpen, searchInputRef)

  const filteredAddable = useMemo(() => {
    const q = query.trim().toLowerCase()
    return q ? addableItems.filter(({ it }) => it.name.toLowerCase().includes(q)) : addableItems
  }, [addableItems, query])

  const pickItem = (id: string) => {
    onAdd(id)
    setPickerOpen(false)
    setQuery('')
    setActiveIndex(0)
  }

  return (
    <Popover
      open={pickerOpen}
      onOpenChange={(open) => {
        setPickerOpen(open)
        setActiveIndex(0)
        if (!open) setQuery('')
      }}
    >
      <PopoverTrigger
        render={<Button type="button" variant="outline" size="sm" disabled={addableItems.length === 0} aria-label="候補素材を追加" />}
      >
        + 候補素材を追加
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-2 p-2">
        <PickerSearchInput
          inputRef={searchInputRef}
          query={query}
          activeItemId={filteredAddable.at(activeIndex)?.id}
          onQueryChange={(value) => { setQuery(value); setActiveIndex(0) }}
          onCompositionEnd={(ts) => { compositionEndAtRef.current = ts }}
          onKeyDown={(e) => handlePickerKeyDown({
            e,
            compositionEndAt: compositionEndAtRef.current,
            filteredAddable,
            activeIndex,
            setActiveIndex,
            listEl: pickerListRef.current,
            onPick: pickItem,
          })}
        />
        <PickerOptionList
          items={filteredAddable}
          activeIndex={activeIndex}
          listRef={pickerListRef}
          onHover={setActiveIndex}
          onSelect={pickItem}
        />
      </PopoverContent>
    </Popover>
  )
}
