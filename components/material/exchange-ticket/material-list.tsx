'use client'

import { useTranslation } from 'react-i18next'
import { ExchangeEditor } from './exchange-editor'
import type { ExchangeTicketAdvisorProps } from './exchange-ticket-advisor'
import { countOf } from './format'
import { MaterialRow } from './material-row'
import type { RatedMaterial } from './rate-ticket'

const Note = ({ children }: { children: string }) => (
  <p className="px-3 py-2 text-xs" style={{ borderTop: '1px solid var(--border)', color: 'var(--text2)' }}>
    {children}
  </p>
)

type RowsProps = Pick<ExchangeTicketAdvisorProps, 'itemsById' | 'possession' | 'mode'> & {
  rows: RatedMaterial[]
  count: number
  editingId: string | null
  idPrefix: string
  onEdit: (itemId: string) => void
  onCancel: (itemId: string) => void
  onCommit: (itemId: string, qty: number, ownedAfter: number) => void
}

const Rows = ({
  rows,
  count,
  editingId,
  idPrefix,
  onEdit,
  onCancel,
  onCommit,
  itemsById,
  possession,
  mode,
  noDrop,
  noGain,
}: RowsProps & { noDrop: boolean; noGain: boolean }) => (
  <ul>
    {rows.map((row) => {
      const item = itemsById.get(row.id)
      const name = item?.name ?? row.id
      const owned = countOf(possession, row.id)
      const editing = editingId === row.id && count > 0
      return (
        <MaterialRow
          key={row.id}
          row={row}
          name={name}
          icon={item?.icon}
          owned={owned}
          mode={mode}
          noDrop={noDrop}
          noGain={noGain}
          buttonId={`${idPrefix}-did-${row.id}`}
          onExchange={count > 0 && !editing ? () => onEdit(row.id) : undefined}
        >
          {editing && (
            <ExchangeEditor
              // 外で所持数や枚数が変わったら、古い下書きで上書きしないよう作り直す
              key={`${owned}:${count}`}
              name={name}
              max={count}
              owned={owned}
              recommended={row.recommended}
              qtyId={`${idPrefix}-qty`}
              onCancel={() => onCancel(row.id)}
              onCommit={(qty, ownedAfter) => onCommit(row.id, qty, ownedAfter)}
            />
          )}
        </MaterialRow>
      )
    })}
  </ul>
)

/** 券の中の素材の行と、その上下のお知らせ。 */
export const MaterialList = ({
  drops,
  leftover,
  showCountHint,
  ...props
}: RowsProps & Pick<ExchangeTicketAdvisorProps, 'drops'> & { leftover: number; showCountHint: boolean }) => {
  const { t } = useTranslation('material')
  const { rows } = props
  const noDrop = drops.quests.length === 0
  const hasUnknown = rows.some((r) => r.unknown)
  // 比べられない素材があるうちは、「どれも減らない」「残りでは減らない」と言い切れない
  const comparable = !noDrop && !hasUnknown
  const noGain = comparable && rows.every((r) => r.value === 0 && r.recommended === 0)
  return (
    <>
      {noDrop && (
        <Note>
          {drops.isLoading
            ? t('exchange-ticket-drops-loading', 'ドロップ率を読み込んでいます。')
            : t('exchange-ticket-drops-failed', 'ドロップ率を取得できなかったため、どれが得かを比べられません。')}
        </Note>
      )}
      {showCountHint && <Note>{t('exchange-ticket-enter-count', '持っている枚数を入れると、何個もらうとよいかが出ます。')}</Note>}
      {hasUnknown && (
        <Note>{t('exchange-ticket-has-unknown', '所持数が未入力の素材は比べられません。所持数を入れると、おすすめに入ります。')}</Note>
      )}
      {noGain && (
        <Note>{t('exchange-ticket-no-gain', '今の育成では、どれをもらっても周回は減りません。自力で集めると高くつく順に並べています。')}</Note>
      )}
      <Rows {...props} noDrop={noDrop} noGain={noGain} />
      {comparable && !noGain && leftover > 0 && (
        <Note>{t('exchange-ticket-leftover', '残り{{n}}枚は、どれをもらっても今の育成では周回が減りません。', { n: leftover })}</Note>
      )}
    </>
  )
}
