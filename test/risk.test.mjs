import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classifyRisk, confirmKeyOf, denyKeyOf, docsHashOf, isDocItem, isDocPath, reviewKeyOf } from '../lib/risk.js';

test('classifyRisk：T0 文档/≤20 行；T1 单模块；T2 公共面；未知保守 T2', () => {
  assert.equal(classifyRisk({ paths: ['docs/a.md'], lines: 10, reason: 'docs' }).tier, 'T0');
  assert.equal(classifyRisk({ paths: ['README.md'], lines: 3, reason: 'docs' }).tier, 'T0');
  assert.equal(classifyRisk({ paths: ['docs/a.md'], lines: 40 }).tier, 'T1', '文档 >20 行 → 至少 T1');
  assert.equal(classifyRisk({ paths: ['lib/a.js'], lines: 5 }).tier, 'T1', 'lib 代码 → 至少 T1');
  assert.equal(classifyRisk({ paths: ['package.json'] }).tier, 'T2', '公共面 → T2');
  assert.equal(classifyRisk({}).tier, 'T2', '无法判定 → 保守 T2');
  assert.equal(classifyRisk({ tier: 'T0' }).tier, 'T1', 'T0 缺 reason 降 T1');
  assert.equal(classifyRisk({ tier: 'T0', reason: 'docs' }).tier, 'T1', 'T0 只凭 reason、无实际 diff 证据 → T1');
  assert.match(classifyRisk({ tier: 'T0', reason: 'docs' }).reasons.join(';'), /actual diff evidence/);
  assert.equal(classifyRisk({ tier: 'T0', reason: 'docs', paths: ['docs/a.md'] }).tier, 'T1', 'T0 缺 lines → T1');
  assert.equal(classifyRisk({ tier: 'T0', reason: 'docs', paths: ['docs/a.md'], lines: 10 }).tier, 'T0', 'T0 带实际 diff（仅文档 ≤20 行）通过');
  // fix-p1b：证据校验在派生之后——派生 T0 同样要显式 paths+lines+reason，缺任一降 T1。
  assert.equal(classifyRisk({ paths: ['docs/a.md'] }).tier, 'T1', '派生 T0 缺 lines+reason → T1');
  assert.equal(classifyRisk({ paths: ['docs/a.md'], lines: 10 }).tier, 'T1', '派生 T0 缺 reason → T1');
  assert.match(classifyRisk({ paths: ['docs/a.md'], lines: 10 }).reasons.join(';'), /actual diff evidence/);
  assert.equal(classifyRisk({ paths: ['docs/a.md'], reason: 'docs' }).tier, 'T1', '派生 T0 缺 lines → T1');
  assert.equal(classifyRisk({ paths: ['docs/a.md'], lines: 10, reason: 'docs' }).tier, 'T0', '派生 T0 带 paths+lines+reason 通过');
  assert.equal(classifyRisk({ paths: ['docs/a.md'], lines: 10, reason: 'docs' }).source, 'derived');
  assert.equal(classifyRisk({ tier: 'T0', reason: 'docs', paths: ['lib/x.js'] }).tier, 'T1', '自动升级优先于声明');
  assert.equal(classifyRisk({ tier: 'T0', reason: 'docs', paths: ['scripts/x.mjs'], lines: 3 }).tier, 'T1', 'T0 声明不能覆盖非文档路径');
  assert.equal(classifyRisk({ tier: 'T0', reason: 'docs', paths: ['docs/a.md'], lines: 3, publicSurface: true }).tier, 'T2', '用户可见/公开面 → T2');
  assert.match(classifyRisk({ tier: 'T0', reason: 'docs', paths: ['docs/a.md'], lines: 3, publicSurface: true }).reasons.join(';'), /public surface/);
  assert.equal(classifyRisk({ paths: ['lib/agent/tools.js'], lines: 5 }).tier, 'T2', '工具 schema 公开面 → T2');
  assert.equal(classifyRisk({ paths: ['lib/index.js'], lines: 5 }).tier, 'T2', 'preset/seam 公开面 → T2');
  assert.equal(classifyRisk({ tier: 'T0', reason: 'docs', paths: ['docs/a.md'], publicSurface: true }).tier, 'T2');
  assert.equal(classifyRisk({ paths: ['docs/a.md'], irreversible: true }).tier, 'T2');
  assert.equal(classifyRisk({ paths: ['docs/a.md'], lines: 400 }).tier, 'T2');
  assert.equal(classifyRisk({ paths: ['docs/a.md'], lines: 10, reason: 'docs' }).source, 'derived');
  assert.equal(classifyRisk({ tier: 'T1', reason: '单模块' }).source, 'declared');
  assert.ok(classifyRisk({ paths: ['docs/a.md'], lines: 10 }).reasons.length > 0);
  assert.equal(isDocPath('docs/a.md'), true);
  assert.equal(isDocPath('lib/a.js'), false);
  assert.equal(isDocItem('补设计文档'), true);
  assert.equal(isDocItem('改 lib 函数'), false);
  // 路径优先、标题只兜底（p3-calib 建议 4）：标题写文档但 evidence 是源码 → 非文档；无可用路径才看标题。
  assert.equal(isDocItem({ title: '改 lib 函数', evidence: ['README.md:1'] }), true);
  assert.equal(isDocItem({ title: '补设计文档', evidence: ['lib/x.js:1'] }), false, '文档标题不能覆盖源码 evidence');
  assert.equal(isDocItem({ title: '改 lib 函数', evidence: ['docs/x.md:1'] }), true);
  assert.equal(isDocItem({ title: '改 lib 函数', evidence: ['lib/x.js:1', 'test/a.mjs:2'] }), false);
  // 历史误判根因（p3-calib §4 FN/FP）：整条 evidence 带 verdict/大小/正文时仍要能抽出路径。
  assert.equal(isDocItem({ title: '通知可执行性', evidence: ['reports/notice-actionable-review.md verdict=pass-with-note'] }), true);
  assert.equal(isDocItem({ title: '实现审查', evidence: ['REVIEW-IMPL.md（6122B）'] }), true);
  assert.equal(isDocItem({ title: '任务记录', evidence: ['task-1.md: geo×5，另有 3 项待补'] }), true);
  assert.equal(isDocItem({ title: '群戳', evidence: ['reports/task-poke-perception.md', 'serve.py 群戳窗口'] }), false, '混合证据含代码 → 非文档');
});

