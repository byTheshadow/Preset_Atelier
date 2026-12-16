export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

export type CharacterBookEntry = {
  keys: string[];
  content: string;
  extensions: Record<string, JsonValue>;
  enabled: boolean;
  insertion_order: number;
  case_sensitive?: boolean;
  selective?: boolean;
  secondary_keys?: string[];
  constant?: boolean;
  position?: 'before_char' | 'after_char';
  priority?: number;
  id?: number;
  comment?: string;
  name?: string;
  probability?: number | null;
  useProbability?: boolean;
  group?: string;
  groupOverride?: boolean;
  groupWeight?: number;
  scanDepth?: number | null;
  matchWholeWords?: boolean | null;
  useGroupScoring?: boolean | null;
  sticky?: number | null;
  cooldown?: number | null;
  delay?: number | null;
  minActivations?: number;
  excludeRecursion?: boolean;
  preventRecursion?: boolean;
  delayUntilRecursion?: number | boolean;
  ignoreBudget?: boolean;
  [key: string]: unknown;
};

export type CharacterBook = {
  name?: string;
  description?: string;
  scan_depth?: number;
  token_budget?: number;
  recursive_scanning?: boolean;
  extensions: Record<string, JsonValue>;
  entries: CharacterBookEntry[];
  [key: string]: unknown;
};

export type TavernCardData = {
  name: string;
  description: string;
  personality: string;
  scenario: string;
  first_mes: string;
  mes_example: string;
  creator_notes: string;
  system_prompt: string;
  post_history_instructions: string;
  alternate_greetings: string[];
  character_book?: CharacterBook;
  tags: string[];
  creator: string;
  character_version: string;
  extensions: Record<string, JsonValue>;
  assets?: Array<{ type: string; uri: string; name: string; ext: string; [key: string]: unknown }>;
  nickname?: string;
  creator_notes_multilingual?: Record<string, string>;
  source?: string[];
  group_only_greetings?: string[];
  creation_date?: number;
  modification_date?: number;
  [key: string]: unknown;
};

export type TavernCard = {
  spec: 'chara_card_v2' | 'chara_card_v3';
  spec_version: string;
  data: TavernCardData;
  [key: string]: unknown;
};

/** Kept as an alias for callers that still use the pre-V3 model name. */
export type TavernCardV2 = TavernCard;

export type GreetingEditorData = {
  id: string;
  title: string;
  tags: string;
  active: boolean;
  content: string;
};

export type CharacterDraft = {
  id: string;
  card: TavernCard;
  greetings: GreetingEditorData[];
};

export type CharacterWorkspace = {
  activeId: string;
  characters: CharacterDraft[];
};

const asString = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback;
const asStringArray = (value: unknown) => Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
const asRecord = (value: unknown): Record<string, JsonValue> => value && typeof value === 'object' && !Array.isArray(value) ? structuredClone(value as Record<string, JsonValue>) : {};

function isV3CharacterCard(input: Record<string, unknown>) {
  const spec = typeof input.spec === 'string' ? input.spec.toLowerCase() : '';
  const specVersion = typeof input.spec_version === 'string' ? input.spec_version : '';
  return spec === 'chara_card_v3' || /^3(?:\.|$)/.test(specVersion);
}

function normalizeCharacterBookEntry(value: unknown, index: number): CharacterBookEntry {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? structuredClone(value as Record<string, unknown>) : {};
  return {
    ...raw,
    keys: asStringArray(raw.keys),
    content: asString(raw.content),
    extensions: asRecord(raw.extensions),
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : true,
    insertion_order: typeof raw.insertion_order === 'number' && Number.isFinite(raw.insertion_order) ? raw.insertion_order : 100,
    case_sensitive: typeof raw.case_sensitive === 'boolean' ? raw.case_sensitive : undefined,
    selective: typeof raw.selective === 'boolean' ? raw.selective : undefined,
    secondary_keys: asStringArray(raw.secondary_keys),
    constant: typeof raw.constant === 'boolean' ? raw.constant : undefined,
    position: raw.position === 'after_char' ? 'after_char' : 'before_char',
    priority: typeof raw.priority === 'number' && Number.isFinite(raw.priority) ? raw.priority : undefined,
    id: typeof raw.id === 'number' && Number.isFinite(raw.id) ? raw.id : index,
    comment: typeof raw.comment === 'string' ? raw.comment : undefined,
    name: typeof raw.name === 'string' ? raw.name : undefined,
  };
}

