import type { CharacterBook, CharacterBookEntry } from './character-card';

/** SillyTavern's selective-logic values used by the World Info engine. */
export const WORLD_INFO_LOGIC = {
  AND_ANY: 0,
  NOT_ALL: 1,
  NOT_ANY: 2,
  AND_ALL: 3,
} as const;

export type WorldInfoLogic = typeof WORLD_INFO_LOGIC[keyof typeof WORLD_INFO_LOGIC];
export type WorldInfoSourceKind = 'chat' | 'persona' | 'character' | 'global';
export type WorldInfoInsertionPosition = 'before' | 'after' | 'an-top' | 'an-bottom' | 'depth' | 'examples-top' | 'examples-bottom' | 'outlet';

export type WorldInfoSource = {
  kind: WorldInfoSourceKind;
  book: CharacterBook;
};

export type WorldInfoSimulationOptions = {
  /** Messages are ordered newest first, matching SillyTavern's checkWorldInfo API. */
  chat?: string[];
  /** Current SillyTavern global setting. The character_book value is a legacy fallback for editor preview only. */
  scanDepth?: number;
  /** Approximate token budget for a local preview. SillyTavern uses its active context tokenizer. */
  tokenBudget?: number;
  /** Current SillyTavern global Recursive Scan setting. */
  recursive?: boolean;
  /** 0 means unlimited, matching World Info's Max Recursion Steps setting. */
  maxRecursionSteps?: number;
  /** Current source ordering strategy. */
  characterStrategy?: 'evenly' | 'character_first' | 'global_first';
  /** Global fallback settings used when an entry does not override them. */
  caseSensitive?: boolean;
  matchWholeWords?: boolean;
  /** Character/persona fields enabled by an entry's match_* flags. */
  context?: {
    personaDescription?: string;
    characterDescription?: string;
    characterPersonality?: string;
    characterDepthPrompt?: string;
    scenario?: string;
    creatorNotes?: string;
  };
  /** Deterministic seed for local probability previews; live ST uses Math.random(). */
  randomSeed?: string | number;
  /** Approximation of ST's min activations fallback scan. */
  minActivations?: number;
  minActivationsDepthMax?: number;
};

export type WorldInfoSimulationResult = {
  before: CharacterBookEntry[];
  after: CharacterBookEntry[];
  skipped: CharacterBookEntry[];
  advanced: Array<{ entry: CharacterBookEntry; position: WorldInfoInsertionPosition }>;
  text: string;
  truncated: boolean;
  sourceOrder: WorldInfoSourceKind[];
  usedLegacyBookSettings: boolean;
};

const asFiniteNumber = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;
const extensionValue = (entry: CharacterBookEntry, key: string) => entry.extensions && typeof entry.extensions === 'object' ? entry.extensions[key] : undefined;
const entryValue = (entry: CharacterBookEntry, ...keys: string[]) => keys.map(key => entry[key] ?? extensionValue(entry, key)).find(value => value !== undefined);
const entryNumber = (entry: CharacterBookEntry, ...keys: string[]) => { const value = entryValue(entry, ...keys); return asFiniteNumber(value); };
const entryBoolean = (entry: CharacterBookEntry, ...keys: string[]) => { const value = entryValue(entry, ...keys); return typeof value === 'boolean' ? value : undefined; };

function parseRegexKey(value: string) {
  const source = value.trim();
  if (!source.startsWith('/')) return null;
  for (let index = source.length - 1; index > 0; index -= 1) {
    if (source[index] === '/' && source[index - 1] !== '\\') {
      try { return new RegExp(source.slice(1, index), source.slice(index + 1)); }
      catch { return null; }
    }
  }
  return null;
}

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesKey(haystack: string, needle: string, entry: CharacterBookEntry, options: WorldInfoSimulationOptions) {
  const regex = parseRegexKey(needle);
  if (regex) return regex.test(haystack);

  const caseSensitive = entryBoolean(entry, 'caseSensitive', 'case_sensitive') ?? entry.case_sensitive ?? options.caseSensitive ?? false;
  const matchWholeWords = entryBoolean(entry, 'matchWholeWords', 'match_whole_words') ?? options.matchWholeWords ?? false;
  const source = caseSensitive ? haystack : haystack.toLowerCase();
  const value = caseSensitive ? needle : needle.toLowerCase();
  if (!value) return false;
  if (!matchWholeWords || /\s/.test(value)) return source.includes(value);
  return new RegExp(`(?:^|\\W)(${escapeRegex(value)})(?:$|\\W)`).test(source);
}

