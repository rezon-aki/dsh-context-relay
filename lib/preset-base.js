/**
 * dsh-context-relay — 官方 ptc preset 的 plugin 行数据资产（纯数据，无副作用）。
 *
 * 真源：DSH 0.3.0-rc.2 的 `@deepseek-ai/dsh-web-app/presets/ptc.patch.yml`
 * （preset-ptc 声明内的 plugins 行）。relay preset = 这些行 + relay agent 行
 * （插入 compaction 隔离组末尾，见 lib/index.js 的 relayPresetDefinition）；升级 DSH 后跑
 * `npm test`，preset 漂移对比测试会列出官方文件与本数据的行差异。
 *
 * 修改规则：只跟随对应官方 ptc patch 的增删改；relay 专属行不要写在这里。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
/** 递归冻结（数据资产只读；组合时 structuredClone 一份再改）。 */
function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const item of Object.values(value)) deepFreeze(item);
  return Object.freeze(value);
}


/** 官方 preset-ptc 随包 skills 目录（dsh-doc / dsh-upgrade-plugin）；解析不到时留空，不阻断 preset 注册。 */
function agentPresetSkillsDir() {
  const candidates = [];
  try { candidates.push(join(dirname(createRequire(import.meta.url).resolve('@deepseek-ai/dsh-agent-preset/package.json')), 'skills')); } catch { /* 不在 DSH 运行时解析表内（如纯 Node 测试）：退回 PATH 上的 dsh 安装。 */ }
  try {
    const bin = execFileSync(process.platform === 'win32' ? 'where' : 'which', ['dsh'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0];
    if (bin !== '') candidates.push(join(dirname(dirname(realpathSync(bin))), 'node_modules', '@deepseek-ai', 'dsh-agent-preset', 'skills'));
  } catch { /* 找不到本机 dsh：不带官方自定义 skill 根。 */ }
  return candidates.find((dir) => existsSync(dir));
}
const AGENT_PRESET_SKILLS = agentPresetSkillsDir();

/** 官方 preset-ptc 的 plugins 行（0.3.0-rc.2；preset-ptc 外层声明不在此处）。 */
export const PTC_BASE_PLUGINS = deepFreeze([
  { id: 'persona', name: '@deepseek-ai/dsh-persona', config: { prefix: 'You are a coding agent powered by the {{model}} model.' } },
  { id: 'agent-instructions', name: '@deepseek-ai/dsh-agent-instructions', config: { maxBytes: 65536 } },
  { id: 'time-context', name: '@deepseek-ai/dsh-time-context' },
  { id: 'tool-bash', name: '@deepseek-ai/dsh-tool-bash', disabled: process.platform === 'win32' },
  { id: 'tool-pwsh', name: '@deepseek-ai/dsh-tool-pwsh', disabled: process.platform !== 'win32' },
  { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
  { id: 'tool-fs-search', name: '@deepseek-ai/dsh-tool-fs-search', config: { sampleOverCapGlobResults: false } },
  { id: 'tool-jobs', name: '@deepseek-ai/dsh-tool-jobs' },
  { id: 'tool-schedule', name: '@deepseek-ai/dsh-tool-schedule' },
  { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem', ...(AGENT_PRESET_SKILLS === undefined ? {} : { config: { customSkillDirs: [AGENT_PRESET_SKILLS] } }) },
  { id: 'tool-skill', name: '@deepseek-ai/dsh-tool-skill' },
  { id: 'command-goal', name: '@deepseek-ai/dsh-command-goal' },
  { id: 'tool-goal', name: '@deepseek-ai/dsh-tool-goal' },
  {
    id: 'planning',
    name: 'cordis:group',
    group: true,
    isolate: { planMode: true },
    config: [{
      id: 'plan-mode',
      name: '@deepseek-ai/dsh-plan-mode',
      config: {
        section: `You are in plan mode. Stay in plan mode until the user approves your plan through exit_plan_mode or switches the session mode. Imperative language to implement changes means plan the implementation, not execute it. A user's conversational agreement — including an answer confirming something you asked — approves nothing and does not end plan mode; fold the confirmed decision into the plan and submit it through exit_plan_mode.

Explore first. Use non-mutating reads, searches, static analysis, and checks to ground the plan in the actual repository. Do not edit or write files, change configuration, run formatters or code generation that rewrites tracked files, commit, or otherwise carry out the plan. Prefer existing functions and patterns over new machinery.

The tool catalog stays the same across modes for request-cache stability. These plan-mode rules override any later tool description or guidance that suggests using mutation tools; those tools remain listed to keep the tool catalog unchanged. Do not use todo_write to track this planning phase: it tracks implementation after an approved plan, while the plan itself belongs in exit_plan_mode.

Resolve discoverable facts by inspection. Use ask_user_question only for user-owned choices or material ambiguity that inspection cannot answer. Do not ask the user where code lives or how current behavior works when you can find out.

Make the plan decision-complete: state the goal and success criteria; group implementation changes by subsystem; identify public API, schema, and data-flow changes; cover edge cases, failure modes, tests, acceptance criteria, and explicit assumptions. Keep it concise enough to review but detailed enough that another engineer can implement it without making design decisions.

When ready, call exit_plan_mode with the complete plan markdown, starting with a # title. Make exit_plan_mode the only and final tool call in that assistant response: it presents the plan for approval, and implementation begins only in a later step after approval. Do not paste the final plan as a plain reply or ask "should I proceed?" through prose or ask_user_question. If review rejects it, incorporate the feedback and present again. If the review channel is unavailable or aborted, stay in plan mode and ask the user to switch modes manually; do not proceed with implementation.`,
      },
    }],
  },
  {
    id: 'compaction',
    name: 'cordis:group',
    group: true,
    isolate: { compaction: true, toolResultPruner: true },
    config: [
      { id: 'compaction-basic', name: '@deepseek-ai/dsh-compaction-basic' },
      { id: 'command-compact', name: '@deepseek-ai/dsh-command-compact' },
      { id: 'tool-result-pruner', name: '@deepseek-ai/dsh-compaction-tool-result-pruner', config: { thresholdChars: 8192, headChars: 4096, tailChars: 1024 } },
    ],
  },
  {
    id: 'delegation',
    name: 'cordis:group',
    group: true,
    isolate: { workflowEngine: true },
    config: [
      { id: 'tool-subagent-control', name: '@deepseek-ai/dsh-tool-subagent-control', config: { interrupt: false } },
      { id: 'tool-subagent', name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'spawn', toolName: 'subagent', modelSelection: true, modelDiscovery: true } },
      { id: 'tool-subagent-fork', name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'fork', toolName: 'subagent_fork' } },
      { id: 'workflow-ptc', name: '@deepseek-ai/dsh-workflow-ptc', disabled: true, config: { provider: 'spawn' } },
      { id: 'tool-workflow', name: '@deepseek-ai/dsh-tool-workflow', disabled: true },
    ],
  },
  { id: 'tool-ask-user', name: '@deepseek-ai/dsh-tool-ask-user' },
  { id: 'tool-todo', name: '@deepseek-ai/dsh-tool-todo', config: { allowParallelInProgress: true } },
  { id: 'tool-web', name: '@deepseek-ai/dsh-tool-web', config: { fetch: true, searchTimeoutMs: 60000 } },
  { id: 'tool-registry-ptc', name: '@deepseek-ai/dsh-tool-registry-ptc' },
  { id: 'present', name: '@deepseek-ai/dsh-tool-present' },
  { id: 'tool-document', name: '@deepseek-ai/dsh-tool-document' },
  { id: 'tool-plugin-manager', name: '@deepseek-ai/dsh-plugin-manager/tools', disabled: true },
  { id: 'tool-plugin-market', name: '@deepseek-ai/dsh-plugin-market/tools', disabled: true },
]);
