import { describe, expect, it } from 'vitest'
import { summarizeRoster } from './summarize'
import { image, type CardSpec } from './test-fixtures'

const np = (servant: number, value: number, lv: [number, number] = [80, 80]): CardSpec => ({
  servant,
  np: [value, 5],
  lv,
})

const ctx = { rarityOf: (id: number) => (id === 9 ? 5 : undefined), stored: {} }

describe('summarizeRoster', () => {
  it('並びを読む: 宝具Lv.順・降順の画像を並び順の検査に入れ、外した読みに推定を添える', () => {
    const img = image(0, [[np(1, 5), np(2, 5), np(3, 3), np(4, 5), np(5, 5)]], { key: 'npLv', order: 'desc', owned: 5 })
    const result = summarizeRoster([img], ctx)
    const row3 = result.rows.find((r) => r.servantId === 3)
    expect(row3).toMatchObject({ npLv: null, lv: 80 })
    expect(row3?.review).toMatchObject({ reasons: ['sort-order'], undecided: ['npLv'], npLvCandidates: [3, 5] })
    expect(result.rows.filter((r) => r.review)).toHaveLength(1)
    expect(result).toMatchObject({ unsortedImageCount: 0, shortfall: null })
  })

  it('並びを読めない画像: 値は取り込みの候補にし、並び順の検査と読めたカードの数に入れない', () => {
    const sorted = image(0, [[np(1, 5), np(2, 5)]], { key: 'npLv', order: 'desc', owned: 10 })
    // 並びの向きを読めなかった画像（並び順の検査をすれば「1・5」で両方が外れる）。所持数も比べない
    const unsorted = image(1, [[np(6, 1), np(7, 5)]], { key: 'npLv', order: null, owned: 7 })
    const result = summarizeRoster([sorted, unsorted], ctx)
    expect(result.unsortedImageCount).toBe(1)
    expect(result.rows.map((r) => [r.servantId, r.npLv, r.review])).toEqual([
      [1, 5, null],
      [2, 5, null],
      [6, 1, null],
      [7, 5, null],
    ])
    expect(result.shortfall).toEqual({ owned: 10, read: 2 })
  })

  it('並びの項目を読めない画像も同じ扱いにする', () => {
    const unsorted = image(0, [[np(6, 1), np(7, 5)]], { key: null, order: 'desc', owned: 10 })
    const result = summarizeRoster([unsorted], ctx)
    expect(result.unsortedImageCount).toBe(1)
    expect(result.rows.every((r) => r.review === null)).toBe(true)
    expect(result.shortfall).toBeNull()
  })

  it('撮り漏れ: 重なりを1枚と数え、いちばん多い並びの集まりの数と所持数を比べる', () => {
    const a = image(0, [[np(1, 5), np(2, 5)], [np(3, 5), np(4, 5)]], { key: 'npLv', order: 'desc', owned: 554 })
    const b = image(1, [[np(3, 5), np(4, 5)], [np(5, 5), np(6, 5)]], { key: 'npLv', order: 'desc', owned: 554 })
    const lvOrder = image(2, [[{ servant: 1, lv: [80, 80] }]], { key: 'lv', order: 'desc', owned: 554 })
    expect(summarizeRoster([a, b, lvOrder], ctx).shortfall).toEqual({ owned: 554, read: 6 })
  })

  it('所持数が画像の間で違えば枚数の検査をしない', () => {
    const a = image(0, [[np(1, 5)]], { key: 'npLv', order: 'desc', owned: 554 })
    const b = image(1, [[np(2, 5)]], { key: 'npLv', order: 'desc', owned: 553 })
    expect(summarizeRoster([a, b], ctx).shortfall).toBeNull()
  })

  it('レア度の検査を当てる', () => {
    const img = image(0, [[np(9, 5, [85, 85])]], { key: 'npLv', order: 'desc' })
    const [row] = summarizeRoster([img], ctx).rows
    expect(row.review?.reasons).toEqual(['rarity-mismatch'])
  })

  it('前に取り込んだ値より低い行を「要確認」にする', () => {
    const img = image(0, [[np(1, 5)]], { key: 'npLv', order: 'desc' })
    const [row] = summarizeRoster([img], { ...ctx, stored: { 1: { lv: 90 } } }).rows
    expect(row.review?.reasons).toEqual(['lower-than-saved'])
  })

  describe('サーヴァントスキル強化の画像', () => {
    const skillCard = (servant: number, value: number, skills: [number, number, number]): CardSpec => ({
      servant,
      np: [value, 5],
      skills,
    })

    it('同じ段のサーヴァント強化の画像と重ねる: Lv・宝具Lv は強化の画像から、スキルLv はスキル強化の画像から1つの行にする', () => {
      const enhance = image(0, [[np(1, 5), np(2, 3)]], { key: 'npLv', order: 'desc', owned: 2 })
      const skill = image(1, [[skillCard(1, 5, [9, 10, 9]), skillCard(2, 3, [10, 10, 10])]], {
        key: 'npLv',
        order: 'desc',
        owned: 2,
        screen: 'skill',
      })
      const result = summarizeRoster([enhance, skill], ctx)
      expect(result.rows.map((r) => [r.servantId, r.lv, r.npLv, r.skills, r.review])).toEqual([
        [1, 80, 5, [9, 10, 9], null],
        [2, 80, 3, [10, 10, 10], null],
      ])
      expect(result).toMatchObject({ unsortedImageCount: 0, shortfall: null })
    })

    it('サーヴァント強化の画像とスキル強化の画像は別々につなぐ: 撮り漏れは画面ごとの枚数で比べる', () => {
      // 片方の画面だけでは所持数 4 に足りない（2 + 2 を1つの並びに数えると撮り漏れに気づけない）
      const enhance = image(0, [[np(1, 5), np(2, 5)]], { key: 'npLv', order: 'desc', owned: 4 })
      const skill = image(1, [[skillCard(3, 5, [9, 10, 9]), skillCard(4, 5, [9, 10, 9])]], {
        key: 'npLv',
        order: 'desc',
        owned: 4,
        screen: 'skill',
      })
      expect(summarizeRoster([enhance, skill], ctx).shortfall).toEqual({ owned: 4, read: 2 })
    })

    it('育成計算機のスキルの今の値より低く読んだスキルは、空にして「要確認」にする', () => {
      const skill = image(0, [[skillCard(1, 5, [9, 10, 8])]], { key: 'npLv', order: 'desc', owned: 1, screen: 'skill' })
      const [row] = summarizeRoster([skill], { ...ctx, storedSkills: { '1': [9, 10, 9] } }).rows
      expect(row).toMatchObject({ servantId: 1, npLv: 5, skills: [9, 10, null] })
      expect(row.review).toMatchObject({ reasons: ['lower-than-saved'], undecidedSkills: [2], skillCandidates: [[], [], [8, 9]] })
    })

    it('スキル強化の画像だけ: Lv が無くても「要確認」にならず、保存済みの Lv は取り込む値にしない', () => {
      const skill = image(0, [[skillCard(1, 5, [9, 10, 9])]], { key: 'npLv', order: 'desc', owned: 1, screen: 'skill' })
      const [row] = summarizeRoster([skill], { ...ctx, stored: { '1': { lv: 100, npLv: 5 } } }).rows
      expect(row).toMatchObject({ servantId: 1, lv: null, npLv: 5, skills: [9, 10, 9], review: null })
    })

    it('スキル強化の画像の宝具Lv が並び順に合わなければ、その行を「要確認」にしてもスキルLv は残す', () => {
      const skill = image(0, [[skillCard(1, 5, [9, 10, 9]), skillCard(2, 2, [10, 10, 10]), skillCard(3, 5, [8, 8, 8])]], {
        key: 'npLv',
        order: 'desc',
        owned: 3,
        screen: 'skill',
      })
      const row = summarizeRoster([skill], ctx).rows.find((r) => r.servantId === 2)
      expect(row).toMatchObject({ npLv: null, skills: [10, 10, 10] })
      expect(row?.review?.reasons).toEqual(['sort-order'])
    })
  })

  it('同じ並びを7列と6列で撮った画像が混ざっても、両方に写ったカードを2回数えず、撮り漏れを知らせる', () => {
    const cards = Array.from({ length: 12 }, (_, i) => np(i + 1, 5))
    const sort = { key: 'npLv', order: 'desc', owned: 20 } as const
    const seven = image(0, [cards.slice(0, 7), cards.slice(7)], sort)
    const six = image(1, [cards.slice(0, 6), cards.slice(6)], { ...sort, columns: 6 })
    expect(summarizeRoster([seven, six], ctx).shortfall).toEqual({ owned: 20, read: 12 })
  })

  describe('「ATK強化順」の画像', () => {
    const fou = (servant: number, value: number): CardSpec => ({ servant, lv: [90, 90], fou: [value, 3000] })
    const sort = { key: 'fouAtk', order: 'desc', owned: 300, screen: 'fou' } as const

    it('宝具Lv.順の画像と合わせる: 宝具Lv とフォウくんの値を1つの行にまとめる', () => {
      const enhance = image(0, [[np(1, 5), np(2, 3)]], { key: 'npLv', order: 'desc', owned: 2 })
      const rows = summarizeRoster([enhance, image(1, [[fou(2, 2000), fou(1, 1000)]], sort)], ctx).rows
      expect(rows.map((r) => [r.servantId, r.lv, r.npLv, r.fouAtk, r.review])).toEqual([
        [1, 80, 5, 1000, null],
        [2, 80, 3, 2000, null],
      ])
    })

    it('宝具Lv.順の画像と合わせても、並び順に合わないフォウくんの値を黙って消さず「要確認」にする', () => {
      const enhance = image(0, [[np(2, 3)]], { key: 'npLv', order: 'desc', owned: 1 })
      const images = [enhance, image(1, [[fou(1, 2000), fou(2, 200), fou(3, 2000), fou(4, 2000)]], sort)]
      const row = summarizeRoster(images, ctx).rows.find((r) => r.servantId === 2)
      expect(row).toMatchObject({
        lv: 80,
        npLv: 3,
        fouAtk: null,
        review: { reasons: ['sort-order'], undecided: ['fouAtk'], fouAtkCandidates: [200, 2000] },
      })
    })

    it('宝具Lv が並び順に合わない騎は、ATK強化順の画像で読めていても宝具Lv を「要確認」にする', () => {
      const enhance = image(0, [[np(1, 5), np(2, 3), np(3, 5), np(4, 5)]], { key: 'npLv', order: 'desc', owned: 4 })
      const row = summarizeRoster([enhance, image(1, [[fou(2, 2000)]], sort)], ctx).rows.find((r) => r.servantId === 2)
      expect(row).toMatchObject({
        lv: 80,
        npLv: null,
        fouAtk: 2000,
        review: { reasons: ['sort-order'], undecided: ['npLv'], npLvCandidates: [3, 5] },
      })
    })

    describe('フォウくんの値を読めないカード', () => {
      const unread = (servant: number): CardSpec => ({ servant, lv: [90, 90] })
      const unsure = { reasons: ['unread-fou'], undecided: ['fouAtk'], fouAtkCandidates: [] }

      it('ほかに読みが無い: 黙って抜かさず、Lv を残して「要確認」にする', () => {
        const rows = summarizeRoster([image(0, [[fou(1, 2000), unread(2), fou(3, 1000)]], sort)], ctx).rows
        expect(rows[1]).toMatchObject({ servantId: 2, lv: 90, fouAtk: null, review: unsure })
        expect([rows[0].review, rows[2].review]).toEqual([null, null])
      })

      it('宝具Lv.順の画像と合わせる: Lv・宝具Lv は取り込む値のまま、フォウくんの値だけを決めてもらう', () => {
        const enhance = image(0, [[np(2, 3)]], { key: 'npLv', order: 'desc', owned: 1 })
        expect(summarizeRoster([enhance, image(1, [[unread(2)]], sort)], ctx).rows[0]).toMatchObject({ lv: 80, npLv: 3, fouAtk: null, review: unsure })
      })

      it('重ねて撮ったもう1枚で読めた: その値を取り込む', () => {
        const rows = summarizeRoster([image(0, [[unread(2)]], sort), image(1, [[fou(2, 2000)]], sort)], ctx).rows
        expect(rows).toHaveLength(1)
        expect(rows[0]).toMatchObject({ fouAtk: 2000, review: null })
      })

      it('重ねて撮ったもう1枚に、フォウくんの値はあって Lv が無い: 両方の画像から取り込む', () => {
        const rows = summarizeRoster([image(0, [[unread(2)]], sort), image(1, [[{ servant: 2, fou: [2000, 3000] }]], sort)], ctx).rows
        expect(rows[0]).toMatchObject({ lv: 90, fouAtk: 2000, review: null })
      })

      it('重ねて撮ったもう1枚の値が並び順に合わない: その値を候補に出す', () => {
        const rows = summarizeRoster([image(0, [[fou(1, 2000), fou(2, 200), fou(3, 2000), fou(4, 2000)]], sort), image(1, [[unread(2)]], sort)], ctx).rows
        expect(rows.find((r) => r.servantId === 2)).toMatchObject({ fouAtk: null, review: { undecided: ['fouAtk'], fouAtkCandidates: [200, 2000] } })
      })
    })

    describe('宝具Lv.順の画像に足しても、読めた値を黙って消さない', () => {
      const npSort = { key: 'npLv', order: 'desc', owned: 4 } as const
      const rowOf = (servant: number, npCards: CardSpec[], fouCards: CardSpec[]) =>
        summarizeRoster([image(0, [npCards], npSort), image(1, [fouCards], sort)], ctx).rows.find((r) => r.servantId === servant)

      it('ATK強化順の画像で Lv が検査に落ちた（顔の取り違えもありうる）: フォウくんの値は候補に出して「要確認」にする', () => {
        const row = rowOf(9, [np(9, 5, [90, 90])], [{ servant: 9, lv: [85, 85], fou: [2000, 3000] }])
        expect(row).toMatchObject({
          lv: 90,
          npLv: 5,
          fouAtk: null,
          review: { reasons: ['rarity-mismatch'], undecided: ['fouAtk'], fouAtkCandidates: [2000] },
        })
      })

      it('Lv が検査に落ちて並び順を見ていないフォウくんの値は、並び順に合わなくても黙って取り込まない', () => {
        const row = rowOf(9, [np(9, 5, [90, 90])], [fou(1, 2000), { servant: 9, lv: [85, 85], fou: [200, 3000] }, fou(3, 2000), fou(4, 2000)])
        expect(row).toMatchObject({ fouAtk: null, review: { undecided: ['fouAtk'], fouAtkCandidates: [200] } })
      })

      it('重ねて撮った片方の Lv が検査に落ちた: 高くても使わず、すべての検査に通ったほうを取り込む', () => {
        const images = [
          image(0, [[np(9, 5, [90, 90])]], npSort),
          image(1, [[fou(9, 1000)]], sort),
          image(2, [[{ servant: 9, lv: [85, 85], fou: [3000, 3000] }]], sort),
        ]
        expect(summarizeRoster(images, ctx).rows).toMatchObject([{ lv: 90, npLv: 5, fouAtk: 1000, review: null }])
      })

      it('宝具Lv.順の画像で Lv だけが検査に落ちた: 宝具Lv を残し、Lv は「要確認」のまま', () => {
        const row = rowOf(9, [np(9, 5, [85, 85])], [fou(9, 2000)])
        expect(row).toMatchObject({ lv: null, npLv: 5, fouAtk: 2000, review: { undecided: ['lv'], lvCandidates: [85] } })
      })

      it.each([80, 90])('両方の画像で並び順に合わない（ATK強化順の Lv %i）: 宝具Lv とフォウくんの値の両方を「要確認」にする', (lv) => {
        const fouCards = [2000, 200, 2000, 2000].map((value, i): CardSpec => ({ servant: i + 1, lv: [lv, lv], fou: [value, 3000] }))
        const row = rowOf(2, [np(1, 5), np(2, 3), np(3, 5), np(4, 5)], fouCards)
        expect(row).toMatchObject({
          lv: 80,
          npLv: null,
          fouAtk: null,
          review: { reasons: ['sort-order'], undecided: ['npLv', 'fouAtk'], npLvCandidates: [3, 5], fouAtkCandidates: [200, 2000] },
        })
      })

      it('スキル強化の画像に足した: Lv も ATK強化順の画像から取り込む', () => {
        const skill = image(0, [[{ servant: 1, np: [5, 5], skills: [9, 10, 9] }]], { ...npSort, screen: 'skill' })
        const [row] = summarizeRoster([skill, image(1, [[fou(1, 2000)]], sort)], ctx).rows
        expect(row).toMatchObject({ lv: 90, npLv: 5, fouAtk: 2000, skills: [9, 10, 9], review: null })
      })
    })

    it('重ねて撮った ATK強化順の片方だけでフォウくんの値が検査に落ちた: 通ったほうを取り込む', () => {
      const images = [image(0, [[fou(1, 2000), fou(2, 200), fou(3, 2000), fou(4, 2000)]], sort), image(1, [[fou(2, 2000)]], { ...sort, order: null })]
      expect(summarizeRoster(images, ctx).rows.find((r) => r.servantId === 2)).toMatchObject({ fouAtk: 2000, review: null })
    })

    it('Lv.順の画像と宝具Lv.順の画像の組は、これまでどおり通った読みだけを取り込む', () => {
      const enhance = image(0, [[np(1, 5), np(2, 3), np(3, 5), np(4, 5)]], { key: 'npLv', order: 'desc', owned: 4 })
      const byLv = image(1, [[{ servant: 2, lv: [90, 90] }]], { key: 'lv', order: 'desc', owned: 4 })
      const row = summarizeRoster([enhance, byLv], ctx).rows.find((r) => r.servantId === 2)
      expect(row).toMatchObject({ lv: 90, npLv: null, review: null })
    })

    it('同じサーヴァントを2枚持つ: 高いほうの値を取り込む', () => {
      const rows = summarizeRoster([image(0, [[fou(1, 2000), { servant: 1, lv: [1, 50], fou: [0, 3000] }]], sort)], ctx).rows
      expect(rows).toMatchObject([{ servantId: 1, lv: 90, fouAtk: 2000, review: null }])
    })

    it('多く使った騎までしか撮らなくても、撮り漏れを知らせない', () => {
      expect(summarizeRoster([image(0, [[fou(1, 2000)]], sort)], ctx).shortfall).toBeNull()
    })

    it('並び順に合わない値と、保存値より低い値は「要確認」にする', () => {
      const images = [image(0, [[fou(1, 2000), fou(2, 200), fou(3, 2000), fou(4, 2000)]], sort)]
      const row = summarizeRoster(images, ctx).rows.find((r) => r.servantId === 2)
      expect(row).toMatchObject({ fouAtk: null, review: { reasons: ['sort-order'], undecided: ['fouAtk'], fouAtkCandidates: [200, 2000] } })
      const [lower] = summarizeRoster(images, { ...ctx, stored: { '1': { fouAtk: 3000 } } }).rows
      expect(lower).toMatchObject({ fouAtk: null, review: { reasons: ['lower-than-saved'], fouAtkCandidates: [2000, 3000] } })
    })
  })
})
