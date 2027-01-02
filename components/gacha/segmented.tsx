'use client'

import React from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

const ITEM_CLASS =
  'h-11 px-3 rounded-none! focus-visible:-outline-offset-4 text-xs font-semibold text-[color:var(--text2)] hover:bg-[color:var(--accent)] data-[pressed]:bg-[color:var(--navy)] data-[pressed]:text-white aria-pressed:bg-[color:var(--navy)] aria-pressed:text-white'

type SegmentedProps<V extends string> = {
  label: string
  value: V
  options: readonly (readonly [V, string])[]
  onChange: (value: V) => void
}

/** どれか1つを選ぶ、つながったボタン */
export const Segmented = <V extends string>({ label, value, options, onChange }: SegmentedProps<V>) => (
  <ToggleGroup
    value={[value]}
    onValueChange={(values: string[]) => {
      const next = options.find(([v]) => v === values[0])
      if (next) onChange(next[0])
    }}
    spacing={0}
    aria-label={label}
    className="flex-wrap overflow-hidden rounded-md bg-[color:var(--panel2)] shadow-[inset_0_0_0_1px_var(--gold-dim)]"
  >
    {options.map(([v, text]) => (
      <ToggleGroupItem key={v} value={v} className={ITEM_CLASS}>
        {text}
      </ToggleGroupItem>
    ))}
  </ToggleGroup>
)
