import { describe, expect, it } from 'vitest'
import {
  buildServantNpData,
  type NpSourceFunction,
  type NpSourcePhantasm,
  type NpSourceServant,
  type NpSourceSkill,
  type TraitRef,
} from './build'

const round4 = (value: number) => Number(value.toFixed(4))
const levels = (...values: number[]) => values.map(Value => ({ Value }))
const flat = (value: number) => levels(value, value, value, value, value)

const damage = (overrides: Partial<NpSourceFunction> = {}): NpSourceFunction => ({
  funcType: 'damageNp',
  funcTargetType: 'enemyAll',
  svals: levels(3000, 4000, 4500, 4750, 5000),
  ...overrides,
})

const buff = (
  type: string,
  value: number,
  { target = 'self', sval = {}, functvals, ...rest }: { target?: string; sval?: object; functvals?: TraitRef[]; ckOpIndv?: TraitRef[]; script?: object; ckSelfIndv?: { name: string }[] } = {},
): NpSourceFunction => ({
  funcType: 'addStateShort',
  funcTargetType: target,
  functvals,
  buffs: [{ name: type, type, ...rest }],
  svals: [{ Value: value, ...sval }],
})

const phantasm = (functions: NpSourceFunction[], overrides: Partial<NpSourcePhantasm> = {}): NpSourcePhantasm => ({
  id: 1,
  card: '2',
  name: '宝具',
  functions,
  ...overrides,
})

const skill = (functions: NpSourceFunction[], overrides: Partial<NpSourceSkill> = {}): NpSourceSkill => ({
  id: 1,
  num: 1,
  functions,
  ...overrides,
})

const servant = (overrides: Partial<NpSourceServant> = {}): NpSourceServant => ({
  id: 1,
  collectionNo: 1,
  name: 'テスト',
  type: 'normal',
  className: 'saber',
  rarity: 5,
  attribute: 'human',
  traits: [],
  atkGrowth: Array.from({ length: 120 }, (_, i) => i + 1),
  skills: [],
  classPassive: [],
  noblePhantasms: [phantasm([damage()])],
  ...overrides,
})

const build = (...servants: NpSourceServant[]) =>
  buildServantNpData(
    servants,
    { saber: { lancer: 2000, archer: 500, beast2: 1500, shielder: 1000 } },
    { saber: 1000 },
    { human: { sky: 1100, earth: 900 } },
  )

const one = (overrides: Partial<NpSourceServant>) => build(servant(overrides)).servants['1']

