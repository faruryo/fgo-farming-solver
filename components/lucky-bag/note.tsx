import React from 'react'
import { Link } from '../common/link'

/** 手持ちの入力が足りないときの案内と、入力する画面へのリンク */
export const Note = ({
  text,
  linkLabel,
}: {
  text: string
  linkLabel: string
}) => (
  <div className="flex flex-col items-start rounded-lg border border-[color:var(--gold-dim)] bg-[color:var(--panel2)] px-3 pt-2 text-[13px]">
    <p>{text}</p>
    <Link
      href="/material"
      className="inline-flex min-h-11 items-center underline underline-offset-4"
    >
      {linkLabel}
    </Link>
  </div>
)
