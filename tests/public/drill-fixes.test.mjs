import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {validatePack, drillFor, singleTrapValue} from '../../src/lib/ptpack.ts'
import {resolveExercise, cardFor} from '../../src/lib/bank.ts'
import {exerciseResult} from '../../src/lib/exerciseV27.ts'
import {matchedTrap} from '../../src/lib/mistakeStats.ts'
import {identifiedMistake} from '../../src/lib/reflect.ts'
import {maskSpoilerAnswer} from '../../src/lib/answerMask.ts'
import {cleanLessonText} from '../../src/lib/lessonText.ts'
import {firstStep} from '../../src/lib/drill.ts'

const calc = validatePack(JSON.parse(fs.readFileSync('packs/calc-limits.ptpack.json', 'utf8')))
const ds = validatePack(JSON.parse(fs.readFileSync('packs/ds-trees.ptpack.json', 'utf8')))
const linalg = validatePack(JSON.parse(fs.readFileSync('packs/linalg-matrix.ptpack.json', 'utf8')))
const net = validatePack(JSON.parse(fs.readFileSync('packs/net-transport.ptpack.json', 'utf8')))
const prob = validatePack(JSON.parse(fs.readFileSync('packs/prob-ch01-events-probability.ptpack.json', 'utf8')))

test('单选题错因同时兼容大写字母、小写字母与选项原文，均能触发判分反馈和反思追问', async () => {
  // calc-limits 的单选 trap.value 写的是选项原文
  const qText = calc.items.find(q => q.id === 'sec-1-1-c1')
  const drillText = drillFor(calc, qText)
  const menuText = await resolveExercise(calc.meta.id, qText.section, drillText, drillText, calc)
  const resText = exerciseResult(menuText.current, 'C')
  assert.equal(resText.pass, false)
  assert.equal(resText.why, qText.traps[0].why)
  const trapIdxText = matchedTrap(calc, qText.id, 'C')
  assert.equal(trapIdxText, 0)
  const mistakeText = identifiedMistake(calc, {
    id: 'e1', t: 1, k: 'try', n: qText.section, q: 'q1', itemId: qText.id,
    mode: 'num', ok: 0, lv: 1, aidMask: 0, packTrap: trapIdxText
  })
  assert.equal(mistakeText?.mistake.wrong_idea, qText.traps[0].wrong_idea)

  // prob-ch01 的单选 trap.value 写的是大写字母
  const qLetter = prob.items.find(q => q.id === 'sec-1-1-c1')
  const drillLetter = drillFor(prob, qLetter)
  const menuLetter = await resolveExercise(prob.meta.id, qLetter.section, drillLetter, drillLetter, prob)
  const trapLetter = qLetter.traps[0].value
  const resLetter = exerciseResult(menuLetter.current, trapLetter)
  assert.equal(resLetter.pass, false)
  assert.equal(resLetter.why, qLetter.traps[0].why)
  assert.equal(matchedTrap(prob, qLetter.id, trapLetter), 0)

  // 小写字母同样归一化为大写字母
  assert.equal(singleTrapValue(qLetter, trapLetter.toLowerCase()), trapLetter)
  // 判对时（无论传入选项字母还是标准答案全文）均能稳定解析出正确选项字母用于展示绿色对勾态
  const expectedTextKey = String.fromCharCode(65 + qText.options.indexOf(qText.answers[0]))
  const expectedLetterKey = String.fromCharCode(65 + qLetter.options.indexOf(qLetter.answers[0]))
  assert.equal(singleTrapValue(qText, qText.answers[0]), expectedTextKey)
  assert.equal(singleTrapValue(qText, expectedTextKey.toLowerCase()), expectedTextKey)
  assert.equal(singleTrapValue(qLetter, qLetter.answers[0]), expectedLetterKey)
})

test('含竖线的单空填空题能正确判分并命中错因统计', async () => {
  const q = linalg.items.find(x => x.id === 'sec-1-5-c2')
  const drill = drillFor(linalg, q)
  const menu = await resolveExercise(linalg.meta.id, q.section, drill, drill, linalg)
  assert.equal(exerciseResult(menu.current, '|A||B|').pass, true)
  const wrong = exerciseResult(menu.current, '|A|+|B|')
  assert.equal(wrong.pass, false)
  assert.equal(wrong.why, q.traps[0].why)
  assert.equal(matchedTrap(linalg, q.id, '|A|+|B|'), 0)
})

