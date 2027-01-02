import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {validatePack, drillFor} from '../../src/lib/ptpack.ts'
import {resolveExercise, trapsFor} from '../../src/lib/bank.ts'
import {allowsFirstStepHint, revealedTrapReasons} from '../../src/lib/exerciseV27.ts'
import {matchedTrap, mistakeStats} from '../../src/lib/mistakeStats.ts'
import {reflectionFor} from '../../src/lib/reflect.ts'

const calc = validatePack(JSON.parse(fs.readFileSync('packs/calc-limits.ptpack.json', 'utf8')))
const econ = validatePack(JSON.parse(fs.readFileSync('packs/micro-supply.ptpack.json', 'utf8')))
const prob = validatePack(JSON.parse(fs.readFileSync('packs/prob-ch01-events-probability.ptpack.json', 'utf8')))
const linalg = validatePack(JSON.parse(fs.readFileSync('packs/linalg-matrix.ptpack.json', 'utf8')))
const fin = validatePack(JSON.parse(fs.readFileSync('packs/fin-tvm.ptpack.json', 'utf8')))
const net = validatePack(JSON.parse(fs.readFileSync('packs/net-transport.ptpack.json', 'utf8')))
const disc = validatePack(JSON.parse(fs.readFileSync('packs/disc-logic.ptpack.json', 'utf8')))
const acct = validatePack(JSON.parse(fs.readFileSync('packs/acct-journal.ptpack.json', 'utf8')))

test('retry-gate：还有重试机会时不显示 trap.why，答对或机会用完后再显示（多空填空与单选）', async () => {
  // 微观经济学 1.1 母题（多空填空）：第 2 空填 10 踩中含答案 0.1 的 trap
  const qEcon = econ.items.find(q => q.id === 'sec-1-1-m0')
  const dEcon = drillFor(econ, qEcon)
  const mEcon = await resolveExercise(econ.meta.id, qEcon.section, dEcon, dEcon, econ)
  const trapAttempt = '120|10|-40'
  const passAttempt = qEcon.answers.join('|')
  const trapsEcon = trapsFor(econ.meta.id, qEcon.section, dEcon, econ)

  // 未揭晓（还有重试机会）时必须返回空数组，同时后台 matchedTrap 仍命中以驱动带练追问
  assert.deepEqual(revealedTrapReasons([trapAttempt], false, mEcon.current, trapsEcon, dEcon.answer), [])
  assert.equal(matchedTrap(econ, qEcon.id, trapAttempt), 0)

  // 第 2 次改对后（shown=true）显示此前踩中的 trap.why
  assert.deepEqual(
    revealedTrapReasons([trapAttempt, passAttempt], true, mEcon.current, trapsEcon, dEcon.answer),
    [qEcon.traps[0].why],
  )

  // 机会用完（3 次错，即使最后一次未踩中）仍显示此前踩中的 trap.why，并去重
  assert.deepEqual(
    revealedTrapReasons([trapAttempt, trapAttempt, '120|99|-40'], true, mEcon.current, trapsEcon, dEcon.answer),
    [qEcon.traps[0].why],
  )

  // 一次做对且未踩中任何 trap 时不显示错因块
  assert.deepEqual(revealedTrapReasons([passAttempt], true, mEcon.current, trapsEcon, dEcon.answer), [])

  // 高等数学 1.1 单选（原文 trap）：重试期间隐藏 trap.why，答对或用完后显示
  const qCalc = calc.items.find(q => q.id === 'sec-1-1-c1')
  const dCalc = drillFor(calc, qCalc)
  const mCalc = await resolveExercise(calc.meta.id, qCalc.section, dCalc, dCalc, calc)
  const trapsCalc = trapsFor(calc.meta.id, qCalc.section, dCalc, calc)

  assert.deepEqual(revealedTrapReasons(['C'], false, mCalc.current, trapsCalc, dCalc.answer), [])
  assert.equal(matchedTrap(calc, qCalc.id, 'C'), 0)
  assert.deepEqual(
    revealedTrapReasons(['C', 'A'], true, mCalc.current, trapsCalc, dCalc.answer),
    [qCalc.traps[0].why],
  )
  assert.deepEqual(
    revealedTrapReasons(['C', 'B', 'D'], true, mCalc.current, trapsCalc, dCalc.answer),
    [qCalc.traps[0].why],
  )
})

test('retry-gate：单选题题解只有一步时重试提示不给第 1 步，多步单选与非单选照常提供', () => {
  // 题解只有 1 步的单选（包括第五节核出的 5 题）均不给第 1 步提示
  const oneStepSingles = [
    linalg.items.find(q => q.id === 'sec-1-5-c1'),
    fin.items.find(q => q.id === 'sec-1-2-c1'),
    calc.items.find(q => q.id === 'sec-1-4-c1'),
    net.items.find(q => q.id === 'sec-1-4-v1'),
    disc.items.find(q => q.id === 'sec-1-3-c2'),
  ]
  for (const q of oneStepSingles) {
    assert.ok(q && q.kind === 'single' && q.solution.length === 1)
    assert.equal(allowsFirstStepHint(q), false, `${q.id} 只有一步题解，不应在重试提示中给出`)
  }

  // 合成单步单选也遵循同一规则（不按题号写死）
  assert.equal(allowsFirstStepHint({kind: 'single', solution: [{step: 's1', why: 'w1'}]}), false)
  assert.equal(allowsFirstStepHint({kind: 'single', solution: []}), false)

  // 多步单选（如 prob-ch01 sec-1-1-c1 有 2 步题解）照常允许看第 1 步
  const multiStepSingle = prob.items.find(q => q.id === 'sec-1-1-c1')
  assert.ok(multiStepSingle && multiStepSingle.kind === 'single' && multiStepSingle.solution.length >= 2)
  assert.equal(allowsFirstStepHint(multiStepSingle), true)

  // 非单选题（即使只有 1 步题解）及无题包对象时不受影响
  const clozeOneStep = acct.items.find(q => q.kind === 'cloze' && q.solution.length === 1)
  assert.ok(clozeOneStep)
  assert.equal(allowsFirstStepHint(clozeOneStep), true)
  assert.equal(allowsFirstStepHint({kind: 'numeric', solution: [{step: 's1', why: 'w1'}]}), true)
  assert.equal(allowsFirstStepHint(undefined), true)
})

test('retry-gate：第 3 屏隐藏错因名后，错因匹配、反思追问与错题统计仍照旧按 wrong_idea 关联', () => {
  const q = acct.items.find(x => x.id === 'sec-1-2-c1')
  assert.ok(q && q.traps.length > 0)
  const trap = q.traps[0]
  const ev = {
    k: 'try', id: 'try-acct-1', t: 1000, n: q.section, q: 'q-key',
    itemId: q.id, mode: 'num', lv: q.level, ok: 0, aid: 0,
    raw: trap.value, packTrap: matchedTrap(acct, q.id, trap.value), ms: 1200,
  }
  assert.equal(ev.packTrap, 0)
  const ref = reflectionFor(acct, ev)
  assert.equal(ref?.mistake.wrong_idea, trap.wrong_idea)
  assert.ok(ref?.mistake.ask)

  const stats = mistakeStats(acct, {v: 1, log: [ev]})
  const row = stats.questions.find(x => x.itemId === q.id)
  assert.ok(row)
  assert.equal(row.attempts[0].trap, 1)
  assert.ok(typeof row.attempts[0].misconception === 'number' && row.attempts[0].misconception >= 1)
})
