'use client'

import { useId, useRef, useState, type RefObject, type SubmitEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { NumberField } from '@/components/ui/number-field'
import { Label } from '@/components/ui/label'
import {
  levelOf,
  SERVANT_LEVEL_FIELDS,
  type ServantLevel,
  type ServantLevelEdit,
  type ServantLevelField,
} from '../../lib/servant-levels'
import { levelFieldRange, levelFieldValue, readLevelField } from '../../lib/servant-roster-review'

type Fields = Record<ServantLevelField, number | null>

type Props = {
  open: boolean
  /** 直しているサーヴァント（閉じ終わるまで残す） */
  servant: { id: number; name: string } | null
  /** そのサーヴァントの今の保存値 */
  level: ServantLevel | undefined
  onOpenChange: (open: boolean) => void
  onOpenChangeComplete?: (open: boolean) => void
  /** 閉じたときにフォーカスを戻す要素（false を返すとフォーカスを動かさない） */
  finalFocus?: () => HTMLElement | null | false
  /** 欄のとおりに置き換える（値が今の保存値と同じときは呼ばない） */
  onSave: (servantId: number, edit: ServantLevelEdit) => void
  /** 未所持に戻す（欄の書きかけは保存しない） */
  onMarkUnowned?: (servantId: number) => void
}

const fieldsOf = (level: ServantLevel | undefined): Fields => ({
  lv: level?.lv ?? null,
  npLv: level?.npLv ?? null,
  fouAtk: level?.fouAtk ?? null,
})

/** ラベルつきの数字の欄（範囲に無い値は aria-invalid で示す） */
const LevelInput = ({
  field,
  id,
  label,
  value,
  invalid,
  inputRef,
  onChange,
}: {
  field: ServantLevelField
  id: string
  label: string
  value: number | null
  invalid: boolean
  inputRef?: RefObject<HTMLInputElement | null>
  onChange: (value: number | null) => void
}) => (
  <div className="flex flex-col gap-1.5">
    <Label htmlFor={id}>{label}</Label>
    <NumberField
      id={id}
      ref={inputRef}
      {...levelFieldRange(field)}
      value={value}
      onValueChange={next => onChange(next)}
      aria-invalid={invalid || undefined}
      className="tabular-nums"
    />
  </div>
)

/** Lv・宝具Lv・フォウくんの欄 */
const LevelInputs = ({
  id,
  fields,
  invalid,
  lvInputRef,
  onChange,
}: {
  id: string
  fields: Fields
  invalid: (field: ServantLevelField) => boolean
  lvInputRef: RefObject<HTMLInputElement | null>
  onChange: (field: ServantLevelField, value: number | null) => void
}) => {
  const { t } = useTranslation('material')
  const labels = {
    lv: t('servant-level-dialog-lv', 'Lv'),
    npLv: t('servant-level-dialog-np-lv', '宝具Lv'),
    fouAtk: t('servant-level-dialog-fou-atk', 'フォウくん（ATK）'),
  }
  return (
    <div className="grid grid-cols-2 gap-3">
      {SERVANT_LEVEL_FIELDS.map(field => (
        <LevelInput
          key={field}
          field={field}
          id={`${id}-${field}`}
          label={levelOf(labels, field)}
          value={levelOf(fields, field)}
          invalid={invalid(field)}
          inputRef={field === 'lv' ? lvInputRef : undefined}
          onChange={value => onChange(field, value)}
        />
      ))}
    </div>
  )
}

/** 欄の入力。開いた時点の保存値で始め、開いている間に保存値が変わっても書き換えない */
const useLevelFields = (open: boolean, level: ServantLevel | undefined) => {
  const [fields, setFields] = useState<Fields>(() => fieldsOf(level))
  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) setFields(fieldsOf(level))
  }
  const setField = (field: ServantLevelField, value: number | null) => setFields(prev => ({ ...prev, [field]: value }))
  const invalid = (field: ServantLevelField) => readLevelField(field, levelOf(fields, field)).kind === 'invalid'
  const edit: Fields = {
    lv: levelFieldValue('lv', fields.lv),
    npLv: levelFieldValue('npLv', fields.npLv),
    fouAtk: levelFieldValue('fouAtk', fields.fouAtk),
  }
  return { fields, setField, invalid, anyInvalid: SERVANT_LEVEL_FIELDS.some(invalid), edit }
}

const LevelDialogFooter = ({
  saveDisabled,
  onMarkUnowned,
  onCancel,
}: {
  saveDisabled: boolean
  onMarkUnowned: () => void
  onCancel: () => void
}) => {
  const { t } = useTranslation('material')
  return (
    <DialogFooter>
      {/* 所持の操作なので、値を決める「保存」「キャンセル」から離して左端に置く */}
      <Button type="button" variant="ghost" className="sm:mr-auto" onClick={onMarkUnowned}>
        {t('servant-level-dialog-mark-unowned', '未所持に戻す')}
      </Button>
      <Button type="button" variant="outline" onClick={onCancel}>
        {t('servant-level-dialog-cancel', 'キャンセル')}
      </Button>
      <Button type="submit" disabled={saveDisabled}>
        {t('servant-level-dialog-save', '保存')}
      </Button>
    </DialogFooter>
  )
}

/**
 * 1騎の Lv・宝具Lv・フォウくんで上げた攻撃力を手で入れる小窓。欄の入力はこの部品の中に持ち、開いたときの保存値で始める
 * （開いている間に同期で保存値が変わっても、打っている欄は書き換えない）。
 */
export const ServantLevelDialog = ({
  open,
  servant,
  level,
  onOpenChange,
  onOpenChangeComplete,
  finalFocus,
  onSave,
  onMarkUnowned,
}: Props) => {
  const { t } = useTranslation('material')
  const lvInputRef = useRef<HTMLInputElement>(null)
  const id = useId()
  const { fields, setField, invalid, anyInvalid, edit } = useLevelFields(open, level)

  const handleSubmit = (e: SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!servant || anyInvalid) return
    if (SERVANT_LEVEL_FIELDS.some(field => levelOf(edit, field) !== ((level && levelOf(level, field)) ?? null))) onSave(servant.id, edit)
    onOpenChange(false)
  }

  const handleMarkUnowned = () => servant && (onMarkUnowned?.(servant.id), onOpenChange(false))

  return (
    <Dialog open={open} onOpenChange={next => onOpenChange(next)} onOpenChangeComplete={onOpenChangeComplete}>
      <DialogContent showCloseButton={false} initialFocus={lvInputRef} finalFocus={finalFocus} className="sm:max-w-xs">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
          <DialogHeader>
            <DialogTitle>{servant?.name}</DialogTitle>
          </DialogHeader>
          <LevelInputs id={id} fields={fields} invalid={invalid} lvInputRef={lvInputRef} onChange={setField} />
          <DialogDescription>{t('servant-level-dialog-note', '空にして保存すると消えます')}</DialogDescription>
          <LevelDialogFooter
            saveDisabled={anyInvalid}
            onMarkUnowned={handleMarkUnowned}
            onCancel={() => onOpenChange(false)}
          />
        </form>
      </DialogContent>
    </Dialog>
  )
}
