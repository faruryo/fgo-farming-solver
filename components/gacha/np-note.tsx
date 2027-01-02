'use client'

import React from 'react'
import { useTranslation } from 'react-i18next'

/** 比べ方の説明。`ranking` は周回の強さのページで、召喚と top3 の見方だけの行を出さない */
export const NpNote = ({ quests, ranking }: { quests: boolean; ranking?: boolean }) => {
  const { t } = useTranslation('gacha')
  const gachaOnly = (line: string) => (ranking ? [] : [line])
  const lines = [
    t('method-power', '攻撃力 × 宝具の倍率 × カード × クラスの補正 × 相手への相性に、自分のスキル（強化後、Lv10）とクラススキル、宝具の攻撃の前に掛かる強化を入れて比べています。味方は、宝具の色ごとに定番の2騎のスキルを受ける前提です（Buster は光のコヤンスカヤ、Arts はアルトリア・キャスター、Quick はルーラーのスカサハ＝スカディ）。最終は、礼装「黒の聖杯」（最大解放、Lv100）も付けた前提です。'),
    t('method-excluded-effects', '確率や条件（HP・場・相手）で変わる強化と、特定のクエストだけの強化は入れていません。'),
    ...gachaOnly(t('method-class-special', 'クラスへの特攻は、そのクラスの相手への威力に入れています。ほかの特攻は「特攻なら」として別に数えます。')),
    t('method-margin', '差が3%より小さいときは、上がったと数えません。'),
    ...gachaOnly(t('method-mix', '「混成」は、七騎士それぞれへの相性の平均で比べています。')),
    ...(ranking ? [t('strength-method-enemy', '強さは、実際に出る敵の割合で比べています。クラスごとの相性を平均する手持ちの top3 の「混成」とは、順位が違うことがあります。')] : []),
    ...gachaOnly(t('method-attribute', '天地人の相性と、選んだ天地人への特攻は、手持ちの top3 で天地人を選んだときに、最終の順位と騎数にだけ入れます。召喚ごとの「top3 が上がる」数には入れていません。')),
    t('method-party', 'ほかの味方からの強化、NPのためやすさ、耐久、イベントの特攻は入っていません。'),
    t('method-lv', 'Lv が上限まで育っていない騎は、上限まで育てた場合の威力で比べています。'),
    t('method-fou', 'フォウくんで上げた攻撃力は、育成計算機で入れた値を使います。+1000 まではすぐ上げられるので、届いていない騎と入れていない騎は +1000 とみなします。'),
    t('method-grand', 'グランドサーヴァントの攻撃力 +1000 は、選び直せるので入れていません。'),
    t('method-mid', '道中は、味方の宝具威力を2割以上上げるか、味方のNPを20%以上ためられる騎だけで比べています。道中・単体は、途中に敵が1体だけ出るクエスト向けです。'),
    ...(quests
      ? [
          t('method-quests', '周回クエストは、直近1年に始まったイベントの 90++ 以上と、冠位研鑽戦（冠位名代戦を含む）、オーディール・コールです。1回しか挑めない高難易度クエストは数えません。敵のクラス・天地人・特性が同じものは1件にまとめています。'),
          t('method-quest-hits', '件数は、ウェーブごとの敵への相性（クラスと天地人）と特攻を入れて比べています。敵の HP に届くかは見ていません。戦闘中に付く状態への特攻も数えていません。'),
          t('method-quest-roles', '単体の役割は、ウェーブの HP の半分以上を持つ敵がいるときに、その1体を相手に数えます。'),
        ]
      : []),
  ]
  return (
    <div className="border-t border-[color:var(--border)] pt-3 text-xs text-[color:var(--text2)]">
      <b>{t('method-title', '威力の見方（目安）')}</b>
      <ul className="list-disc pl-5">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  )
}
