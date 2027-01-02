# Proposal

## Why

「ガチャおすすめ」の top3 は順位だけを出すので、なぜその騎が上に来るのかが分からない。オーナーから「ロウヒがかなり強めに出ている理由を知りたい。数値になった理由を説明してほしいので、サーヴァントごとの周回強さランキングの専用ページを作る」と要望があった。

宝具のデータは掛け終わった倍率だけを持ち、内訳が無い。また top3 の「混成」は七騎士への相性の平均なので、どの相手にも1.5倍のバーサーカーが高く出る。実際の周回クエストの敵で比べると順位が変わる騎がいる。

オーナーは、宝具・聖杯・金フォウのどれに使うと周回が楽になるかも比べたいと言っている。手持ちの同じ計算を使うので、同じページに置く。

## What Changes

- 新しいページ「周回の強さランキング」（`/servants/ranking`）を作り、ナビと、手持ちの top3 の見出しの下から行けるようにする
- 「強さ」では、役割ごとに、周回クエストに実際に出る敵への威力の平均で並べる。騎を押すと、威力の内訳と、まん中の騎と比べて何倍かを出す
- 「何に使うと伸びるか」では、手持ちの騎ごとに、宝具+1・Lv100・Lv120・フォウ2000 のそれぞれで、上位3騎に上がる周回クエストの件数を並べる
- 宝具のデータに、威力の内訳を足す
- 味方の前提を、宝具の色ごとの定番サポート2騎から、どの色も同じ1騎ぶん（攻撃力 +20%、カード +50%）に変える。「ガチャおすすめ」の top3 と件数も、この前提で計算する

やらないこと:

- ダメージの数値の表示と、敵の HP に届くかの判定
- 聖杯・金フォウの必要数と、2つ以上の強化を組み合わせた比較
- 「ガチャおすすめ」の top3 の並べ方の変更（味方の前提のほかは変えない）

## Capabilities

### New Capabilities

- `servant-strength-ranking`: 周回の強さランキングと、強化の比較

### Modified Capabilities

- `master-data`: 宝具のデータに、威力の内訳を足す

味方の前提は、まだ archive していない `gacha-quest-hits`（master-data）と `servant-fou-atk`（lucky-bag-picker）の要件を直接直す。archive は `gacha-quest-hits` の後に行う。

## Impact

- `lib/servant-np/`（作り方の版番号を上げる）、`lib/np-quest-hits.ts`、`lib/np-top3.ts`、新しい `lib/np-strength.ts`
- `app/servants/ranking/`、`components/strength/`、`components/common/nav.tsx`、`components/gacha/top3-panel.tsx`、`hooks/use-servant-np.ts`