export function normalizeCharacterCard(input: unknown): TavernCard {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('文件内容不是角色卡 JSON 对象');
  const raw = structuredClone(input) as Record<string, unknown>;
  const v3 = isV3CharacterCard(raw);
  const source = raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data as Record<string, unknown> : raw;
  const normalized: TavernCardData = {
    ...source,
    name: asString(source.name, '未命名角色'),
    description: asString(source.description),
    personality: asString(source.personality),
    scenario: asString(source.scenario),
    first_mes: asString(source.first_mes),
    mes_example: asString(source.mes_example),
    creator_notes: asString(source.creator_notes),
    system_prompt: asString(source.system_prompt),
    post_history_instructions: asString(source.post_history_instructions),
    alternate_greetings: asStringArray(source.alternate_greetings),
    tags: asStringArray(source.tags),
    creator: asString(source.creator),
    character_version: asString(source.character_version, '1.0'),
    extensions: asRecord(source.extensions),
    assets: Array.isArray(source.assets) ? structuredClone(source.assets) as TavernCardData['assets'] : undefined,
    nickname: typeof source.nickname === 'string' ? source.nickname : undefined,
    creator_notes_multilingual: source.creator_notes_multilingual && typeof source.creator_notes_multilingual === 'object' && !Array.isArray(source.creator_notes_multilingual)
      ? Object.fromEntries(Object.entries(source.creator_notes_multilingual).filter(([, value]) => typeof value === 'string')) as Record<string, string>
      : undefined,
    source: v3 ? asStringArray(source.source) : undefined,
    group_only_greetings: v3 ? asStringArray(source.group_only_greetings) : undefined,
    creation_date: typeof source.creation_date === 'number' && Number.isFinite(source.creation_date) ? source.creation_date : undefined,
    modification_date: typeof source.modification_date === 'number' && Number.isFinite(source.modification_date) ? source.modification_date : undefined,
  };
  if (source.character_book && typeof source.character_book === 'object' && !Array.isArray(source.character_book)) {
    const book = source.character_book as Record<string, unknown>;
    normalized.character_book = {
      ...book,
      name: typeof book.name === 'string' ? book.name : undefined,
      description: typeof book.description === 'string' ? book.description : undefined,
      scan_depth: typeof book.scan_depth === 'number' ? book.scan_depth : undefined,
      token_budget: typeof book.token_budget === 'number' ? book.token_budget : undefined,
      recursive_scanning: typeof book.recursive_scanning === 'boolean' ? book.recursive_scanning : undefined,
      extensions: asRecord(book.extensions),
      entries: Array.isArray(book.entries) ? book.entries.map((entry, index) => normalizeCharacterBookEntry(entry, index)) : [],
    };
  }
  return { ...raw, spec: v3 ? 'chara_card_v3' : 'chara_card_v2', spec_version: v3 ? (typeof raw.spec_version === 'string' ? raw.spec_version : '3.0') : '2.0', data: normalized };
}

export function draftFromCard(card: TavernCardV2, id = crypto.randomUUID()): CharacterDraft {
  const greetings: GreetingEditorData[] = [
    { id: 'intro', title: '介绍页 / 选择开场', tags: '导航 · 目录', active: true, content: card.data.first_mes },
    ...card.data.alternate_greetings.map((content, index) => ({ id: `greeting-${index + 1}`, title: `开场白 ${String(index + 1).padStart(2, '0')}`, tags: '已导入', active: true, content })),
  ];
  return { id, card, greetings };
}