function selectiveLogic(entry: CharacterBookEntry): WorldInfoLogic {
  const value = entryNumber(entry, 'selectiveLogic', 'selective_logic');
  return value === WORLD_INFO_LOGIC.NOT_ALL || value === WORLD_INFO_LOGIC.NOT_ANY || value === WORLD_INFO_LOGIC.AND_ALL
    ? value
    : WORLD_INFO_LOGIC.AND_ANY;
}

function secondaryMatches(entry: CharacterBookEntry, text: string, options: WorldInfoSimulationOptions) {
  const keys = (entry.secondary_keys ?? []).filter(Boolean);
  if (!entry.selective || keys.length === 0) return true;
  const results = keys.map(key => matchesKey(text, key, entry, options));
  const any = results.some(Boolean);
  const all = results.every(Boolean);
  switch (selectiveLogic(entry)) {
    case WORLD_INFO_LOGIC.AND_ALL: return all;
    case WORLD_INFO_LOGIC.NOT_ANY: return !any;
    case WORLD_INFO_LOGIC.NOT_ALL: return !all;
    default: return any;
  }
}

function entryPosition(entry: CharacterBookEntry): WorldInfoInsertionPosition {
  const extensionPosition = entryNumber(entry, 'position');
  switch (extensionPosition) {
    case 1: return 'after';
    case 2: return 'an-top';
    case 3: return 'an-bottom';
    case 4: return 'depth';
    case 5: return 'examples-top';
    case 6: return 'examples-bottom';
    case 7: return 'outlet';
    case 0: return 'before';
    default: return entry.position === 'after_char' ? 'after' : 'before';
  }
}

function sourceOrder(sources: WorldInfoSource[], strategy: WorldInfoSimulationOptions['characterStrategy']) {
  const rank: Record<WorldInfoSourceKind, number> = { chat: 0, persona: 1, character: 2, global: 3 };
  const ordered = strategy === 'global_first'
    ? { chat: 0, persona: 1, global: 2, character: 3 }
    : strategy === 'evenly'
      ? { chat: 0, persona: 1, character: 2, global: 2 }
      : rank;
  return [...sources].sort((left, right) => ordered[left.kind] - ordered[right.kind]);
}

function tokenEstimate(value: string) {
  return Math.ceil(value.length / 4);
}

/**
 * A deterministic, local approximation of the current SillyTavern World Info
 * scan. It intentionally models the deterministic keyword/recursive/budget path;
 * live timed-effect state, vector matching, random rolls and tokenizer counts
 * still need a real SillyTavern instance.
 */