test('classifyRisk：跨 5+ 非文档文件 → T2，4 个保持 T1，docs 不计（0.15 语义）', () => {
  const five = ['lib/a.js', 'lib/b.js', 'lib/c.js', 'lib/d.js', 'lib/e.js'];
  const four = five.slice(0, 4);
  const fiveRisk = classifyRisk({ paths: five, lines: 10 });
  assert.equal(fiveRisk.tier, 'T2', '5 个非文档文件 → T2');
  assert.match(fiveRisk.reasons.join(';'), /5\+ source files \(5\)/);
  assert.equal(classifyRisk({ paths: four, lines: 10 }).tier, 'T1', '4 个非文档文件保持 T1');
  assert.equal(classifyRisk({ paths: [...four, 'lib/a.js'], lines: 10 }).tier, 'T1', '重复路径去重后不足 5 → T1');
  assert.equal(classifyRisk({ paths: [...five, 'lib/a.js'], lines: 10 }).tier, 'T2', '去重后仍有 5 个 → T2');
  const docs = classifyRisk({ paths: ['docs/a.md', 'docs/b.md', 'docs/c.md', 'docs/d.md', 'docs/e.md'], lines: 10, reason: 'docs' });
  assert.equal(docs.tier, 'T0', '5 份 docs 仍是 T0');
  assert.doesNotMatch(docs.reasons.join(';'), /source files/);
  assert.equal(classifyRisk({ paths: five, tier: 'T1', reason: '单模块' }).tier, 'T2', '声明 T1 + 5 文件被自动升级');
  assert.match(classifyRisk({ paths: five, tier: 'T1', reason: '单模块' }).reasons.join(';'), /5\+ source files \(5\)/);
  assert.equal(classifyRisk({ paths: ['test/a.mjs', 'test/b.mjs', 'test/c.mjs', 'test/d.mjs', 'test/e.mjs'], lines: 10 }).tier, 'T2', '5 个非文档测试文件也计数');
  assert.equal(classifyRisk({ paths: ['docs/schema.md'], lines: 5, reason: 'docs' }).tier, 'T2', '0.15 旧公开面行为：docs/schema.md 仍 T2');
  assert.equal(classifyRisk({ paths: ['docs/gen.js'], lines: 5, reason: 'docs' }).tier, 'T0', '0.15 语义下 docs/gen.js 按文档计，不触发文件数规则');
  assert.equal(classifyRisk({}).tier, 'T2', '未知默认 T2 不变');
});

test('去重键：reviewKey/confirmKey/docsHash/denyKey 确定且随输入变化', () => {
  assert.equal(reviewKeyOf({ requirement: 'r', designPath: 'd', diffHash: 'h' }), reviewKeyOf({ requirement: 'r', designPath: 'd', diffHash: 'h' }));
  assert.notEqual(reviewKeyOf({ requirement: 'r1' }), reviewKeyOf({ requirement: 'r2' }));
  assert.notEqual(reviewKeyOf({ requirement: 'r', diffHash: 'a' }), reviewKeyOf({ requirement: 'r', diffHash: 'b' }));
  assert.match(reviewKeyOf({}), /^[0-9a-f]{16}$/);
  assert.equal(confirmKeyOf({ itemId: 'a', rev: 1 }), confirmKeyOf({ itemId: 'a', rev: 1 }));
  assert.notEqual(confirmKeyOf({ itemId: 'a', rev: 1 }), confirmKeyOf({ itemId: 'a', rev: 2 }));
  const base = [{ path: 'docs/a.md', mtimeMs: 1, size: 2 }];
  assert.equal(docsHashOf(base), docsHashOf([...base]));
  assert.notEqual(docsHashOf(base), docsHashOf([{ path: 'docs/a.md', mtimeMs: 2, size: 2 }]));
  assert.notEqual(docsHashOf(base), docsHashOf(base, 'governance-v2'));
  assert.equal(denyKeyOf({ phase: 'build' }), denyKeyOf({ phase: 'build' }));
  assert.notEqual(denyKeyOf({ phase: 'build' }), denyKeyOf({ phase: 'verify' }));
});