test('单选题首步防剧透不破坏英文术语、数学符号与 LaTeX 命令，仍遮蔽“选 X”结论', async () => {
  const qNet = net.items.find(q => q.id === 'sec-1-2-c2')
  const dNet = drillFor(net, qNet)
  const mNet = await resolveExercise(net.meta.id, qNet.section, dNet, dNet, net)
  const maskedNet = maskSpoilerAnswer(firstStep(dNet.solution), dNet.answer, dNet.stem, true, mNet.current.spec)
  assert.ok(maskedNet.text.includes('ACK') && maskedNet.text.includes('ack+1'))
  assert.doesNotMatch(maskedNet.text, /\[请自行判断\]CK|\[请自行判断\]ck/)

  const qProb = prob.items.find(q => q.id === 'sec-1-1-c1')
  const dProb = drillFor(prob, qProb)
  const mProb = await resolveExercise(prob.meta.id, qProb.section, dProb, dProb, prob)
  const maskedProb = maskSpoilerAnswer(firstStep(dProb.solution), dProb.answer, dProb.stem, true, mProb.current.spec)
  assert.ok(!maskedProb.text.includes('overline(AB)'), '选项括号内等价公式 overline(AB) 须被打码')
  assert.ok(maskedProb.text.includes('都发生（AB）'), '题干推导中的 AB 不能被单字母 B 误伤')
  assert.ok(maskedProb.text.includes('即 [请自行判断]'))

  // 线代 1.6 单选：选项“左乘，即 PA”中的等价公式 PA 须被打码，同时不误伤矩阵 A
  const qLinalg = linalg.items.find(q => q.id === 'sec-1-6-c1')
  const dLinalg = drillFor(linalg, qLinalg)
  const mLinalg = await resolveExercise(linalg.meta.id, qLinalg.section, dLinalg, dLinalg, linalg)
  const maskedLinalg = maskSpoilerAnswer(firstStep(dLinalg.solution), dLinalg.answer, dLinalg.stem, true, mLinalg.current.spec)
  assert.ok(!maskedLinalg.text.includes('即 PA'))
  assert.ok(maskedLinalg.text.includes('对矩阵 A'))
  assert.ok(maskedLinalg.text.includes('即 [请自行判断]'))

  // LaTeX 命令里的 \lambda 与 \partial 不被单字母 b 或短别名 PA 破坏，同时“选 B”与嵌入 $...$ / overline(...) 互转形式均被遮蔽
  const fakeSpec = {kind: 'vector', slots: [{label: '选项字母', format: 'text', key: 'B', aliases: ['b', 'Ā ∪ B̄（即 $\\overline{AB}$）']}]}
  const maskedLatex = maskSpoilerAnswer('计算 $e^{-\\lambda t}$，即 $\\overline{AB}$，因此选 B。', undefined, '题干', true, fakeSpec)
  assert.ok(maskedLatex.text.includes('\\lambda'))
  assert.ok(!maskedLatex.text.includes('\\overline{AB}'))
  assert.ok(maskedLatex.text.includes('选 [请自行判断]'))
  // B 项已改为 $\overline{AB}$ 而首步仍写 overline(AB) 时也能打码
  const maskedCross1 = maskSpoilerAnswer('“不都发生”是对“都发生（AB）”取否定，即 overline(AB)。', undefined, '题干', true, fakeSpec)
  assert.ok(!maskedCross1.text.includes('overline(AB)'))
  assert.ok(maskedCross1.text.includes('都发生（AB）') && maskedCross1.text.includes('即 [请自行判断]'))
  // B 项写 overline(AB) 而首步改写 $\overline{AB}$ 时同样能打码
  const fakeSpecPlain = {kind: 'vector', slots: [{label: '选项字母', format: 'text', key: 'B', aliases: ['b', 'Ā ∪ B̄（即 overline(AB)）']}]}
  const maskedCross2 = maskSpoilerAnswer('“不都发生”是对“都发生（AB）”取否定，即 $\\overline{AB}$。', undefined, '题干', true, fakeSpecPlain)
  assert.ok(!maskedCross2.text.includes('\\overline{AB}'))
  assert.ok(maskedCross2.text.includes('都发生（AB）') && maskedCross2.text.includes('即 [请自行判断]'))
})

test('cleanLessonText 清理括号后半段的讲义引用，不残留“依据讲义 ”', () => {
  const raw = '除以刚才算出的总分母 P(D)（贝叶斯，依据讲义 sec-1-5-f1）。'
  assert.equal(cleanLessonText(raw), '除以刚才算出的总分母 P(D)（贝叶斯）。')
})

test('M2 与 M4：总结卡展示真实公式，二级提示不含概率论写死话术且高数有公式', () => {
  for (const pack of [calc, ds, prob]) {
    const q = pack.items.find(i => i.section === 'sec-1-1' && i.level === 0)
    const card = cardFor(pack.meta.id, q.section, q.stem, pack)
    assert.ok('tex' in card.core && card.core.tex.length > 0, pack.meta.id + ' 应含公式 tex')
    assert.doesNotMatch(JSON.stringify(card.hint), /代表的事件/)
    assert.ok(card.hint.frame.includes('$$'), pack.meta.id + ' 二级提示应含公式')
  }
})
