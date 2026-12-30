import type { Item } from '../../../interfaces/atlas-academy'
import type { DenominatorMode } from '../../../lib/material-selection-advisor'

export type AdvisorRow = {
  item: Item
  id: string
  /** 実効必要数(育成必要数 + ストックバッファ)。 */
  required: number
  /** 育成計算機由来の生の必要数(バッファ抜き)。 */
  trainingRequired: number
  /** 実際に上乗せされたストックバッファ量(OFF・対象外なら 0)。 */
  stockBuffer: number
  owned: number
  deficiency: number
  allocated: number
  stillShort: number
  /** 1個あたり限界削減量(周回 or AP)。 */
  valuePerCopy: number
  saved: number
  /** ドロップ有・限界価値≈0(他素材集めのついでに揃う)。 */
  byproduct: boolean
  /** フリクエ恒常ドロップ無し。 */
  noDropData: boolean
}

export const advisorUnit = (mode: DenominatorMode) => (mode === 'ap' ? 'AP' : '周回')

/** 数値を見やすく丸める(整数 or 小数1桁)。 */
export const formatAdvisorNumber = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

export function buildAdvisorAdvice(params: {
  candidateCount: number
  total: number
  mode: DenominatorMode
  totalAllocated: number
  totalSaved: number
  top: AdvisorRow | null
  rows: AdvisorRow[]
}): string {
  const { candidateCount, total, mode, totalAllocated, totalSaved, top, rows } = params
  if (candidateCount === 0) {
    return '指令を確認します、先輩。もらえる候補の素材を追加してください。あなたの全不足を周回ソルバーで最適化し、交換でどれを選べば実際に周回数が減るかを割り出します。'
  }
  if (total <= 0) {
    return 'まず「獲得可能総数」を入力してください、先輩。配布枚数や交換券の数を教えていただければ、即座に最適配分を計算します。'
  }
  const byproducts = rows.filter((r) => r.byproduct && r.deficiency > 0)
  if (totalAllocated === 0) {
    if (rows.length > 0 && rows.every((r) => r.noDropData)) {
      return '選択された素材はいずれもフリクエで恒常ドロップしないため、周回数の評価ができません、先輩。ドロップ対象の素材を追加してみてください。'
    }
    if (byproducts.length > 0) {
      const names = byproducts.map((r) => `「${r.item.name}」`).join('・')
      return `${names}は、他の不足素材を集める周回のついでに揃ってしまうため、交換でもらっても周回数は減りません、先輩。交換枠は他の素材に回すのがおすすめです。`
    }
    return '現在、不足している候補がありません、先輩。充足済みのようです。素晴らしい進捗です！'
  }
  const u = advisorUnit(mode)
  const head = top
    ? `最優先は「${top.item.name}」です、先輩。これを ${top.allocated} 個もらうのが最も効率的です。`
    : ''
  const tail =
    mode === 'ap'
      ? 'りんごや石の温存に最適な配分です。'
      : 'リアルの周回時間を最小化する配分です。'
  const byproductNames = byproducts.map((r) => `「${r.item.name}」`).join('・')
  const note =
    byproducts.length > 0
      ? `なお${byproductNames}は他の素材集めのついでに揃うため、交換対象から外しました。`
      : ''
  return `${head} この配分なら、あなたの最適周回プランから合計 約 ${formatAdvisorNumber(totalSaved)} ${u} を削減できます。${tail}${note}`
}