export function simulateWorldInfo(sources: WorldInfoSource[], input: string, options: WorldInfoSimulationOptions = {}): WorldInfoSimulationResult {
  const onlySources = sources.filter(source => source?.book && Array.isArray(source.book.entries));
  const orderedSources = sourceOrder(onlySources, options.characterStrategy ?? 'character_first');
  const sourceRank = new Map(orderedSources.map((source, index) => [source, index]));
  const entries = orderedSources.flatMap((source, sourceIndex) => source.book.entries.map((entry, index) => ({ entry, source, sourceIndex, index })));
  const firstBook = onlySources[0]?.book;
  const scanDepth = Math.max(0, Math.floor(options.scanDepth ?? firstBook?.scan_depth ?? 2));
  const tokenBudget = Math.max(0, Math.floor(options.tokenBudget ?? firstBook?.token_budget ?? 0));
  const recursive = options.recursive ?? firstBook?.recursive_scanning ?? false;
  const usedLegacyBookSettings = options.scanDepth === undefined || options.tokenBudget === undefined || options.recursive === undefined;
  const chat = options.chat?.length ? options.chat : [input];
  const scanContext = options.context ?? {};
  const minActivations = Math.max(0, Math.floor(options.minActivations ?? 0));
  const minActivationsDepthMax = Math.max(0, Math.floor(options.minActivationsDepthMax ?? 0));
  const matched = new Set<string>();
  const before: CharacterBookEntry[] = [];
  const after: CharacterBookEntry[] = [];
  const advanced: Array<{ entry: CharacterBookEntry; position: WorldInfoInsertionPosition }> = [];
  const skipped: CharacterBookEntry[] = [];
  let injectedTokens = 0;
  let recurseText: string[] = [];
  let budgetExhausted = false;
  let scanState: 'initial' | 'recursion' = 'initial';
  let steps = 0;
  let minActivationSkew = 0;

  const stableEntries = [...entries].sort((left, right) => {
    const bothCharacterOrGlobal = (left.source.kind === 'character' || left.source.kind === 'global') && (right.source.kind === 'character' || right.source.kind === 'global');
    const evenlySort = options.characterStrategy === 'evenly' && bothCharacterOrGlobal;
    return (evenlySort ? 0 : (sourceRank.get(left.source) ?? 0) - (sourceRank.get(right.source) ?? 0))
      || (right.entry.insertion_order ?? 0) - (left.entry.insertion_order ?? 0)
      || left.index - right.index;
  });
  const entryKey = (sourceIndex: number, entry: CharacterBookEntry, index: number) => `${sourceIndex}:${String(entry.id ?? index)}`;
  const scanTextFor = (entry: CharacterBookEntry) => {
    const entryDepth = Math.max(0, Math.floor(entryNumber(entry, 'scanDepth', 'scan_depth') ?? (scanDepth + minActivationSkew)));
    const recent = entryDepth > 0 ? chat.slice(0, entryDepth) : [];
    const contextParts = [
      entryBoolean(entry, 'matchPersonaDescription', 'match_persona_description') ? scanContext.personaDescription : '',
      entryBoolean(entry, 'matchCharacterDescription', 'match_character_description') ? scanContext.characterDescription : '',
      entryBoolean(entry, 'matchCharacterPersonality', 'match_character_personality') ? scanContext.characterPersonality : '',
      entryBoolean(entry, 'matchCharacterDepthPrompt', 'match_character_depth_prompt') ? scanContext.characterDepthPrompt : '',
      entryBoolean(entry, 'matchScenario', 'match_scenario') ? scanContext.scenario : '',
      entryBoolean(entry, 'matchCreatorNotes', 'match_creator_notes') ? scanContext.creatorNotes : '',
    ];
    return [...recent, ...contextParts, ...recurseText].filter(Boolean).join('\n\x01');
  };
  const stableHash = (value: string) => [...value].reduce((hash, char) => ((hash * 31) + char.charCodeAt(0)) >>> 0, 7);
  const passesProbability = (entry: CharacterBookEntry, key: string) => {
    const useProbability = entryBoolean(entry, 'useProbability', 'use_probability') ?? false;
    if (!useProbability) return true;
    const probability = Math.max(0, Math.min(100, entryNumber(entry, 'probability') ?? 100));
    if (probability >= 100) return true;
    return (stableHash(`${String(options.randomSeed ?? 'preview')}:${key}`) % 100) < probability;
  };
  const groupName = (entry: CharacterBookEntry) => {
    const value = entryValue(entry, 'group');
    return typeof value === 'string' ? value.trim() : '';
  };
  const groupWeight = (entry: CharacterBookEntry) => Math.max(1, entryNumber(entry, 'groupWeight', 'group_weight') ?? 100);
  const groupOverride = (entry: CharacterBookEntry) => entryBoolean(entry, 'groupOverride', 'group_override') ?? false;
  const useGroupScoring = (entry: CharacterBookEntry) => entryBoolean(entry, 'useGroupScoring', 'use_group_scoring') ?? false;
  const chooseGroupWinner = (candidates: Array<{ entry: CharacterBookEntry; source: WorldInfoSource; sourceIndex: number; index: number; key: string }>) => {
    const groups = new Map<string, typeof candidates>();
    candidates.forEach(candidate => {
      const group = groupName(candidate.entry);
      if (!group || groupOverride(candidate.entry)) return;
      const currentGroup = groups.get(group) ?? [];
      currentGroup.push(candidate);
      groups.set(group, currentGroup);
    });
    const removed = new Set<string>();
    groups.forEach(group => {
      if (group.length < 2 || !group.some(candidate => useGroupScoring(candidate.entry))) return;
      const totalWeight = group.reduce((sum, candidate) => sum + groupWeight(candidate.entry), 0);
      const roll = stableHash(`${String(options.randomSeed ?? 'preview')}:group:${groupName(group[0].entry)}`) % totalWeight;
      let cursor = 0;
      const winner = group.find(candidate => { cursor += groupWeight(candidate.entry); return roll < cursor; }) ?? group[0];
      group.forEach(candidate => { if (candidate.key !== winner.key) removed.add(candidate.key); });
    });
    return candidates.filter(candidate => !removed.has(candidate.key));
  };
  const addEntry = (entry: CharacterBookEntry, sourceIndex: number, index: number) => {
    const position = entryPosition(entry);
    const cost = tokenEstimate(entry.content);
    if (tokenBudget > 0 && injectedTokens + cost >= tokenBudget && !entryBoolean(entry, 'ignoreBudget', 'ignore_budget')) {
      skipped.push(entry);
      budgetExhausted = true;
      return false;
    }
    injectedTokens += cost;
    matched.add(entryKey(sourceIndex, entry, index));
    if (position === 'before') before.push(entry);
    else if (position === 'after') after.push(entry);
    else advanced.push({ entry, position });
    if (!entryBoolean(entry, 'preventRecursion', 'prevent_recursion')) recurseText.push(entry.content);
    return true;
  };

  while (true) {
    if (scanState === 'recursion' && !recursive) break;
    if (options.maxRecursionSteps && steps >= options.maxRecursionSteps) break;
    steps += 1;
    const candidates: Array<{ entry: CharacterBookEntry; source: WorldInfoSource; sourceIndex: number; index: number; key: string }> = [];
    for (const candidate of stableEntries) {
      const { entry, sourceIndex, index } = candidate;
      const key = entryKey(sourceIndex, entry, index);
      if (matched.has(key) || entry.enabled === false) continue;
      if (budgetExhausted && !entryBoolean(entry, 'ignoreBudget', 'ignore_budget')) break;
      if (scanState === 'recursion' && entryBoolean(entry, 'excludeRecursion', 'exclude_recursion')) continue;
      const delayed = entryValue(entry, 'delayUntilRecursion', 'delay_until_recursion');
      if (scanState === 'initial' && delayed) continue;
      const text = scanTextFor(entry);
      const primary = entry.constant === true || entry.keys.some(item => item && matchesKey(text, item, entry, options));
      if (!primary || (!entry.constant && !secondaryMatches(entry, text, options))) continue;
      if (!passesProbability(entry, key)) continue;
      candidates.push({ ...candidate, key });
    }
    const newlyActivated: typeof candidates = [];
    for (const candidate of chooseGroupWinner(candidates)) if (addEntry(candidate.entry, candidate.sourceIndex, candidate.index)) newlyActivated.push(candidate);
    if (minActivations > matched.size && minActivationSkew < minActivationsDepthMax && !newlyActivated.length) {
      minActivationSkew += 1;
      continue;
    }
    if (!recursive || budgetExhausted || !newlyActivated.some(({ entry }) => !entryBoolean(entry, 'preventRecursion', 'prevent_recursion'))) break;
    scanState = 'recursion';
  }

  // ST builds before/after prompt blocks from descending order and unshifts,
  // yielding ascending insertion_order in the final prompt.
  const finalOrder = (left: CharacterBookEntry, right: CharacterBookEntry) => (left.insertion_order ?? 0) - (right.insertion_order ?? 0);
  before.sort(finalOrder);
  after.sort(finalOrder);
  return {
    before,
    after,
    skipped,
    advanced,
    text: [...before, ...after, ...advanced.map(item => item.entry)].map(entry => entry.content).join('\n\n'),
    truncated: skipped.length > 0,
    sourceOrder: orderedSources.map(source => source.kind),
    usedLegacyBookSettings,
  };
}

export function splitSimulationMessages(input: string) {
  const messages = input.split(/\r?\n\s*---\s*\r?\n/).map(item => item.trim()).filter(Boolean);
  return messages.length ? messages.reverse() : [''];
}
