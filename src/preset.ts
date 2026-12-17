export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Prompt = { identifier: string; name: string; content?: string; role?: string; marker?: boolean; system_prompt?: boolean; [key: string]: unknown };
export type OrderItem = { identifier: string; enabled: boolean; [key: string]: unknown };
export type OrderGroup = { character_id: number; order: OrderItem[]; [key: string]: unknown };
export type Preset = { prompts: Prompt[]; prompt_order: OrderGroup[]; [key: string]: unknown };
/** SillyTavern stores preset-scoped regex scripts at extensions.regex_scripts. */
export type PresetRegexScript = {
  id: string;
  scriptName: string;
  findRegex: string;
  replaceString: string;
  trimStrings: string[];
  placement: number[];
  disabled: boolean;
  markdownOnly: boolean;
  promptOnly: boolean;
  runOnEdit: boolean;
  substituteRegex: 0 | 1 | 2;
  minDepth: number;
  maxDepth: number;
  [key: string]: unknown;
};

export function presetRegexScripts(preset: Preset): PresetRegexScript[] {
  const extensions = preset.extensions;
  if (!extensions || typeof extensions !== 'object' || Array.isArray(extensions)) return [];
  const scripts = (extensions as Record<string, unknown>).regex_scripts;
  return Array.isArray(scripts) ? scripts.filter(item => item && typeof item === 'object') as PresetRegexScript[] : [];
}

export function withPresetRegexScripts(preset: Preset, scripts: PresetRegexScript[]): Preset {
  const extensions = preset.extensions && typeof preset.extensions === 'object' && !Array.isArray(preset.extensions)
    ? preset.extensions as Record<string, unknown>
    : {};
  return { ...preset, extensions: { ...extensions, regex_scripts: scripts } };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Accepts ST single-script exports, arrays, and bulk/export wrapper objects. */
export function parseRegexScripts(input: unknown): PresetRegexScript[] {
  const root = isRecord(input) ? input : null;
  const extensions = root && isRecord(root.extensions) ? root.extensions : null;
  const candidates = Array.isArray(input)
    ? input
    : Array.isArray(root?.regex_scripts)
      ? root.regex_scripts
      : Array.isArray(extensions?.regex_scripts)
        ? extensions.regex_scripts
        : root
          ? [root]
          : [];
  return candidates
    .filter(isRecord)
    .filter(item => typeof item.findRegex === 'string' && typeof item.replaceString === 'string')
    .map((item, index) => ({
      ...structuredClone(item),
      id: typeof item.id === 'string' && item.id ? item.id : `atelier-imported-regex-${crypto.randomUUID?.() ?? `${Date.now()}-${index}`}`,
      scriptName: typeof item.scriptName === 'string' && item.scriptName ? item.scriptName : `导入正则 ${index + 1}`,
      trimStrings: Array.isArray(item.trimStrings) ? item.trimStrings.map(String) : [],
      placement: Array.isArray(item.placement) ? item.placement.map(Number).filter(Number.isFinite) : [2],
      disabled: Boolean(item.disabled),
      markdownOnly: Boolean(item.markdownOnly),
      promptOnly: Boolean(item.promptOnly),
      runOnEdit: Boolean(item.runOnEdit),
      substituteRegex: item.substituteRegex === 1 || item.substituteRegex === 2 ? item.substituteRegex : 0,
      minDepth: typeof item.minDepth === 'number' ? item.minDepth : -1,
      maxDepth: typeof item.maxDepth === 'number' ? item.maxDepth : -1,
    })) as PresetRegexScript[];
}

export function parsePreset(input: unknown): Preset {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('文件内容不是 JSON 对象');
  const p = input as Record<string, unknown>;
  if (!Array.isArray(p.prompts) || !Array.isArray(p.prompt_order)) throw new Error('未找到 prompts 或 prompt_order。请导入聊天补全预设或提示词管理器导出文件。');
  if (p.prompts.some(x => !x || typeof x !== 'object' || typeof (x as Prompt).identifier !== 'string')) throw new Error('条目缺少有效的 identifier');
  if (p.prompt_order.some(x => !x || typeof x !== 'object' || !Array.isArray((x as Preset['prompt_order'][number]).order))) throw new Error('prompt_order 结构无效');
  return structuredClone(input) as Preset;
}

export function activeOrder(preset: Preset): OrderGroup | undefined {
  // SillyTavern uses 100001 for the live/global order in current presets.
  // 100000 remains the legacy/default fallback used by older exports.
  return preset.prompt_order.find(group => group.character_id === 100001) ?? preset.prompt_order.find(group => group.character_id === 100000) ?? preset.prompt_order[0];
}

export function starterPreset(): Preset {
  const defs: Prompt[] = [
    { identifier: 'main', name: '核心指令', role: 'system', system_prompt: true, content: '续写 {{char}} 与 {{user}} 的故事。\n只写 {{char}} 和其他角色的言行，不替 {{user}} 做决定。' },
    { identifier: 'charDescription', name: '角色描述', role: 'system', system_prompt: true, marker: true },
    { identifier: 'style', name: '细腻叙事', role: 'system', system_prompt: true, content: '<writing_style>\n用动作、停顿和环境细节表现情绪。\n叙述节奏舒缓，对白简短自然。\n</writing_style>' },
    { identifier: 'scenario', name: '场景设定', role: 'system', system_prompt: true, marker: true },
    { identifier: 'chatHistory', name: '聊天记录', role: 'system', system_prompt: true, marker: true },
    { identifier: 'jailbreak', name: '后置指令', role: 'system', system_prompt: true, content: '保持角色一致，并自然推进当前场景。' },
  ];
  const order = defs.map((p, i) => ({ identifier: p.identifier, enabled: i !== 3 }));
  return { prompts: defs, prompt_order: [{ character_id: 100000, order: structuredClone(order) }, { character_id: 100001, order }] };
}