export function starterCharacter(): CharacterDraft {
  return draftFromCard(normalizeCharacterCard({
    spec: 'chara_card_v2', spec_version: '2.0', data: {
      name: '澄音', description: '澄音总是在雨夜出现。她安静、敏锐，记得你说过的每一句话，却总把真正想说的留到最后。', personality: '克制、温柔、观察力敏锐。熟悉之后会流露出一点笨拙的依赖。', scenario: '城市边缘的旧街区。你们在一场雨里重新相遇。', first_mes: '<KAI>\n【版头】\n角色名：澄音\n标签：#都市 #雨夜 #慢热\n\n【开场】\n01：雨夜便利店\n02：旧车站的重逢\n03：天台上的秘密\n</KAI>', mes_example: '', creator_notes: '', system_prompt: '', post_history_instructions: '', alternate_greetings: ['*雨声落在便利店的玻璃门上。澄音抬起眼，看见你站在门外。*\n\n“这么晚了，你还没有回去吗？”', '*末班车缓缓驶离站台。她把伞向你这边倾了倾，像是这些年从未真正离开。*\n\n“我就知道，你会来这里。”', '*城市的灯火在脚下铺开。澄音靠着栏杆，手里捏着一张已经泛黄的照片。*\n\n“在你问之前，我想先告诉你一件事。”'], tags: ['都市', '雨夜', '慢热'], creator: '青屿', character_version: '1.0', extensions: {},
    },
  }));
}

export function starterWorkspace(): CharacterWorkspace {
  const character = starterCharacter();
  return { activeId: character.id, characters: [character] };
}

export function restoreWorkspace(input: unknown): CharacterWorkspace | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const candidate = input as Partial<CharacterWorkspace>;
  if (!Array.isArray(candidate.characters)) return null;
  const characters = candidate.characters.flatMap((value): CharacterDraft[] => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
    const draft = value as Partial<CharacterDraft>;
    if (typeof draft.id !== 'string' || !draft.card || typeof draft.card !== 'object' || !Array.isArray(draft.greetings)) return [];
    try {
      const card = normalizeCharacterCard(draft.card);
      const greetings = draft.greetings.filter((greeting): greeting is GreetingEditorData => !!greeting && typeof greeting === 'object' && typeof greeting.id === 'string' && typeof greeting.content === 'string').map(greeting => ({
        id: greeting.id,
        title: typeof greeting.title === 'string' ? greeting.title : greeting.id,
        tags: typeof greeting.tags === 'string' ? greeting.tags : '',
        active: greeting.active !== false,
        content: greeting.content,
      }));
      if (!greetings.length) return [];
      if (greetings[0].id !== 'intro') greetings.unshift({ id: 'intro', title: '介绍页 / 选择开场', tags: '导航 · 目录', active: true, content: card.data.first_mes });
      return [{ id: draft.id, card, greetings }];
    } catch { return []; }
  });
  if (!characters.length) return null;
  const activeId = characters.some(character => character.id === candidate.activeId) ? candidate.activeId! : characters[0].id;
  return { activeId, characters };
}

export function cardForExport(draft: CharacterDraft): TavernCardV2 {
  const alternateGreetings = draft.greetings.slice(1).filter(greeting => greeting.active).map(greeting => greeting.content);
  const groupOnlyGreetings = draft.card.spec === 'chara_card_v3'
    ? (Array.isArray(draft.card.data.group_only_greetings) ? draft.card.data.group_only_greetings : [])
    : draft.card.data.group_only_greetings;
  return { ...draft.card, spec: draft.card.spec, spec_version: draft.card.spec_version, data: { ...draft.card.data, first_mes: draft.greetings[0]?.content ?? '', alternate_greetings: alternateGreetings, ...(draft.card.spec === 'chara_card_v3' ? { group_only_greetings: groupOnlyGreetings } : {}) } };
}
