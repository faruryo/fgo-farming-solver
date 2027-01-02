# Proposal

## Why

「ガチャおすすめ」は、手持ちの騎の威力を比べて、重ねたり引いたりすると上位3騎が変わるかを出している。Lv ごとの攻撃力は入っているが、フォウくんで上げた攻撃力は1騎ずつの値を持っておらず、全員を +1000 とみなしている。

フォウくんで上げられる攻撃力の上限は 3000 で、+1000 の騎と +3000 の騎では攻撃力が1割以上違いうる。比べるときの差の基準は3%なので、よく育てた騎の順位が実際と変わることがある。

ゲームの「サーヴァント強化」の選択画面は、並びを「ATK強化順」にすると、カードごとに「2,000/3,000」の形で値を出す。今のスクリーンショットの取り込みで読める。

## What Changes

- スクリーンショットの取り込みで、「ATK強化順」の画像からフォウくんで上げた攻撃力と Lv を読む
- 「サーヴァント強化」の画面は、7列に加えて6列の表示も読む
- Lv・宝具Lv を手で入れる小窓に、フォウくんで上げた攻撃力の欄を足す
- 「ガチャおすすめ」の判定で、保存した値を使う。+1000 に届いていない騎、値の無い騎、未所持の騎は、+1000 とみなす
- 比べ方の説明に、グランドサーヴァントの攻撃力 +1000 を入れていないことを書く

やらないこと:

- 「ATK順」の画像の攻撃力から、フォウくんの分を逆算すること。グランドサーヴァントの +1000 と見分けられないため
- フォウくんで上げた HP。威力の比較に使わないため
- 一覧のカードに、フォウくんの攻撃力を出すこと。Lv・宝具Lv だけでカードの幅がほぼ埋まるため
- 「サーヴァント強化」の5列と、「サーヴァントスキル強化」の6列・5列。値の読みまで確かめた画像が無いため

## Capabilities

### Modified Capabilities

- `servant-roster-screenshot-import`: 「ATK強化順」の画像と6列の表示を読む。フォウくんの攻撃力を保存し、手でも入れられるようにする
- `lucky-bag-picker`: 判定に、フォウくんの攻撃力の保存値を使う

archive は `issue-292-feat-material-lv-lv`、`lucky-bag-picker`、`gacha-np-top3`、`gacha-pickup-advice`、`gacha-mid-split`、この変更の順に行う。手で入れる小窓の要件は `issue-292-feat-material-lv-lv` の文面を土台にしているので、先にこちらを archive すると、あとの archive で欄の追加が消える。

## Impact

- `lib/servant-levels.ts`（保存の形に `fouAtk` を足す。キーは変えない）、`lib/servant-roster-import/`、`lib/servant-roster-review.ts`、`lib/np-top3.ts`
- `components/material/servant-level-dialog.tsx`、`servant-roster-import.tsx`、`servant-roster-review.tsx`、`components/gacha/np-note.tsx`
- 更新ジョブ、KV、API、D1 は変えない
