export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export type Prompt = { identifier: string; name: string; content?: string; role?: string; marker?: boolean; system_prompt?: boolean; [key: string]: unknown };
export type OrderItem = { identifier: string; enabled: boolean; [key: string]: unknown };
export type OrderGroup = { character_id: number; order: OrderItem[]; [key: string]: unknown };
export type Preset = { prompts: Prompt[]; prompt_order: OrderGroup[]; [key: string]: unknown };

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