describe('buildServantNpData', () => {
  it('keeps only playable servants that have a collection number', () => {
    const data = build(
      servant(),
      servant({ id: 2, type: 'heroine' }),
      servant({ id: 3, type: 'enemy' }),
      servant({ id: 4, collectionNo: 0 }),
    )

    expect(Object.keys(data.servants)).toEqual(['1', '2'])
    expect(data.affinity.saber).toMatchObject({ lancer: 2, archer: 0.5, ruler: 1 })
  })

  it('multiplies the damage by the card and lists the attack from the level cap to 120', () => {
    const result = one({})

    // 味方1騎ぶん（攻撃力 +20%、カード +50%）で 1.8 倍。最終は礼装の宝具威力 +80% で、さらに 1.8 倍
    expect(result.attacks).toMatchObject([
      { range: 'all', power: [8.1, 10.8, 12.15, 12.825, 13.5], finalPower: [14.58, 19.44, 21.87, 23.085, 24.3] },
    ])
    expect([result.atk.at(0), result.atk.at(-1), result.atk.length]).toEqual([90, 120, 31])
  })

  it('keeps the factors of the multiplier apart', () => {
    const result = buildServantNpData(
      [servant({
        noblePhantasms: [phantasm([damage({ svals: flat(6000) })], { card: '3' })],
        skills: [skill([buff('upCommandall', 200, { ckSelfIndv: [{ name: 'cardQuick' }] }), buff('upNpdamage', 200)])],
      })],
      { saber: {} },
      { saber: 1100 },
      {},
    ).servants['1']
    const [attack] = result.attacks

    expect(attack.parts).toEqual({
      card: 'quick',
      np: [6, 6, 6, 6, 6],
      cardRate: 0.8,
      classRate: 1.1,
      attack: { self: 0, ally: 0.2 },
      cardPower: { self: 0.2, ally: 0.5 },
      npPower: { self: 0.2, essence: 0.8 },
    })
    expect([attack.power[0], attack.finalPower?.[0]]).toEqual([12.9254, 21.5424])
    const { parts } = attack
    if (!parts) throw new Error('parts')
    const product = (essence: number) =>
      parts.np.map(np =>
        round4(np * parts.cardRate * parts.classRate *
          (1 + parts.attack.self + parts.attack.ally) *
          (1 + parts.cardPower.self + parts.cardPower.ally) *
          (1 + parts.npPower.self + essence)))
    expect([product(0), product(parts.npPower.essence)]).toEqual([attack.power, attack.finalPower])
  })

  it('uses only the strengthened noble phantasm and skill', () => {
    const result = one({
      noblePhantasms: [
        phantasm([damage({ svals: flat(9000) })], { id: 2 }),
        phantasm([damage({ svals: flat(4000) })], { id: 3, strengthStatus: 1 }),
      ],
      skills: [
        skill([buff('upAtk', 500)], { id: 5 }),
        skill([buff('upAtk', 200)], { id: 4, strengthStatus: 2 }),
      ],
    })

    expect(result.attacks).toMatchObject([
      { range: 'all', power: [12.6, 12.6, 12.6, 12.6, 12.6], finalPower: [22.68, 22.68, 22.68, 22.68, 22.68] },
    ])
  })

  it.each([
    ['chance', buff('upAtk', 200, { sval: { Rate: 500 } })],
    ['dice', buff('upAtk', 200, { sval: { ActSet: 1 } })],
    ['low HP', buff('upAtk', 200, { script: { HP_LOWER: 500 } })],
    ['high HP', buff('upAtk', 200, { script: { HP_HIGHER: 500 } })],
    ['field', buff('upAtk', 200, { script: { INDIVIDUALITIE: {} } })],
    ['enemy trait', buff('upNpdamage', 200, { ckOpIndv: [{ id: 300 }] })],
    ['quest', { ...buff('upAtk', 200), funcquestTvals: [94000000] }],
    ['stars', buff('upAtk', 200, { sval: { StarHigher: 10 } })],
    ['the success of an earlier effect', buff('upAtk', 200, { sval: { TriggeredFuncPosition: 2 } })],
    ['the number of enemies', buff('upNpdamage', 200, { sval: { TriggeredFieldCountTarget: 1 } })],
    ['a trait the servant does not have', buff('upAtk', 200, { target: 'ptAll', functvals: [{ id: 2002 }] })],
  ])('does not count a self buff limited by %s', (_, limited) => {
    const result = one({ skills: [skill([limited])] })

    expect(result.attacks[0].power[0]).toBeCloseTo(8.1)
  })

  const powerOf = (card: string, functions: NpSourceFunction[]) =>
    one({ noblePhantasms: [phantasm([damage()], { card })], skills: [skill(functions)] }).attacks[0].power[0]

  it.each([
    ['buster', '2', 'cardBuster'],
    ['arts', '1', 'cardArts'],
    ['quick', '3', 'cardQuick'],
  ])('adds the same buffs of one ally to the %s servant\'s own, instead of multiplying them', (_, card, name) => {
    const own = buff('upCommandall', 500, { ckSelfIndv: [{ name }] })

    expect(powerOf(card, [own]) / powerOf(card, [])).toBeCloseTo(2 / 1.5)
    expect(powerOf(card, [buff('upAtk', 500)]) / powerOf(card, [])).toBeCloseTo(1.7 / 1.2)
  })

  it('divides a special attack by the noble phantasm damage buffs it is added to, the essence only at the end', () => {
    const result = one({
      skills: [skill([buff('upNpdamage', 300), buff('upDamage', 500, { ckOpIndv: [{ id: 2002 }] })])],
    })

    expect(result.versus.skill)
      .toEqual([{ anyOf: ['2002'], add: round4(0.5 / 1.3), finalAdd: round4(0.5 / 2.1) }])
    expect(result.attacks[0].power[0]).toBeCloseTo(4.5 * 1.8 * 1.3)
    expect(result.attacks[0].finalPower?.[0]).toBeCloseTo(4.5 * 1.8 * 2.1)
  })

  it('counts the skill of a form only for the noble phantasm used in that form', () => {
    const transform: NpSourceFunction = { funcType: 'transformServant', funcTargetType: 'self', svals: [{}] }
    const phantasms = [
      phantasm([damage({ funcTargetType: 'enemy' })], { id: 1, name: '前の姿' }),
      phantasm([damage()], { id: 2, name: '後の姿' }),
    ]
    const powers = (first: NpSourceFunction[], second: NpSourceFunction[]) =>
      one({
        noblePhantasms: phantasms,
        skills: [
          skill([buff('upAtk', 1000)], { id: 9 }),
          skill(second, { id: 32, num: 3, priority: 2 }),
          skill(first, { id: 31, num: 3, priority: 1 }),
        ],
      }).attacks.map(a => [a.range, a.power[0]])

    // 前の姿で使うと後の姿になり、後の姿で使っても姿は変わらない
    expect(powers([transform], [buff('upNpdamage', 300)])).toEqual([['one', 14.85], ['all', 19.305]])
    // どちらで使っても、もう片方の姿になる
    expect(powers([transform, buff('upNpdamage', 300)], [transform])).toEqual([['one', 14.85], ['all', 19.305]])
  })

  it('uses the skills of one ascension when all three skills change, and takes the one with the higher damage', () => {
    const forms = (first: NpSourceFunction[], second: NpSourceFunction[]) =>
      one({
        skills: [1, 2, 3].flatMap(num => [
          skill(num === 1 ? first : [], { id: num * 10 + 1, num, priority: 1 }),
          skill(num === 1 ? second : [], { id: num * 10 + 2, num, priority: 2 }),
        ]),
      })
    const knights = buff('upDamage', 500, { ckOpIndv: [{ id: 100 }] })
    const stronger = [buff('upNpdamage', 300), knights]
    const weaker = [buff('upAtk', 100)]

    for (const result of [forms(stronger, weaker), forms(weaker, stronger)]) {
      expect(result.attacks[0].parts).toMatchObject({ attack: { self: 0 }, npPower: { self: 0.3 } })
      expect(result.versus.skill.map(v => v.anyOf)).toEqual([['100']])
    }
  })

  it('reads a noble phantasm special attack whose rate does not grow with the number of traits', () => {
    const special = damage({
      funcType: 'damageNpIndividualSum',
      svals: flat(3000).map(v => ({ ...v, TargetList: [202, 203], Value2: 1500, Correction: 0 })),
    })

    expect(one({ noblePhantasms: [phantasm([special])] }).versus.np).toEqual([
      { trait: '202', rates: [1.5, 1.5, 1.5, 1.5, 1.5] },
      { trait: '203', rates: [1.5, 1.5, 1.5, 1.5, 1.5] },
    ])
  })

  it('counts a buff for allies with a trait only when the servant has that trait', () => {
    const limited = skill([buff('upAtk', 200, { target: 'ptAll', functvals: [{ id: 2002 }, { id: 2000 }] })])
    const result = one({ traits: [{ id: 2000 }], skills: [limited] })

    expect(result.attacks[0].power[0]).toBeCloseTo(9.45)
    expect(result.party.boost).toBe(1)
  })

  it('reads a buff whose every listed trait is required, and one that excludes a trait', () => {
    const every = { ...buff('upAtk', 200, { target: 'ptAll' }), overWriteTvalsList: [[{ id: 1000 }, { id: 200 }]] }
    const without = buff('upAtk', 100, { target: 'ptAll', functvals: [{ id: 10009, negative: true }] })
    const result = one({ traits: [{ id: 1000 }, { id: 10009 }], skills: [skill([every, without])] })
    const met = one({ traits: [{ id: 1000 }, { id: 200 }, { id: 10009 }], skills: [skill([every, without])] })

    expect(result.attacks[0].power[0]).toBeCloseTo(8.1)
    expect(met.attacks[0].power[0]).toBeCloseTo(9.45)
    expect(result.party.boost).toBeCloseTo(1.1)
  })

  it('adds a special attack gained just before the damage', () => {
    const before = buff('upDamage', 500, { ckOpIndv: [{ id: 2795 }, { id: 1177 }] })
    const after = buff('upDamage', 500, { ckOpIndv: [{ id: 2002 }] })
    const result = one({ noblePhantasms: [phantasm([before, damage(), after])] })

    expect(result.specials).toEqual([
      { target: '妖精', rates: [1.5, 1.5, 1.5, 1.5, 1.5], finalRates: [1.28, 1.28, 1.28, 1.28, 1.28] },
      { target: '円卓の騎士', rates: [1.5, 1.5, 1.5, 1.5, 1.5], finalRates: [1.28, 1.28, 1.28, 1.28, 1.28] },
    ])
  })

  it('adds the special attack to the noble phantasm damage buff instead of multiplying them', () => {
    const result = one({
      skills: [skill([buff('upNpdamage', 250), buff('upDamage', 500, { ckOpIndv: [{ id: 2002 }] })])],
    })

    expect(result.specials).toEqual([{ target: '竜', rates: [1.4, 1.4, 1.4, 1.4, 1.4], finalRates: [1.24, 1.24, 1.24, 1.24, 1.24] }])
  })

  it('keeps a special attack that needs both traits or excludes one apart from a plain one', () => {
    const rates = [1.5, 1.5, 1.5, 1.5, 1.5]
    const finalRates = [1.28, 1.28, 1.28, 1.28, 1.28]
    const special = (ckOpIndv: TraitRef[], checkIndvType: number) =>
      one({ skills: [skill([buff('upDamage', 500, { ckOpIndv, script: { checkIndvType } })])] }).specials

    expect(special([{ id: 303 }, { id: 300 }], 1)).toEqual([{ target: '秩序かつ善', rates, finalRates }])
    expect(special([{ id: 1122 }, { id: 1000 }], 1)).toEqual([{ target: 'シャドウサーヴァント', rates, finalRates }])
    expect(special([{ id: 2076, negative: true }], 2)).toEqual([{ target: '超巨大以外', rates, finalRates }])
  })

  it('multiplies a special attack that needs both traits by the one the noble phantasm has for either', () => {
    const result = one({
      noblePhantasms: [
        phantasm([damage({ funcType: 'damageNpIndividual', svals: flat(3000).map(v => ({ ...v, Target: 201, Correction: 1500 })) })]),
      ],
      skills: [skill([buff('upDamage', 200, { ckOpIndv: [{ id: 1000 }, { id: 201 }], script: { checkIndvType: 1 } })])],
    })

    expect(result.specials).toEqual([
      { target: '地の力', rates: [1.5, 1.5, 1.5, 1.5, 1.5], finalRates: [1.5, 1.5, 1.5, 1.5, 1.5] },
      { target: '地の力かつサーヴァント', rates: [1.8, 1.8, 1.8, 1.8, 1.8], finalRates: [1.67, 1.67, 1.67, 1.67, 1.67] },
    ])
  })

  it.each([
    ['dice', { sval: { ActSet: 1 } }],
    ['HP', { script: { HP_LOWER: 500 } }],
    ['a trait the servant does not have', { functvals: [{ id: 2000 }] }],
  ])('does not count a special attack limited by %s', (_, limit) => {
    const result = one({ skills: [skill([buff('upDamage', 500, { ckOpIndv: [{ id: 103 }], ...limit })])] })

    expect(result.specials).toEqual([])
  })

  it('lists a special attack that grows with the noble phantasm level, and repeats one that does not', () => {
    const special = (target: number, corrections: number[]) =>
      damage({
        funcType: 'damageNpIndividual',
        svals: corrections.map(Correction => ({ Value: 3000, Target: target, Correction })),
      })
    const result = build(
      servant({
        noblePhantasms: [phantasm([special(2002, [1500, 1600, 1700, 1800, 2000])])],
        skills: [skill([buff('upDamage', 500, { ckOpIndv: [{ id: 2002 }] })])],
      }),
      servant({ id: 2, noblePhantasms: [phantasm([special(2000, [1500, 1500, 1500, 1500, 1500])])] }),
      servant({ id: 3, noblePhantasms: [phantasm([special(99999, [1500, 1500, 1500, 1500, 1500])])] }),
    )

    expect(result.servants['1'].specials).toEqual([
      { target: '竜', rates: [2.25, 2.4, 2.55, 2.7, 3], finalRates: [1.92, 2.04, 2.17, 2.3, 2.56] },
    ])
    expect(result.servants['2'].specials).toEqual([{ target: '神性', rates: [1.5, 1.5, 1.5, 1.5, 1.5], finalRates: [1.5, 1.5, 1.5, 1.5, 1.5] }])
    expect(result.servants['3'].specials).toEqual([])
    expect(result.unknownTraits).toEqual([99999])
  })

  it('adds the base rate to a special attack that grows with the number of traits', () => {
    const sum = damage({
      funcType: 'damageNpIndividualSum',
      svals: flat(3000).map(s => ({ ...s, TargetList: [2002], Value2: 1000, Correction: 200 })),
    })

    expect(one({ noblePhantasms: [phantasm([sum])] }).specials)
      .toEqual([{ target: '竜', rates: [1.2, 1.2, 1.2, 1.2, 1.2], finalRates: [1.2, 1.2, 1.2, 1.2, 1.2] }])
  })

  it('marks a special attack against a class with that class', () => {
    const result = one({ skills: [skill([buff('upDamage', 500, { ckOpIndv: [{ id: 103 }] })])] })

    expect(result.specials).toEqual([
      { target: 'rider', rates: [1.5, 1.5, 1.5, 1.5, 1.5], finalRates: [1.28, 1.28, 1.28, 1.28, 1.28], enemyClass: 'rider' },
    ])
  })

  it('counts unconditional buffs and NP given to allies', () => {
    const result = one({
      skills: [
        skill([
          buff('upNpdamage', 300, { target: 'ptAll' }),
          buff('upCommandall', 200, { target: 'ptOne', ckSelfIndv: [{ name: 'cardArts' }] }),
          { funcType: 'gainNp', funcTargetType: 'ptOther', svals: [{ Value: 2000 }] },
          buff('upAtk', 900, { target: 'ptAll', ckOpIndv: [{ id: 300 }] }),
          { funcType: 'gainNp', funcTargetType: 'ptAll', functvals: [{ id: 2002 }], svals: [{ Value: 5000 }] },
        ]),
      ],
    })

    expect(result.party).toEqual({ boost: 1.56, charge: 20, card: 'arts' })
  })

  it('lists the percent effects of a support noble phantasm that grow with its level', () => {
    const grows = (type: string, ...values: number[]) => ({ ...buff(type, 0), svals: levels(...values) })
    const result = one({
      noblePhantasms: [
        phantasm([
          grows('gainStar', 5, 15, 20, 23, 25),
          grows('guts', 1000, 2000, 2500, 2750, 3000),
          grows('upDefence', 200, 200, 200, 200, 200),
          grows('regainNp', 500, 750, 875, 938, 1000),
          grows('upAtk', 300, 400, 450, 475, 500),
        ]),
      ],
    })

    expect(result.attacks).toEqual([])
    expect(result.support).toEqual([
      { name: 'regainNp', values: [5, 7.5, 8.75, 9.38, 10] },
      { name: 'upAtk', values: [30, 40, 45, 47.5, 50] },
    ])
  })

  it('adds the attributes, and only the other enemy classes that have an advantage', () => {
    const data = build(servant({ attribute: 'sky' }))

    expect(data.servants['1'].attribute).toBe('sky')
    expect(data.affinity.saber).toMatchObject({ beast2: 1.5, ruler: 1 })
    expect(data.affinity.saber).not.toHaveProperty('shielder')
    expect(data.attributeAffinity).toEqual({ human: { sky: 1.1, earth: 0.9 } })
  })

  it('keeps the special attacks of the noble phantasm and the skills apart, by trait number', () => {
    const special = damage({
      funcType: 'damageNpIndividual',
      svals: flat(3000).map(v => ({ ...v, Target: 2002, Correction: 1500 })),
    })
    const result = one({
      noblePhantasms: [phantasm([special])],
      skills: [
        skill([
          buff('upNpdamage', 250),
          buff('upDamage', 500, { ckOpIndv: [{ id: 303 }, { id: 300 }], script: { checkIndvType: 1 } }),
          buff('upDamage', 500, { ckOpIndv: [{ id: 99999 }] }),
        ]),
      ],
    })

    expect(result.versus).toEqual({
      np: [{ trait: '2002', rates: [1.5, 1.5, 1.5, 1.5, 1.5] }],
      skill: [
        { anyOf: ['300&303'], add: 0.4, finalAdd: 0.2439 },
        { anyOf: ['99999'], add: 0.4, finalAdd: 0.2439 },
      ],
    })
  })

  it('keeps one buff against either of two traits as one, so that it is not added twice', () => {
    const either = buff('upDamage', 500, { ckOpIndv: [{ id: 303 }, { id: 300 }] })

    expect(one({ skills: [skill([either])] }).versus.skill).toEqual([{ anyOf: ['300', '303'], add: 0.5, finalAdd: 0.2778 }])
  })

  it('takes the special attack buffs of the stronger noble phantasm when there are two', () => {
    const before = (value: number) => buff('upDamage', value, { ckOpIndv: [{ id: 2002 }] })
    const noblePhantasms = [
      phantasm([before(300), damage()], { id: 1, name: 'a' }),
      phantasm([before(500), damage()], { id: 2, name: 'b' }),
    ]

    expect(one({ noblePhantasms }).versus.skill).toEqual([{ anyOf: ['2002'], add: 0.5, finalAdd: 0.2778 }])
  })

  it('lists the growing rates of a noble phantasm special attack, and nothing for a support', () => {
    const grows = damage({
      funcType: 'damageNpIndividual',
      svals: [1500, 1600, 1700, 1800, 2000].map(Correction => ({ Value: 3000, Target: 2002, Correction })),
    })

    expect(one({ noblePhantasms: [phantasm([grows])] }).versus.np)
      .toEqual([{ trait: '2002', rates: [1.5, 1.6, 1.7, 1.8, 2] }])
    expect(one({ noblePhantasms: [], skills: [skill([buff('upDamage', 500, { ckOpIndv: [{ id: 2002 }] })])] }).versus)
      .toEqual({ np: [], skill: [] })
  })
})
