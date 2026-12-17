import { useCallback, useEffect, useId, useMemo, useRef, useState, type TouchEvent } from 'react';
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, BookOpen, Check, ChevronRight, Code2, FileDown, FileUp, FileText, Info, Link2, Maximize2, Minimize2, Monitor, Plus, Settings2, Smartphone, Sparkles, Trash2, WandSparkles, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { cardForExport, draftFromCard, normalizeCharacterCard, restoreWorkspace, starterWorkspace, type CharacterBook, type CharacterBookEntry, type CharacterDraft, type CharacterWorkspace, type GreetingEditorData, type JsonValue } from './character-card';
import { simulateWorldInfo, splitSimulationMessages } from './world-info';
import { runRegexPreview } from './regex-engine';
import TavernHelperScriptPanel from './TavernHelperScriptPanel';
import { getCharacterScripts, scriptCount, withCharacterScripts, type TavernHelperScriptTree } from './tavern-helper';

type CharacterTextField = 'name' | 'description' | 'personality' | 'scenario' | 'first_mes' | 'mes_example' | 'creator_notes' | 'system_prompt' | 'post_history_instructions' | 'creator' | 'character_version';
type RegexScriptRecord = Record<string, JsonValue>;
type RegexTarget = 'opening' | 'status';
type RegexRuntimeOptions = {
  disabled: boolean;
  markdownOnly: boolean;
  promptOnly: boolean;
  runOnEdit: boolean;
  substituteRegex: 0 | 1 | 2;
  minDepth: number | null;
  maxDepth: number | null;
};
type RegexPreviewResult = {
  output: string;
  html: string;
  filtered: boolean;
  matchCount: number;
  pattern: string;
  error: string;
  skippedReason: string;
  swipeNumbers: number[];
  sequential: boolean;
};
type ConfirmationRequest = {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  resolve: (confirmed: boolean) => void;
};
const VALID_REGEX_PLACEMENTS = [1, 2, 3, 5, 6];
const DEFAULT_REGEX_OPTIONS: Record<RegexTarget, RegexRuntimeOptions> = {
  opening: { disabled: false, markdownOnly: true, promptOnly: false, runOnEdit: false, substituteRegex: 0, minDepth: null, maxDepth: null },
  status: { disabled: false, markdownOnly: true, promptOnly: false, runOnEdit: true, substituteRegex: 0, minDepth: null, maxDepth: null },
};
const normalizeRegexPlacement = (value: unknown) => {
  const placement = Array.isArray(value) ? value.filter((item): item is number => typeof item === 'number' && VALID_REGEX_PLACEMENTS.includes(item)) : [];
  return [...new Set(placement)].sort((a, b) => a - b);
};
const normalizeRegexOptions = (source: RegexScriptRecord | Record<string, unknown>, fallback: RegexRuntimeOptions): RegexRuntimeOptions => ({
  disabled: typeof source.disabled === 'boolean' ? source.disabled : fallback.disabled,
  markdownOnly: typeof source.markdownOnly === 'boolean' ? source.markdownOnly : fallback.markdownOnly,
  promptOnly: typeof source.promptOnly === 'boolean' ? source.promptOnly : fallback.promptOnly,
  runOnEdit: typeof source.runOnEdit === 'boolean' ? source.runOnEdit : fallback.runOnEdit,
  substituteRegex: source.substituteRegex === 1 || source.substituteRegex === 2 ? source.substituteRegex : fallback.substituteRegex,
  minDepth: typeof source.minDepth === 'number' && Number.isFinite(source.minDepth) ? source.minDepth : null,
  maxDepth: typeof source.maxDepth === 'number' && Number.isFinite(source.maxDepth) ? source.maxDepth : null,
});
const REGEX_EDITOR_TARGET_KEY = '__atelierTarget';
const REGEX_ORIGINAL_ID_KEY = '__atelierOriginalId';
const REGEX_LEGACY_PLACEMENT_KEY = '__atelierLegacyPlacement';
const regexTargetMarker = (script: RegexScriptRecord): RegexTarget | null => {
  const marker = script[REGEX_EDITOR_TARGET_KEY];
  return marker === 'opening' ? 'opening' : marker === 'status' ? 'status' : null;
};
const regexIdKey = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : null;
const regexScriptsShareIdentity = (left: RegexScriptRecord, right: RegexScriptRecord) => {
  const leftIds = [regexIdKey(left.id), regexIdKey(left[REGEX_ORIGINAL_ID_KEY])].filter((value): value is string => Boolean(value));
  const rightIds = [regexIdKey(right.id), regexIdKey(right[REGEX_ORIGINAL_ID_KEY])].filter((value): value is string => Boolean(value));
  return leftIds.some(id => rightIds.includes(id));
};
const sanitizeRegexHtml = (html: string) => {
  if (typeof DOMParser === 'undefined') return { html: '', filtered: html.length > 0 };
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return { html: '', filtered: true };
  const before = root.innerHTML;
  root.querySelectorAll('style').forEach(node => {
    node.textContent = (node.textContent ?? '')
      .replace(/@import[^;]+;/gi, '')
      .replace(/url\s*\(\s*(['"]?)(?:https?:|data:|javascript:)[^)]*\1\s*\)/gi, 'none');
  });
  root.querySelectorAll('script,iframe,object,embed,form,link,meta').forEach(node => node.remove());
  root.querySelectorAll('*').forEach(element => [...element.attributes].forEach(attribute => {
    if (attribute.name.toLowerCase().startsWith('on') || /^(javascript|data):/i.test(attribute.value)) element.removeAttribute(attribute.name);
  }));
  return { html: root.innerHTML, filtered: before !== root.innerHTML };
};
const runRegexPreviewStep = ({
  input,
  findRegex,
  replaceString,
  trimStrings,
  placement,
  options,
  target,
  characterName,
  openingButtonsHtml,
}: {
  input: string;
  findRegex: string;
  replaceString: string;
  trimStrings: string;
  placement: number[];
  options: RegexRuntimeOptions;
  target: RegexTarget;
  characterName: string;
  openingButtonsHtml: string;
}) => {
  if (options.disabled) return { output: input, matchCount: 0, pattern: '', error: '', skippedReason: '规则已 Disabled，SillyTavern 不会执行' };
  if (!placement.includes(2)) return { output: input, matchCount: 0, pattern: '', error: '', skippedReason: '当前测试输入按 AI Response 模拟；作用范围未包含 2' };
  try {
    const trims = trimStrings.split(/\r?\n/).filter(value => value.length > 0);
    const replacement = replaceString
      .replace(/\{\{buttons\}\}/gi, target === 'opening' ? openingButtonsHtml : '');
    const result = runRegexPreview({
      input,
      findRegex: findRegex.trim(),
      replaceString: replacement,
      trimStrings: trims,
      substituteRegex: options.substituteRegex,
      macros: { char: characterName, character: characterName },
    });
    return { ...result, error: '', skippedReason: '' };
  } catch (error) {
    return { output: input, matchCount: 0, pattern: '', error: error instanceof Error ? error.message : '正则表达式无效', skippedReason: '' };
  }
};

function FieldHint({ field, description }: { field: string; description: string }) {
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const hideTimer = useRef<number | undefined>(undefined);
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 12, above: false });
  const updatePosition = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const above = rect.bottom + 150 > window.innerHeight;
    setPosition({ top: above ? rect.top - 8 : rect.bottom + 8, left: Math.min(Math.max(12, rect.left), Math.max(12, window.innerWidth - 312)), above });
  }, []);
  const show = () => {
    window.clearTimeout(hideTimer.current);
    updatePosition();
    setVisible(true);
  };
  const hideSoon = () => { hideTimer.current = window.setTimeout(() => setVisible(false), 140); };
  useEffect(() => {
    if (!visible) return;
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.clearTimeout(hideTimer.current);
    };
  }, [visible, updatePosition]);
  return <>
    <button ref={buttonRef} type="button" className="field-hint-trigger" aria-label={`${field} 字段说明`} title={`${field}：查看说明`} aria-describedby={id} onPointerEnter={show} onPointerLeave={hideSoon} onFocus={show} onBlur={() => setVisible(false)} onKeyDown={event => { if (event.key === 'Escape') setVisible(false); }}>
      <span className="sr-only">{field}</span><Info size={13}/>
    </button>
    {typeof document !== 'undefined' && createPortal(<span id={id} role="tooltip" className={`field-hint-tooltip ${visible ? 'visible' : ''}`} style={{ top: position.top, left: position.left, transform: position.above ? 'translateY(-100%)' : undefined }} onPointerEnter={show} onPointerLeave={hideSoon}>{description}</span>, document.body)}
  </>;
}

export default function CharacterCardPage() {
  const [tourOpen, setTourOpen] = useState(() => localStorage.getItem('atelier-character-tour-pending') === 'true');
  const [tourStep, setTourStep] = useState(0);
  const [workspace, setWorkspace] = useState<CharacterWorkspace>(() => {
    try {
      const restored = restoreWorkspace(JSON.parse(localStorage.getItem('atelier-character-workspace') || ''));
      if (restored) return restored;
    } catch { /* fall through to the starter workspace */ }
    return starterWorkspace();
  });
  const [selected, setSelected] = useState('intro');
  const [section, setSection] = useState<'basic' | 'greetings' | 'advanced' | 'book' | 'scripts'>('basic');
  const [selectedEntry, setSelectedEntry] = useState(0);
  const [selectedBookEntries, setSelectedBookEntries] = useState<number[]>([]);
  const [editingTagIndex, setEditingTagIndex] = useState<number | null>(null);
  const [editingTagValue, setEditingTagValue] = useState('');
  const [bookExtensionsText, setBookExtensionsText] = useState('');
  const [entryExtensionsText, setEntryExtensionsText] = useState('');
  const [v3NotesText, setV3NotesText] = useState('');
  const [v3AssetsText, setV3AssetsText] = useState('');
  const [extensionError, setExtensionError] = useState('');
  const [introExpanded, setIntroExpanded] = useState(false);
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);
  const [bookContentExpanded, setBookContentExpanded] = useState(false);
  const [greetingRenderEnabled, setGreetingRenderEnabled] = useState<Record<string, boolean>>({});
  const [greetingTransitionDirection, setGreetingTransitionDirection] = useState<'next' | 'previous'>('next');
  const [greetingDragOffset, setGreetingDragOffset] = useState(0);
  const [regexWorkbenchOpen, setRegexWorkbenchOpen] = useState(false);
  const [regexWorkbenchMaximized, setRegexWorkbenchMaximized] = useState(false);
  const [htmlPreviewExpanded, setHtmlPreviewExpanded] = useState(false);
  const [regexTestExpanded, setRegexTestExpanded] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [regexFind, setRegexFind] = useState('/<KAI>\\s*([\\s\\S]*?)<\\/KAI>/gi');
  const [regexReplace, setRegexReplace] = useState('<div class="opening-intro">$1</div>\n{{buttons}}');
  const [regexTrim, setRegexTrim] = useState('');
  const [regexOutputDraft, setRegexOutputDraft] = useState<string | null>(null);
  const [regexPlacement, setRegexPlacement] = useState<number[]>([2]);
  const [regexTarget, setRegexTarget] = useState<'opening' | 'status'>('opening');
  const [regexOptions, setRegexOptions] = useState<Record<RegexTarget, RegexRuntimeOptions>>(() => structuredClone(DEFAULT_REGEX_OPTIONS));
  const [statusBarInput, setStatusBarInput] = useState('HP: 82/100 | Mood: calm | Location: Old Station');
  const [statusRegexFind, setStatusRegexFind] = useState('/\\b(HP|Mood|Location):\\s*([^|]+)/gi');
  const [statusRegexReplace, setStatusRegexReplace] = useState('<span class="status-chip"><b>$1</b> $2</span>');
  const [statusRegexTrim, setStatusRegexTrim] = useState('');
  const [bookTestInput, setBookTestInput] = useState('在旧车站等待澄音。');
  const [statusRegexPlacement, setStatusRegexPlacement] = useState<number[]>([2]);
  const [regexImportedExtras, setRegexImportedExtras] = useState<{ opening: RegexScriptRecord; status: RegexScriptRecord }>({ opening: {}, status: {} });
  const [regexEditingIds, setRegexEditingIds] = useState<{ opening: string | number | null; status: string | number | null }>({ opening: null, status: null });
  const [regexScriptNames, setRegexScriptNames] = useState<{ opening: string | null; status: string | null }>({ opening: null, status: null });
  const [pngBaseName, setPngBaseName] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmation, setConfirmation] = useState<ConfirmationRequest | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pngRef = useRef<HTMLInputElement>(null);
  const regexFileRef = useRef<HTMLInputElement>(null);
  const greetingTouchStart = useRef<{ x: number; y: number } | null>(null);
  const [draggingGreetingId, setDraggingGreetingId] = useState<string | null>(null);
  const tourSteps = [
    { eyebrow: '01 / CHARACTER LIBRARY', title: '先从角色草稿开始', text: '左侧可以新建、复制和切换角色。每个角色都会独立保存自己的基础信息、开场白、正则和角色书。', section: 'basic' as const },
    { eyebrow: '02 / CARD DEFINITION', title: '完善角色基础信息', text: '基本信息是角色卡的核心：角色名、描述、性格和场景会随卡片进入 SillyTavern。鼠标放在字段旁的说明图标上，可以查看字段含义。', section: 'basic' as const },
    { eyebrow: '03 / OPENING GREETINGS', title: '编写并排列开场白', text: '介绍页对应 first_mes，其余内容会按顺序写入 alternate_greetings。默认 0 号开场白是介绍页，不会占用额外开场白序号。', section: 'greetings' as const },
    { eyebrow: '04 / REGEX WORKBENCH', title: '检查正则渲染效果', text: '在开场白页面打开「正则工作台」，可以编辑角色专属正则，并即时查看替换后的显示效果。', section: 'greetings' as const },
    { eyebrow: '05 / CHARACTER BOOK', title: '为角色绑定角色书', text: '角色书会跟随这张角色卡导出，适合保存只属于这个角色的背景设定、关系信息和补充规则。', section: 'book' as const },
  ];
  const activeDraft = workspace.characters.find(character => character.id === workspace.activeId) ?? workspace.characters[0];
  const card = activeDraft.card;
  const currentTour = tourSteps[tourStep];
  const finishTour = () => { localStorage.setItem('atelier-character-tour-seen', 'true'); localStorage.removeItem('atelier-character-tour-pending'); setTourOpen(false); };
  const advanceTour = () => { if (tourStep >= tourSteps.length - 1) finishTour(); else { const next = tourSteps[tourStep + 1]; setTourStep(value => value + 1); setSection(next.section); } };
  const greetings = activeDraft.greetings;
  const current = greetings.find(item => item.id === selected) ?? greetings[0];
  const currentGreetingRenderEnabled = Boolean(greetingRenderEnabled[current.id]);
  const introContent = greetings[0]?.content ?? '';
  const alternateCount = greetings.filter(item => item.id !== 'intro').length;
  const book = card.data.character_book;
  const entries = book?.entries ?? [];
  const characterScripts = useMemo(() => getCharacterScripts(card.data), [card.data]);
  const entry = entries[selectedEntry];
  const bookSimulation = useMemo(() => book ? simulateWorldInfo([{ kind: 'character', book }], bookTestInput, {
    chat: splitSimulationMessages(bookTestInput),
    context: {
      characterDescription: card.data.description,
      characterPersonality: card.data.personality,
      characterDepthPrompt: card.data.system_prompt,
      scenario: card.data.scenario,
      creatorNotes: card.data.creator_notes,
    },
    maxRecursionSteps: 8,
  }) : null, [book, bookTestInput, card.data.description, card.data.personality, card.data.system_prompt, card.data.scenario, card.data.creator_notes]);
  const activeGreetings = greetings.slice(1).filter(greeting => greeting.active);
  const scopedRegexScripts = (Array.isArray(card.data.extensions.regex_scripts) ? card.data.extensions.regex_scripts : []).filter((item): item is RegexScriptRecord => Boolean(item && typeof item === 'object' && !Array.isArray(item)));
  const openingButtons = activeGreetings.map((greeting, index) => `<button class="open-btn" data-swipe="${index + 1}">${String(index + 1).padStart(2, '0')}. ${greeting.title.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char)}</button>`).join('');
  const activeRegexFind = regexTarget === 'opening' ? regexFind : statusRegexFind;
  const activeRegexReplace = regexTarget === 'opening' ? regexReplace : statusRegexReplace;
  const activeRegexTrim = regexTarget === 'opening' ? regexTrim : statusRegexTrim;
  const activeRegexPlacement = regexTarget === 'opening' ? regexPlacement : statusRegexPlacement;
  const activeRegexInput = regexTarget === 'opening' && (section === 'greetings' || introExpanded) ? current.content : regexTarget === 'opening' ? introContent : statusBarInput;
  const activeRegexOptions = regexOptions[regexTarget];
  const activeRegexName = `${card.data.name} · ${regexTarget === 'opening' ? '开场白导航' : '状态栏美化'}`;
  const activeRegexOriginalId = regexImportedExtras[regexTarget][REGEX_ORIGINAL_ID_KEY];
  const activeRegexSaved = scopedRegexScripts.some(script => script.id === regexEditingIds[regexTarget] || (activeRegexOriginalId !== undefined && (script.id === activeRegexOriginalId || script[REGEX_ORIGINAL_ID_KEY] === activeRegexOriginalId)) || (regexTargetMarker(script) === regexTarget && script.scriptName === (regexScriptNames[regexTarget] ?? activeRegexName)));
  const setActiveRegexFind = (value: string) => regexTarget === 'opening' ? setRegexFind(value) : setStatusRegexFind(value);
  const setActiveRegexReplace = (value: string) => regexTarget === 'opening' ? setRegexReplace(value) : setStatusRegexReplace(value);
  const setActiveRegexTrim = (value: string) => regexTarget === 'opening' ? setRegexTrim(value) : setStatusRegexTrim(value);
  const setActiveRegexPlacement = (updater: (currentPlacement: number[]) => number[]) => regexTarget === 'opening' ? setRegexPlacement(updater) : setStatusRegexPlacement(updater);
  const setActiveRegexOptions = (updater: (currentOptions: RegexRuntimeOptions) => RegexRuntimeOptions) => setRegexOptions(current => ({ ...current, [regexTarget]: updater(current[regexTarget]) }));
  const updateActiveRegexOption = (key: keyof RegexRuntimeOptions, value: boolean | number | null) => setActiveRegexOptions(current => ({ ...current, [key]: value } as RegexRuntimeOptions));
  const updateActiveRegexDepth = (key: 'minDepth' | 'maxDepth', value: string) => {
    const parsed = value.trim() === '' ? null : Number(value);
    if (parsed === null || Number.isInteger(parsed)) updateActiveRegexOption(key, parsed);
  };
  const getRegexExtras = (script: RegexScriptRecord) => {
    const extras = Object.fromEntries(Object.entries(script).filter(([key]) => !['id', 'scriptName', 'findRegex', 'replaceString', 'trimStrings', 'placement'].includes(key))) as RegexScriptRecord;
    if (typeof script.id === 'number') extras[REGEX_ORIGINAL_ID_KEY] = script.id;
    const legacyPlacement = Array.isArray(script.placement) ? script.placement.filter((value): value is number => typeof value === 'number' && Number.isInteger(value) && !VALID_REGEX_PLACEMENTS.includes(value)) : [];
    if (legacyPlacement.length) extras[REGEX_LEGACY_PLACEMENT_KEY] = legacyPlacement;
    return extras;
  };
  const loadRegexScript = (target: RegexTarget, script: RegexScriptRecord) => {
    const id = typeof script.id === 'string' && script.id.trim() ? script.id : crypto.randomUUID();
    const extras = getRegexExtras(script);
    setRegexImportedExtras(currentExtras => ({ ...currentExtras, [target]: extras }));
    setRegexEditingIds(currentIds => ({ ...currentIds, [target]: id }));
    setRegexScriptNames(currentNames => ({ ...currentNames, [target]: typeof script.scriptName === 'string' && script.scriptName ? script.scriptName : null }));
    setRegexOptions(currentOptions => ({ ...currentOptions, [target]: normalizeRegexOptions(script, DEFAULT_REGEX_OPTIONS[target]) }));
    const placement = normalizeRegexPlacement(script.placement);
    if (target === 'status') {
      setStatusRegexFind(String(script.findRegex ?? ''));
      setStatusRegexReplace(String(script.replaceString ?? ''));
      setStatusRegexTrim(Array.isArray(script.trimStrings) ? script.trimStrings.filter((value): value is string => typeof value === 'string').join('\n') : '');
      setStatusRegexPlacement(placement.length ? placement : [2]);
    } else {
      setRegexFind(String(script.findRegex ?? ''));
      const replaceString = String(script.replaceString ?? '');
      setRegexReplace(regexTargetMarker(script) === 'opening' ? replaceString.replace(/<div class="opening-list">[\s\S]*?<\/div>/, '{{buttons}}') : replaceString);
      setRegexTrim(Array.isArray(script.trimStrings) ? script.trimStrings.filter((value): value is string => typeof value === 'string').join('\n') : '');
      setRegexPlacement(placement.length ? placement : [2]);
    }
  };
  const regexPreview = useMemo<RegexPreviewResult>(() => {
    const step = runRegexPreviewStep({ input: activeRegexInput, findRegex: activeRegexFind, replaceString: activeRegexReplace, trimStrings: activeRegexTrim, placement: activeRegexPlacement, options: activeRegexOptions, target: regexTarget, characterName: card.data.name, openingButtonsHtml: `<div class="opening-list">${openingButtons}</div>` });
    const renderedOutput = activeRegexOptions.promptOnly && !activeRegexOptions.markdownOnly ? activeRegexInput : step.output;
    const sanitized = sanitizeRegexHtml(renderedOutput);
    const swipeNumbers = [...sanitized.html.matchAll(/data-swipe=["'](\d+)["']/g)].map(match => Number(match[1]));
    const sequential = regexTarget === 'status' || (swipeNumbers.length === activeGreetings.length && swipeNumbers.every((number, index) => number === index + 1));
    return { ...step, output: renderedOutput, html: sanitized.html, filtered: sanitized.filtered, swipeNumbers, sequential };
  }, [activeRegexFind, activeRegexReplace, activeRegexTrim, activeRegexInput, activeRegexPlacement, activeRegexOptions.disabled, activeRegexOptions.markdownOnly, activeRegexOptions.promptOnly, activeRegexOptions.substituteRegex, regexTarget, openingButtons, activeGreetings.length, card.data.name]);

  const greetingRegexPreview = useMemo<RegexPreviewResult>(() => {
    // SillyTavern applies regex scripts in their source-list order. Preserve
    // that order for the two marked rules; for a new preview, transform raw
    // status text before the opening rule injects its HTML wrapper/buttons.
    const defaultOrder: RegexTarget[] = ['status', 'opening'];
    const savedOrder = scopedRegexScripts.map(regexTargetMarker).filter((target): target is RegexTarget => Boolean(target));
    const targetOrder: RegexTarget[] = [...new Set([...savedOrder, ...defaultOrder])];
    let renderedOutput = current.content;
    let matchCount = 0;
    const patterns: string[] = [];
    let error = '';
    for (const target of targetOrder) {
      const options = regexOptions[target];
      const step = runRegexPreviewStep({
        input: renderedOutput,
        findRegex: target === 'opening' ? regexFind : statusRegexFind,
        replaceString: target === 'opening' ? regexReplace : statusRegexReplace,
        trimStrings: target === 'opening' ? regexTrim : statusRegexTrim,
        placement: target === 'opening' ? regexPlacement : statusRegexPlacement,
        options,
        target,
        characterName: card.data.name,
        openingButtonsHtml: target === 'opening' ? `<div class="opening-list">${openingButtons}</div>` : '',
      });
      if (step.error) error ||= step.error;
      if (options.promptOnly && !options.markdownOnly) continue;
      // The next rule receives the output of the preceding display rule.
      renderedOutput = step.output;
      matchCount += step.matchCount;
      if (step.pattern) patterns.push(step.pattern);
    }
    const sanitized = sanitizeRegexHtml(renderedOutput);
    const swipeNumbers = [...sanitized.html.matchAll(/data-swipe=["'](\d+)["']/g)].map(match => Number(match[1]));
    const sequential = swipeNumbers.length === activeGreetings.length && swipeNumbers.every((number, index) => number === index + 1);
    return { output: renderedOutput, html: sanitized.html, filtered: sanitized.filtered, matchCount, pattern: patterns.join(' → '), error, skippedReason: '', swipeNumbers, sequential };
  }, [current.content, regexFind, regexReplace, regexTrim, regexPlacement, regexOptions.opening, statusRegexFind, statusRegexReplace, statusRegexTrim, statusRegexPlacement, regexOptions.status, card.data.name, openingButtons, activeGreetings.length, scopedRegexScripts]);

  const editedRegexHtml = useMemo(() => {
    if (regexOutputDraft === null) return regexPreview.html;
    if (typeof DOMParser === 'undefined') return '';
    const doc = new DOMParser().parseFromString(`<div>${regexOutputDraft}</div>`, 'text/html');
    const root = doc.body.firstElementChild;
    if (!root) return '';
    root.querySelectorAll('style').forEach(node => {
      node.textContent = (node.textContent ?? '')
        .replace(/@import[^;]+;/gi, '')
        .replace(/url\s*\(\s*(['"]?)(?:https?:|data:|javascript:)[^)]*\1\s*\)/gi, 'none');
    });
    root.querySelectorAll('script,iframe,object,embed,form,link,meta').forEach(node => node.remove());
    root.querySelectorAll('*').forEach(element => [...element.attributes].forEach(attribute => {
      if (attribute.name.toLowerCase().startsWith('on') || /^(javascript|data):/i.test(attribute.value)) element.removeAttribute(attribute.name);
    }));
    return root.innerHTML;
  }, [regexOutputDraft, regexPreview.html]);

  useEffect(() => { setRegexOutputDraft(null); }, [activeRegexFind, activeRegexReplace, activeRegexTrim, activeRegexInput, activeRegexPlacement, activeRegexOptions.disabled, activeRegexOptions.markdownOnly, activeRegexOptions.promptOnly, activeRegexOptions.substituteRegex, regexTarget]);
  useEffect(() => { if (introExpanded) setRegexTarget('opening'); }, [introExpanded]);

  useEffect(() => { setBookExtensionsText(JSON.stringify(book?.extensions ?? {}, null, 2)); }, [activeDraft.id, book?.extensions]);
  useEffect(() => { setEntryExtensionsText(JSON.stringify(entry?.extensions ?? {}, null, 2)); }, [activeDraft.id, selectedEntry, entry?.extensions]);
  useEffect(() => { setSelectedBookEntries([]); setSelectedEntry(0); setEditingTagIndex(null); setEditingTagValue(''); }, [activeDraft.id]);
  useEffect(() => {
    setV3NotesText(JSON.stringify(card.data.creator_notes_multilingual ?? {}, null, 2));
    setV3AssetsText(JSON.stringify(card.data.assets ?? [], null, 2));
  }, [activeDraft.id]);

  useEffect(() => {
    const findSavedRule = (target: RegexTarget) => scopedRegexScripts.find(script => regexTargetMarker(script) === target);
    const resetRule = (target: RegexTarget) => {
      setRegexImportedExtras(currentExtras => ({ ...currentExtras, [target]: {} }));
      setRegexEditingIds(currentIds => ({ ...currentIds, [target]: null }));
      setRegexScriptNames(currentNames => ({ ...currentNames, [target]: null }));
      setRegexOptions(currentOptions => ({ ...currentOptions, [target]: { ...DEFAULT_REGEX_OPTIONS[target] } }));
      if (target === 'opening') {
        setRegexFind('/<KAI>\\s*([\\s\\S]*?)<\\/KAI>/gi');
        setRegexReplace('<div class="opening-intro">$1</div>\n{{buttons}}');
        setRegexTrim('');
        setRegexPlacement([2]);
      } else {
        setStatusRegexFind('/\\b(HP|Mood|Location):\\s*([^|]+)/gi');
        setStatusRegexReplace('<span class="status-chip"><b>$1</b> $2</span>');
        setStatusRegexTrim('');
        setStatusRegexPlacement([2]);
      }
    };
    const loadRule = (target: RegexTarget) => {
      const script = findSavedRule(target);
      if (!script) {
        resetRule(target);
      } else {
        loadRegexScript(target, script);
      }
    };
    loadRule('opening');
    loadRule('status');
  }, [activeDraft.id]);

  useEffect(() => { localStorage.setItem('atelier-character-workspace', JSON.stringify(workspace)); }, [workspace]);

  const notify = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 2200);
  };
  const askConfirmation = (request: Omit<ConfirmationRequest, 'resolve'>) => new Promise<boolean>(resolve => setConfirmation({ ...request, resolve }));
  const settleConfirmation = (confirmed: boolean) => {
    const request = confirmation;
    setConfirmation(null);
    request?.resolve(confirmed);
  };
  useEffect(() => {
    if (!confirmation) return;
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') settleConfirmation(false); };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmation]);

  const addGreeting = () => {
    const next = greetings.length;
    const greeting: GreetingEditorData = { id: `greeting-${next}`, title: `未命名开场白 ${next}`, tags: '新开场', active: true, content: '在这里编写新的开场白……' };
    updateDraft(draft => ({ ...draft, greetings: [...draft.greetings, greeting] }));
    setSelected(greeting.id);
  };
  const insertGreetingAfter = (index: number) => {
    const next: GreetingEditorData = { id: `greeting-${crypto.randomUUID()}`, title: `未命名开场白 ${greetings.length}`, tags: '新开场', active: true, content: '在这里编写新的开场白……' };
    updateDraft(draft => {
      const nextGreetings = [...draft.greetings];
      nextGreetings.splice(Math.max(0, Math.min(index + 1, nextGreetings.length)), 0, next);
      return { ...draft, greetings: nextGreetings };
    });
    setSection('greetings');
    setSelected(next.id);
  };
  const reorderGreeting = (sourceId: string, targetIndex: number) => {
    const sourceIndex = greetings.findIndex(item => item.id === sourceId);
    if (sourceIndex <= 0 || targetIndex <= 0 || sourceIndex === targetIndex) return;
    updateDraft(draft => {
      const next = [...draft.greetings];
      const [moved] = next.splice(sourceIndex, 1);
      next.splice(Math.max(1, Math.min(targetIndex, next.length)), 0, moved);
      return { ...draft, greetings: next };
    });
    setDraggingGreetingId(null);
  };
  const updateRegexTestInput = (value: string) => {
    if (regexTarget === 'status') setStatusBarInput(value);
    else {
      const greetingId = section === 'greetings' || introExpanded ? current.id : 'intro';
      updateDraft(draft => ({
        ...draft,
        greetings: draft.greetings.map(item => item.id === greetingId ? { ...item, content: value } : item),
        card: greetingId === 'intro' ? { ...draft.card, data: { ...draft.card.data, first_mes: value } } : draft.card,
      }));
    }
  };
  const deleteGreeting = () => {
    if (current.id === 'intro') { notify('介绍页固定作为首条消息，不能删除'); return; }
    const greetingId = current.id;
    const greetingTitle = current.title || '未命名开场白';
    const index = greetings.findIndex(item => item.id === greetingId);
    void askConfirmation({ title: '删除开场白', message: `确定删除「${greetingTitle}」吗？此操作无法撤销。`, confirmLabel: '删除开场白', danger: true }).then(confirmed => {
      if (!confirmed) return;
      updateDraft(draft => ({ ...draft, greetings: draft.greetings.filter(item => item.id !== greetingId) }));
      setSelected(greetings[Math.max(0, index - 1)]?.id ?? 'intro');
    });
  };
  const moveGreeting = (direction: -1 | 1) => {
    const index = greetings.findIndex(item => item.id === current.id);
    if (index <= 1 && direction < 0 || index < 1 || index >= greetings.length - 1 && direction > 0) return;
    updateDraft(draft => {
      const next = [...draft.greetings];
      [next[index], next[index + direction]] = [next[index + direction], next[index]];
      return { ...draft, greetings: next };
    });
  };
  const navigateGreeting = (direction: -1 | 1) => {
    const index = Math.max(0, greetings.findIndex(item => item.id === current.id));
    const nextIndex = Math.min(greetings.length - 1, Math.max(0, index + direction));
    if (nextIndex === index) return;
    setGreetingTransitionDirection(direction > 0 ? 'next' : 'previous');
    setGreetingDragOffset(0);
    setSelected(greetings[nextIndex]?.id ?? 'intro');
  };
  const handleGreetingTouchStart = (event: TouchEvent) => {
    const touch = event.touches[0];
    greetingTouchStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  };
  const handleGreetingTouchMove = (event: TouchEvent) => {
    const start = greetingTouchStart.current;
    const touch = event.touches[0];
    if (!start || !touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) <= Math.abs(dy)) return;
    setGreetingDragOffset(Math.max(-112, Math.min(112, dx)));
  };
  const handleGreetingTouchEnd = (event: TouchEvent) => {
    const start = greetingTouchStart.current;
    const touch = event.changedTouches[0];
    greetingTouchStart.current = null;
    if (!start || !touch) { setGreetingDragOffset(0); return; }
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.25) { setGreetingDragOffset(0); return; }
    navigateGreeting(dx < 0 ? 1 : -1);
  };

  const updateDraft = (updater: (draft: CharacterDraft) => CharacterDraft) => setWorkspace(currentWorkspace => ({ ...currentWorkspace, characters: currentWorkspace.characters.map(draft => draft.id === activeDraft.id ? updater(draft) : draft) }));
  const updateCard = (key: CharacterTextField, value: string) => updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, [key]: value } } }));
  const updateCharacterScripts = (scripts: TavernHelperScriptTree[]) => updateDraft(draft => ({ ...draft, card: { ...draft.card, data: withCharacterScripts(draft.card.data, scripts) } }));
  const updateGreeting = (key: keyof GreetingEditorData, value: string) => updateDraft(draft => ({ ...draft, greetings: draft.greetings.map(item => item.id === selected ? { ...item, [key]: value } : item) }));
  const normalizeTag = (value: string) => value.trim().replace(/^#+/, '');
  const addTag = (value: string) => {
    const tag = normalizeTag(value);
    if (!tag) return false;
    if (card.data.tags.some(existing => existing.toLocaleLowerCase() === tag.toLocaleLowerCase())) {
      notify(`标签「${tag}」已经存在`);
      return false;
    }
    updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, tags: [...draft.card.data.tags, tag] } } }));
    return true;
  };
  const commitTagEdit = (index: number, value: string) => {
    const tag = normalizeTag(value);
    setEditingTagIndex(null);
    if (!tag) {
      updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, tags: draft.card.data.tags.filter((_, tagIndex) => tagIndex !== index) } } }));
      return;
    }
    if (card.data.tags.some((existing, tagIndex) => tagIndex !== index && existing.toLocaleLowerCase() === tag.toLocaleLowerCase())) {
      notify(`标签「${tag}」已经存在，保留原标签`);
      return;
    }
    updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, tags: draft.card.data.tags.map((item, tagIndex) => tagIndex === index ? tag : item) } } }));
  };
  const removeTag = (index: number) => updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, tags: draft.card.data.tags.filter((_, tagIndex) => tagIndex !== index) } } }));
  const updateBook = (updater: (current: CharacterBook) => CharacterBook) => updateDraft(draft => {
    const currentBook = draft.card.data.character_book ?? { extensions: {}, entries: [] };
    return { ...draft, card: { ...draft.card, data: { ...draft.card.data, character_book: updater(currentBook) } } };
  });
  const updateEntry = (updater: (current: CharacterBookEntry) => CharacterBookEntry) => updateBook(currentBook => ({ ...currentBook, entries: currentBook.entries.map((item, index) => index === selectedEntry ? updater(item) : item) }));
  const setBookExtensions = (text: string) => {
    setBookExtensionsText(text);
    setExtensionError('');
  };
  const setEntryExtensions = (text: string) => {
    setEntryExtensionsText(text);
    setExtensionError('');
  };
  const saveBookExtensions = () => {
    try { const value = JSON.parse(bookExtensionsText); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); updateBook(current => ({ ...current, extensions: value as Record<string, JsonValue> })); setExtensionError(''); }
    catch { setExtensionError('角色书扩展必须是 JSON 对象；保存时会保留上一次有效内容。'); }
  };
  const saveEntryExtensions = () => {
    try { const value = JSON.parse(entryExtensionsText); if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(); updateEntry(current => ({ ...current, extensions: value as Record<string, JsonValue> })); setExtensionError(''); }
    catch { setExtensionError('条目扩展必须是 JSON 对象；保存时会保留上一次有效内容。'); }
  };
  const saveV3Notes = () => {
    try { const value = JSON.parse(v3NotesText); if (!value || typeof value !== 'object' || Array.isArray(value) || !Object.values(value).every(item => typeof item === 'string')) throw new Error(); updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, creator_notes_multilingual: value as Record<string, string> } } })); setExtensionError(''); }
    catch { setExtensionError('creator_notes_multilingual 必须是“语言代码 → 文本”的 JSON 对象。'); }
  };
  const saveV3Assets = () => {
    try { const value = JSON.parse(v3AssetsText); if (!Array.isArray(value) || !value.every(item => item && typeof item === 'object' && !Array.isArray(item))) throw new Error(); updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, assets: value as CharacterDraft['card']['data']['assets'] } } })); setExtensionError(''); }
    catch { setExtensionError('assets 必须是 V3 资产对象数组；当前只保留引用，不会把二进制文件嵌入 PNG。'); }
  };
  const ensureBook = () => updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, character_book: draft.card.data.character_book ?? { extensions: {}, entries: [] } } } }));
  const addBookEntry = () => {
    const next: CharacterBookEntry = { keys: [], content: '', extensions: {}, enabled: true, insertion_order: 100, case_sensitive: false, selective: false, secondary_keys: [], constant: false, position: 'before_char', priority: 10, id: Date.now(), comment: '', name: '新条目' };
    const nextIndex = entries.length;
    updateBook(current => ({ ...current, entries: [...current.entries, next] }));
    setSelectedEntry(nextIndex); setExtensionError('');
  };
  const removeBookEntry = () => {
    if (!entry) return;
    const entryTitle = entry.name || entry.comment || `条目 ${selectedEntry + 1}`;
    const entryIndex = selectedEntry;
    void askConfirmation({ title: '删除角色书条目', message: `确定删除条目「${entryTitle}」吗？此操作无法撤销。`, confirmLabel: '删除条目', danger: true }).then(confirmed => {
      if (!confirmed) return;
      updateBook(current => ({ ...current, entries: current.entries.filter((_, index) => index !== entryIndex) }));
      setSelectedEntry(Math.max(0, entryIndex - 1));
    });
  };
  const stringList = (value: string[]) => value.join(', ');
  const parseStringList = (value: string) => value.split(',').map(item => item.trim()).filter(Boolean);
  const numberValue = (value: string, fallback = 0) => { const parsed = Number(value); return value.trim() === '' || !Number.isFinite(parsed) ? fallback : parsed; };
  const selectiveLogicValue = (value: CharacterBookEntry) => {
    const candidate = value.extensions?.selectiveLogic ?? value.extensions?.selective_logic;
    return typeof candidate === 'number' && [0, 1, 2, 3].includes(candidate) ? candidate : 0;
  };
  const entryExtensionBoolean = (value: CharacterBookEntry, key: string, fallback = false) => typeof value.extensions?.[key] === 'boolean' ? value.extensions[key] as boolean : fallback;
  const entryExtensionNumber = (value: CharacterBookEntry, key: string, fallback = 0) => typeof value.extensions?.[key] === 'number' && Number.isFinite(value.extensions[key]) ? value.extensions[key] as number : fallback;
  const updateEntryExtension = (key: string, value: JsonValue | undefined) => updateEntry(current => ({ ...current, extensions: { ...current.extensions, ...(value === undefined ? {} : { [key]: value }) } }));
  const updateSelectiveLogic = (value: number) => updateEntry(current => ({ ...current, extensions: { ...current.extensions, selectiveLogic: value } }));
  const entryPositionValue = (value: CharacterBookEntry): CharacterBookEntry['position'] => value.extensions?.position === 1 ? 'after_char' : value.extensions?.position === 0 ? 'before_char' : (value.position ?? 'before_char');
  const entryCaseSensitiveValue = (value: CharacterBookEntry) => typeof value.extensions?.case_sensitive === 'boolean' ? value.extensions.case_sensitive : (value.case_sensitive ?? false);
  const updateEntryPosition = (value: CharacterBookEntry['position']) => updateEntry(current => ({ ...current, position: value, extensions: Object.prototype.hasOwnProperty.call(current.extensions, 'position') ? { ...current.extensions, position: value === 'after_char' ? 1 : 0 } : current.extensions }));
  const updateEntryCaseSensitive = (value: boolean) => updateEntry(current => ({ ...current, case_sensitive: value, extensions: Object.prototype.hasOwnProperty.call(current.extensions, 'case_sensitive') ? { ...current.extensions, case_sensitive: value } : current.extensions }));
  const createCharacter = () => {
    const next = draftFromCard(normalizeCharacterCard({ spec: 'chara_card_v2', spec_version: '2.0', data: { name: '未命名角色', description: '', personality: '', scenario: '', first_mes: '', mes_example: '', creator_notes: '', system_prompt: '', post_history_instructions: '', alternate_greetings: [], tags: [], creator: '', character_version: '1.0', extensions: {} } }));
    setWorkspace(currentWorkspace => ({ activeId: next.id, characters: [...currentWorkspace.characters, next] }));
    setSelected('intro');
  };
  const duplicateCharacter = () => {
    const copyId = crypto.randomUUID();
    const copy = structuredClone(activeDraft) as CharacterDraft;
    copy.id = copyId;
    copy.card.data.name = `${copy.card.data.name || '未命名角色'} 副本`;
    copy.greetings = copy.greetings.map((greeting, index) => ({ ...greeting, id: index === 0 ? 'intro' : `greeting-${crypto.randomUUID()}` }));
    setWorkspace(currentWorkspace => ({ activeId: copy.id, characters: [...currentWorkspace.characters, copy] }));
    setSelected('intro');
    notify('已复制当前角色');
  };
  const deleteCharacter = () => {
    if (workspace.characters.length <= 1) { notify('至少保留一个角色草稿'); return; }
    const draftId = activeDraft.id;
    const characterName = card.data.name || '未命名角色';
    void askConfirmation({ title: '删除当前角色', message: `确定删除「${characterName}」吗？角色卡、开场白、角色书和扩展数据都会从本地草稿库移除。`, confirmLabel: '删除角色', danger: true }).then(confirmed => {
      if (!confirmed) return;
      const remaining = workspace.characters.filter(character => character.id !== draftId);
      setWorkspace({ activeId: remaining[0].id, characters: remaining });
      setSelected('intro');
    });
  };
  const download = (filename: string, content: string, type = 'application/json') => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
  };
  const selectedBookIndexes = selectedBookEntries.filter(index => index >= 0 && index < entries.length);
  const toggleBookEntrySelection = (index: number) => setSelectedBookEntries(currentSelection => currentSelection.includes(index) ? currentSelection.filter(item => item !== index) : [...currentSelection, index].sort((a, b) => a - b));
  const selectAllBookEntries = () => setSelectedBookEntries(entries.map((_, index) => index));
  const invertBookEntrySelection = () => setSelectedBookEntries(entries.map((_, index) => index).filter(index => !selectedBookIndexes.includes(index)));
  const batchUpdateBookEntries = (updater: (entry: CharacterBookEntry) => CharacterBookEntry, message: string) => {
    if (!selectedBookIndexes.length) return;
    const indexes = new Set(selectedBookIndexes);
    updateBook(current => ({ ...current, entries: current.entries.map((item, index) => indexes.has(index) ? updater(item) : item) }));
    notify(message);
  };
  const batchSetBookPosition = (position: CharacterBookEntry['position']) => batchUpdateBookEntries(current => ({
    ...current,
    position,
    extensions: Object.prototype.hasOwnProperty.call(current.extensions, 'position') ? { ...current.extensions, position: position === 'after_char' ? 1 : 0 } : current.extensions,
  }), `已将 ${selectedBookIndexes.length} 条条目设为${position === 'after_char' ? '角色定义后' : '角色定义前'}`);
  const batchShiftInsertionOrder = (delta: number) => batchUpdateBookEntries(current => ({ ...current, insertion_order: (current.insertion_order ?? 0) + delta }), `已调整 ${selectedBookIndexes.length} 条条目的插入顺序`);
  const duplicateSelectedBookEntries = () => {
    if (!selectedBookIndexes.length) return;
    const selected = selectedBookIndexes.map(index => structuredClone(entries[index]));
    const numericIds = entries.map(item => item.id).filter((id): id is number => typeof id === 'number' && Number.isFinite(id));
    const nextId = Math.max(-1, ...numericIds) + 1;
    const copies = selected.map((item, index) => ({ ...item, id: nextId + index, name: item.name ? `${item.name} 副本` : item.name }));
    const firstNewIndex = entries.length;
    updateBook(current => ({ ...current, entries: [...current.entries, ...copies] }));
    setSelectedBookEntries(copies.map((_, index) => firstNewIndex + index));
    notify(`已复制 ${copies.length} 条条目，原条目未修改`);
  };
  const exportSelectedBookEntries = () => {
    if (!selectedBookIndexes.length || !book) return;
    const selected = selectedBookIndexes.map(index => structuredClone(entries[index]));
    const slug = card.data.name.replace(/[^\w\u4e00-\u9fff-]+/g, '-') || 'character-card';
    download(`${slug}-character-book-selection.json`, JSON.stringify({ ...book, entries: selected }, null, 2));
    notify(`已导出 ${selected.length} 条角色书条目`);
  };
  const deleteSelectedBookEntries = () => {
    if (!selectedBookIndexes.length) return;
    void askConfirmation({ title: '批量删除角色书条目', message: `确定删除已选的 ${selectedBookIndexes.length} 条条目吗？未知字段和扩展会随这些条目一起移除，且无法撤销。`, confirmLabel: '删除已选条目', danger: true }).then(confirmed => {
      if (!confirmed) return;
      const indexes = new Set(selectedBookIndexes);
      updateBook(current => ({ ...current, entries: current.entries.filter((_, index) => !indexes.has(index)) }));
      setSelectedBookEntries([]);
      setSelectedEntry(Math.max(0, Math.min(selectedEntry, entries.length - selectedBookIndexes.length - 1)));
      notify(`已删除 ${selectedBookIndexes.length} 条角色书条目`);
    });
  };
  const crc32 = (bytes: Uint8Array) => {
    let crc = 0xffffffff;
    for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0); }
    return (crc ^ 0xffffffff) >>> 0;
  };
  const pngChunk = (type: string, data: Uint8Array) => {
    const typeBytes = new TextEncoder().encode(type);
    const result = new Uint8Array(12 + data.length);
    const view = new DataView(result.buffer);
    view.setUint32(0, data.length);
    result.set(typeBytes, 4); result.set(data, 8);
    view.setUint32(8 + data.length, crc32(result.slice(4, 8 + data.length)));
    return result;
  };
  const embedCharaInPng = (png: Uint8Array, payload: string) => {
    const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    if (png.length < 8 || !signature.every((value, index) => png[index] === value)) throw new Error('底图不是有效 PNG');
    const cardPayload = JSON.parse(payload) as Record<string, unknown>;
    const cardData = cardPayload.data && typeof cardPayload.data === 'object' && !Array.isArray(cardPayload.data) ? cardPayload.data as Record<string, unknown> : {};
    const encodeTextChunk = (value: string) => {
      const bytes = new TextEncoder().encode(value); let binary = '';
      for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
      return btoa(binary);
    };
    const v3Payload = { ...cardPayload, spec: 'chara_card_v3', spec_version: '3.0', data: { ...cardData, group_only_greetings: Array.isArray(cardData.group_only_greetings) ? cardData.group_only_greetings : [] } };
    const v2Data = { ...cardData };
    ['assets', 'nickname', 'creator_notes_multilingual', 'source', 'group_only_greetings', 'creation_date', 'modification_date'].forEach(key => { delete v2Data[key]; });
    const v2Payload = { ...cardPayload, spec: 'chara_card_v2', spec_version: '2.0', data: v2Data };
    // V3 requires `ccv3`; the V2 backfill keeps older SillyTavern builds usable
    // without putting a V3 payload into the legacy `chara` block.
    const textChunks = [
      new Uint8Array(new TextEncoder().encode(`chara\0${encodeTextChunk(JSON.stringify(v2Payload))}`)),
      new Uint8Array(new TextEncoder().encode(`ccv3\0${encodeTextChunk(JSON.stringify(v3Payload))}`)),
    ];
    const chunks: Uint8Array[] = [signature]; let offset = 8; let inserted = false;
    while (offset + 12 <= png.length) {
      const length = new DataView(png.buffer, png.byteOffset + offset, 4).getUint32(0);
      const end = offset + 12 + length; if (end > png.length) throw new Error('PNG 块长度无效');
      const type = new TextDecoder().decode(png.slice(offset + 4, offset + 8));
      const data = png.slice(offset + 8, offset + 8 + length);
      const keyword = type === 'tEXt' ? new TextDecoder().decode(data.slice(0, data.indexOf(0))) : '';
      if ((type === 'tEXt' || type === 'iTXt' || type === 'zTXt') && (keyword === 'chara' || keyword === 'ccv3')) { offset = end; continue; }
      if (type === 'IEND' && !inserted) { textChunks.forEach(text => chunks.push(pngChunk('tEXt', text))); inserted = true; }
      chunks.push(png.slice(offset, end)); offset = end;
    }
    if (!inserted) textChunks.forEach(text => chunks.push(pngChunk('tEXt', text)));
    const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0); const result = new Uint8Array(total); let cursor = 0;
    chunks.forEach(chunk => { result.set(chunk, cursor); cursor += chunk.length; }); return result;
  };
  const downloadPng = async (cardPayload: ReturnType<typeof cardForExport>, filename: string) => {
    if (!pngBaseName) { notify('请先选择 PNG 底图，再导出 PNG 角色卡'); pngRef.current?.click(); return; }
    const file = (pngRef.current?.files ?? [])[0]; if (!file) { notify('请重新选择 PNG 底图'); return; }
    try { const bytes = new Uint8Array(await file.arrayBuffer()); const result = embedCharaInPng(bytes, JSON.stringify(cardPayload)); const url = URL.createObjectURL(new Blob([result], { type: 'image/png' })); const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url); notify('PNG 角色卡已封装'); }
    catch (error) { notify(error instanceof Error ? `PNG 封装失败：${error.message}` : 'PNG 封装失败'); }
  };
  const extractCardFromPng = (bytes: Uint8Array) => {
    const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    if (bytes.length < 8 || !signature.every((value, index) => bytes[index] === value)) throw new Error('不是有效 PNG');
    const found: Record<string, string> = {}; let offset = 8;
    while (offset + 12 <= bytes.length) {
      const length = new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getUint32(0); const end = offset + 12 + length; if (end > bytes.length) throw new Error('PNG 块长度无效');
      const type = new TextDecoder().decode(bytes.slice(offset + 4, offset + 8)); const data = bytes.slice(offset + 8, offset + 8 + length);
      if (type === 'tEXt') { const separator = data.indexOf(0); if (separator > 0) { const keyword = new TextDecoder().decode(data.slice(0, separator)); if (keyword === 'chara' || keyword === 'ccv3') found[keyword] = new TextDecoder().decode(data.slice(separator + 1)); } }
      offset = end;
    }
    const encoded = found.ccv3 || found.chara; if (!encoded) throw new Error('PNG 中没有找到 chara/ccv3 角色卡数据');
    const binary = atob(encoded); const payload = new Uint8Array(binary.length); for (let index = 0; index < binary.length; index += 1) payload[index] = binary.charCodeAt(index);
    return JSON.parse(new TextDecoder().decode(payload));
  };
  const buildCard = () => cardForExport(activeDraft);
  const buildSwipeHelperScript = () => `(function () {
  const hostWin = (() => { try { return window.top || window; } catch { try { return window.parent || window; } catch { return window; } } })();
  const currentWin = window;
  const getContextFrom = (win) => { try { return win?.SillyTavern?.getContext?.() || null; } catch { return null; } };
  const getContext = () => getContextFrom(hostWin) || getContextFrom(currentWin);
  const notify = (kind, message, title) => {
    try {
      const toastr = hostWin.toastr;
      if (typeof toastr?.[kind] === 'function') { toastr[kind](message, title); return; }
    } catch { /* cross-origin WindowProxy or missing toastr */ }
    console[kind === 'error' ? 'error' : 'warn']('[开场白跳转] ' + message);
  };
  let swipeBusy = false;
  const jumpToSwipe = async function (index) {
    if (!Number.isInteger(index) || index < 1) return;
    console.log('[开场白跳转] 捕获到点击，跳转到 swipe ' + index);
    const context = getContext();
    const chat = Array.isArray(context?.chat) ? context.chat : [];
    const messageIndex = chat.findIndex((message, messagePosition) => messagePosition > 0 && !message?.is_user);
    const firstRoleMessage = messageIndex >= 0 ? chat[messageIndex] : undefined;
    if (!context || !firstRoleMessage || !Array.isArray(firstRoleMessage.swipes) || firstRoleMessage.swipes.length <= index) {
      notify('warning', '对应开场白 swipe 不存在，请确认首条消息已包含该开场白。', '跳转失败');
      return;
    }
    if (context.groupId && firstRoleMessage.is_user) {
      notify('warning', '群聊当前首条消息不是角色回复，未执行开场白跳转。', '跳转失败');
      return;
    }
    if (swipeBusy) {
      notify('warning', '上一次 swipe 切换仍在处理中，请稍候。', '请稍候');
      return;
    }
    swipeBusy = true;
    if (typeof context.swipe?.to !== 'function' && (typeof context.saveChat !== 'function' || typeof context.reloadCurrentChat !== 'function')) {
      notify('error', '当前酒馆助手没有提供 saveChat 或 reloadCurrentChat，未执行跳转。', '跳转失败');
      swipeBusy = false;
      return;
    }
    try {
      if (typeof context.swipe?.to === 'function') {
        await context.swipe.to(index);
        console.log('[开场白跳转] 已通过公开 swipe 接口切换到 ' + index);
      } else {
        firstRoleMessage.swipe_id = index;
        firstRoleMessage.mes = firstRoleMessage.swipes[index];
        await context.saveChat();
        await context.reloadCurrentChat();
        console.log('[开场白跳转] 已通过兼容回退保存并重新加载 swipe ' + index);
      }
    } catch (error) {
      console.error('[开场白跳转] 切换失败', error);
      notify('error', '保存或重新加载聊天失败。', '跳转失败');
    } finally {
      swipeBusy = false;
    }
  };
  const handleSwipeClick = function (event) {
    const target = event.target;
    if (!target || typeof target.closest !== 'function') return;
    const button = target.closest('[data-swipe]');
    if (!button) return;
    const index = Number(button.getAttribute('data-swipe'));
    if (!Number.isInteger(index) || index < 1) return;
    event.preventDefault();
    event.stopPropagation();
    void jumpToSwipe(index);
  };
  const officialButtonNames = ${JSON.stringify(activeGreetings.map((_, index) => `开场白 ${String(index + 1).padStart(2, '0')}`))};
  const bindOfficialButtons = () => {
    try {
      const getButtonEventFn = typeof hostWin.getButtonEvent === 'function' ? hostWin.getButtonEvent.bind(hostWin) : (typeof getButtonEvent === 'function' ? getButtonEvent : null);
      const eventOnFn = typeof hostWin.eventOn === 'function' ? hostWin.eventOn.bind(hostWin) : (typeof eventOn === 'function' ? eventOn : null);
      if (!getButtonEventFn || !eventOnFn) return;
      officialButtonNames.forEach((name, index) => eventOnFn(getButtonEventFn(name), () => { void jumpToSwipe(index + 1); }));
      console.log('[开场白跳转] Tavern Helper 官方按钮事件已绑定');
    } catch (error) { console.warn('[开场白跳转] 官方按钮事件不可用', error); }
  };
  const bindToDocument = (doc) => {
    if (!doc || typeof doc.addEventListener !== 'function') return;
    let previousListener = null;
    try { previousListener = doc.__atelierSwipeListenerHandler; } catch { /* inaccessible document */ }
    if (typeof previousListener === 'function') doc.removeEventListener('click', previousListener, true);
    try { doc.__atelierSwipeListenerHandler = handleSwipeClick; } catch { /* listener can still be bound */ }
    doc.addEventListener('click', handleSwipeClick, true);
    console.log('[开场白跳转] 监听器已绑定至 Document');
  };
  bindToDocument(currentWin.document);
  try { bindToDocument(hostWin.document); } catch { /* cross-origin WindowProxy */ }
  bindOfficialButtons();
})();
`;
  const buildTavernHelperScript = (content: string) => ({
    type: 'script', enabled: true, name: `${card.data.name} · 开场白跳转`, id: crypto.randomUUID(), content,
    info: '由角色卡工坊生成：点击介绍页中的 data-swipe 按钮切换首条消息。',
    button: { enabled: true, buttons: activeGreetings.map((greeting, index) => ({ name: `开场白 ${String(index + 1).padStart(2, '0')}`, visible: true, description: greeting.title })) }, data: {}, export_with: { data: true, button: true },
  });
  const buildRegexPayload = (target: 'opening' | 'status') => {
    const findRegex = target === 'opening' ? regexFind : statusRegexFind;
    const replaceString = target === 'opening' ? regexReplace.replace(/\{\{buttons\}\}/gi, `<div class="opening-list">${openingButtons}</div>`) : statusRegexReplace.replace(/\{\{buttons\}\}/gi, '');
    const trimStrings = (target === 'opening' ? regexTrim : statusRegexTrim).split(/\r?\n/).filter(value => value.length > 0);
    const placement = target === 'opening' ? regexPlacement : statusRegexPlacement;
    const extras = regexImportedExtras[target];
    const legacyPlacement = Array.isArray(extras[REGEX_LEGACY_PLACEMENT_KEY])
      ? extras[REGEX_LEGACY_PLACEMENT_KEY].filter((value): value is number => typeof value === 'number' && Number.isInteger(value))
      : [];
    const scriptName = regexScriptNames[target] ?? `${card.data.name} · ${target === 'opening' ? '开场白导航' : '状态栏美化'}`;
    return { ...extras, id: regexEditingIds[target] ?? crypto.randomUUID(), scriptName, [REGEX_EDITOR_TARGET_KEY]: target, findRegex, replaceString, trimStrings, placement: [...new Set([...placement, ...legacyPlacement])], ...regexOptions[target] };
  };
  const saveRegexToCharacter = () => {
    if (!activeRegexPlacement.length) { notify('至少选择一个正则作用范围'); return; }
    const payload = buildRegexPayload(regexTarget);
    updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, extensions: { ...draft.card.data.extensions, regex_scripts: [...scopedRegexScripts.filter(item => !regexScriptsShareIdentity(item, payload) && !(regexTargetMarker(item) === regexTarget && item.scriptName === payload.scriptName)), payload] } } } }));
    setRegexEditingIds(currentIds => ({ ...currentIds, [regexTarget]: typeof payload.id === 'string' || typeof payload.id === 'number' ? payload.id : null }));
    notify('正则已保存到当前角色卡');
  };
  const removeRegexFromCharacter = () => {
    const payload = buildRegexPayload(regexTarget);
    const name = String(payload.scriptName);
    void askConfirmation({ title: '移除角色专属正则', message: `确定移除角色专属正则「${name}」吗？`, confirmLabel: '移除规则', danger: true }).then(confirmed => {
      if (!confirmed) return;
      updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, extensions: { ...draft.card.data.extensions, regex_scripts: scopedRegexScripts.filter(item => !regexScriptsShareIdentity(item, payload) && !(regexTargetMarker(item) === regexTarget && item.scriptName === payload.scriptName)) } } } }));
      setRegexEditingIds(currentIds => ({ ...currentIds, [regexTarget]: null }));
      setRegexScriptNames(currentNames => ({ ...currentNames, [regexTarget]: null }));
      notify('已从当前角色卡移除该正则');
    });
  };
  const selectRegexScript = (script: RegexScriptRecord) => {
    const target = regexTargetMarker(script) ?? regexTarget;
    setRegexTarget(target);
    loadRegexScript(target, script);
  };
  const removeScopedRegex = (script: RegexScriptRecord) => {
    const name = String(script.scriptName ?? '未命名规则');
    void askConfirmation({ title: '移除角色专属正则', message: `确定移除角色专属正则「${name}」吗？`, confirmLabel: '移除规则', danger: true }).then(confirmed => {
      if (!confirmed) return;
      updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, extensions: { ...draft.card.data.extensions, regex_scripts: scopedRegexScripts.filter(item => item !== script && !regexScriptsShareIdentity(item, script)) } } } }));
      notify('已移除角色专属正则');
    });
  };
  const exportFiles = async () => {
    if (regexTarget !== 'opening') { setRegexTarget('opening'); setRegexWorkbenchOpen(true); notify('联动包导出使用介绍页规则；请先检查介绍页开场按钮规则'); return; }
    if (!activeGreetings.length) { notify('请先添加至少一条已启用的额外开场白，再导出跳转包'); return; }
    if (greetings.slice(1).some(greeting => !greeting.active) && !await askConfirmation({ title: '确认导出停用项', message: '部分额外开场白已停用。停用项不会写入 alternate_greetings，也不会生成 data-swipe。仍要继续导出吗？', confirmLabel: '继续导出' })) return;
    if (regexPreview.error) { notify(`无法导出：${regexPreview.error}`); setRegexWorkbenchOpen(true); return; }
    if (!regexPreview.matchCount) { notify('介绍页没有匹配 Find Regex；请检查正则规则'); setRegexWorkbenchOpen(true); return; }
    if (!regexPreview.sequential) { notify('data-swipe 缺失或编号不连续；请在正则工作台检查 Replace With'); setRegexWorkbenchOpen(true); return; }
    if (!regexPlacement.length) { notify('至少选择一个正则作用范围'); setRegexWorkbenchOpen(true); return; }
    if (regexPreview.filtered && !await askConfirmation({ title: '确认导出原始 HTML', message: '预览过滤掉了脚本、危险元素或内联事件，但导出文件仍会保留原始 HTML。确定继续导出吗？', confirmLabel: '继续导出' })) return;
    const slug = card.data.name.replace(/[^\w\u4e00-\u9fff-]+/g, '-') || 'character-card';
    const script = buildSwipeHelperScript();
    const regex = buildRegexPayload('opening');
    const exportedCard = buildCard();
    const existingTavernHelper = exportedCard.data.extensions.tavern_helper;
    const helperStore = existingTavernHelper && typeof existingTavernHelper === 'object' && !Array.isArray(existingTavernHelper) ? existingTavernHelper as Record<string, JsonValue> : {};
    const existingScripts = Array.isArray(helperStore.scripts) ? helperStore.scripts : [];
    const existingRegexScripts = Array.isArray(exportedCard.data.extensions.regex_scripts) ? exportedCard.data.extensions.regex_scripts : [];
    const cardWithHelper = { ...exportedCard, data: { ...exportedCard.data, extensions: { ...exportedCard.data.extensions, tavern_helper: { ...helperStore, scripts: [...existingScripts.filter(item => !(item && typeof item === 'object' && 'name' in item && item.name === `${card.data.name} · 开场白跳转`)), buildTavernHelperScript(script)] }, regex_scripts: [...existingRegexScripts.filter(item => !(item && typeof item === 'object' && 'scriptName' in item && item.scriptName === regex.scriptName)), regex] } } };
    download(`${slug}.json`, JSON.stringify(cardWithHelper, null, 2));
    download(`${slug}-regex.json`, JSON.stringify(regex, null, 2));

    download(`${slug}-tavern-helper.js`, script, 'text/javascript');
    await downloadPng(cardWithHelper, `${slug}.png`);
    notify('已导出角色卡（内置正则与酒馆助手脚本）及独立脚本文件');
  };
  const exportCurrentRegex = () => {
    if (regexPreview.error) { notify(`无法导出：${regexPreview.error}`); return; }
    const slug = card.data.name.replace(/[^\w\u4e00-\u9fff-]+/g, '-') || 'character-card';
    const regex = buildRegexPayload(regexTarget);
    download(`${slug}-${regexTarget === 'opening' ? 'opening' : 'status'}-regex.json`, JSON.stringify(regex, null, 2));
    notify(`已导出${regexTarget === 'opening' ? '开场白' : '状态栏'}正则规则`);
  };
  const importRegex = async (file?: File) => {
    if (!file) return;
    try {
      const parsed: unknown = JSON.parse(await file.text());
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('只支持单个 SillyTavern Regex JSON 对象');
      const source = parsed as Record<string, unknown>;
      if (typeof source.findRegex !== 'string' || (source.replaceString !== undefined && typeof source.replaceString !== 'string') || (source.replace_file !== undefined && typeof source.replace_file !== 'string') || (!Array.isArray(source.trimStrings) || !source.trimStrings.every(item => typeof item === 'string')) || !Array.isArray(source.placement) || !source.placement.every(item => Number.isInteger(item))) throw new Error('缺少 SillyTavern Regex 必需字段；作用范围必须是整数数组');
      const target = source[REGEX_EDITOR_TARGET_KEY] === 'opening' || source[REGEX_EDITOR_TARGET_KEY] === 'status' ? source[REGEX_EDITOR_TARGET_KEY] : regexTarget;
      const extras = getRegexExtras(source as RegexScriptRecord);
      const legacyPlacement = source.placement.filter((value): value is number => !VALID_REGEX_PLACEMENTS.includes(value));
      if (legacyPlacement.length) extras[REGEX_LEGACY_PLACEMENT_KEY] = legacyPlacement;
      setRegexImportedExtras(currentExtras => ({ ...currentExtras, [target]: extras }));
      const importedId = typeof source.id === 'string' && source.id.trim() ? source.id : crypto.randomUUID();
      setRegexEditingIds(currentIds => ({ ...currentIds, [target]: importedId }));
      setRegexScriptNames(currentNames => ({ ...currentNames, [target]: typeof source.scriptName === 'string' && source.scriptName ? source.scriptName : null }));
      setRegexOptions(currentOptions => ({ ...currentOptions, [target]: normalizeRegexOptions(source, DEFAULT_REGEX_OPTIONS[target]) }));
      setRegexTarget(target);
      const placement = normalizeRegexPlacement(source.placement);
      const replaceString = typeof source.replaceString === 'string' ? source.replaceString : '';
      if (target === 'status') { setStatusRegexFind(source.findRegex); setStatusRegexReplace(replaceString); setStatusRegexTrim(source.trimStrings.join('\n')); setStatusRegexPlacement(placement.length ? placement : [2]); }
      else { setRegexFind(source.findRegex); setRegexReplace(replaceString); setRegexTrim(source.trimStrings.join('\n')); setRegexPlacement(placement.length ? placement : [2]); }
      notify(`已导入到当前${target === 'status' ? '状态栏' : '介绍页'}正则编辑器${legacyPlacement.length ? '；旧版作用范围已标记并按当前引擎范围预览' : ''}`);
    } catch (error) { notify(error instanceof Error ? `正则导入失败：${error.message}` : '正则导入失败：文件格式不正确'); }
    if (regexFileRef.current) regexFileRef.current.value = '';
  };
  const importCard = async (file?: File) => {
    if (!file) return;
    try {
      const source = file.type === 'image/png' || file.name.toLowerCase().endsWith('.png') ? extractCardFromPng(new Uint8Array(await file.arrayBuffer())) : JSON.parse(await file.text());
      const imported = draftFromCard(normalizeCharacterCard(source));
      setWorkspace(currentWorkspace => ({ activeId: imported.id, characters: [...currentWorkspace.characters, imported] }));
      setSelected('intro'); notify(`已导入${imported.card.spec === 'chara_card_v3' ? ' V3' : ''}角色「${imported.card.data.name}」；V3 专属字段会随导出保留`);
    } catch (error) { notify(error instanceof Error ? `导入失败：${error.message}` : '导入失败：请确认这是有效的角色卡 JSON/PNG'); }
  };

  return <div className="app-shell card-page-shell">
    <div className="glow glow-a"/><div className="glow glow-b"/><div className="grain"/>
    <header className="topbar card-topbar">
      <div className="brand"><button className="brand-mark back-mark" onClick={() => { window.location.hash = ''; }} aria-label="返回预设编辑器"><ArrowLeft size={18}/></button><div><div className="brand-name">CARD ATELIER <span>✳</span></div><div className="brand-sub">角色卡工坊 <i>·</i> {card.data.name}</div></div></div>
      <div className="top-actions"><span className="workspace-badge"><span className="status-orb"/> 草稿自动保存</span><button className="icon-button onboarding-help" aria-label="打开新手引导" title="新手引导" onClick={() => { setTourStep(0); setSection('basic'); setTourOpen(true); }}>?</button><button className="button subtle" onClick={() => fileRef.current?.click()}><FileUp size={16}/> 导入角色卡</button><button className="button subtle" onClick={() => pngRef.current?.click()}><FileUp size={16}/> 选择 PNG 底图</button><button className="button primary" onClick={exportFiles}><FileDown size={16}/> 导出联动包</button><input ref={fileRef} type="file" accept="application/json,.json,image/png,.png" hidden onChange={event => importCard(event.target.files?.[0])}/><input ref={pngRef} type="file" accept="image/png" hidden onChange={event => setPngBaseName(event.target.files?.[0]?.name ?? '')}/></div>
    </header>
    <div className="berry-decoration card-decoration" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}xray-berry.svg`} alt=""/><span>CHARACTER / GREETINGS / LINK</span></div>
    <main className={`card-workspace ${section === 'scripts' ? 'script-card-workspace' : ''}`}>
      <aside className="panel card-sidebar">
        <div className="card-profile"><div className="avatar-orb"><Sparkles size={23}/></div><div><span className="eyebrow">CHARACTER CARD</span><h1>{card.data.name}</h1><p>{card.data.scenario || '还没有填写场景'}</p></div></div>
        <div className="card-nav-label character-library-label"><span>角色草稿</span><div><button className="icon-button" onClick={duplicateCharacter} title="复制当前角色" aria-label="复制当前角色"><FileText size={15}/></button><button className="icon-button add" onClick={createCharacter} title="新建角色" aria-label="新建角色"><Plus size={16}/></button></div></div>
        <div className="character-list">{workspace.characters.map(character => <button key={character.id} className={`character-row ${character.id === activeDraft.id ? 'active' : ''}`} onClick={() => { setWorkspace(currentWorkspace => ({ ...currentWorkspace, activeId: character.id })); setSelected('intro'); }}><span className="character-dot"/><span>{character.card.data.name || '未命名角色'}</span><small>{character.greetings.length - 1} 开场</small></button>)}</div>
        <div className="card-nav-label">编辑模块</div>
        <button className={`card-nav ${section === 'basic' ? 'active' : ''}`} onClick={() => setSection('basic')}><span className="nav-icon"><FileText size={16}/></span> 基本信息 <small>{card.spec === 'chara_card_v3' ? 'V3' : 'V2'}</small></button>
        <button className={`card-nav ${section === 'greetings' ? 'active' : ''}`} onClick={() => setSection('greetings')}><span className="nav-icon"><Sparkles size={16}/></span> 开场白 <small>{alternateCount}</small></button>
        <button className={`card-nav ${section === 'advanced' ? 'active' : ''}`} title="角色级提示词覆盖、示例对话与作者备注" onClick={() => setSection('advanced')}><span className="nav-icon"><Settings2 size={16}/></span> 高级定义 <small>说明</small></button>
        <button className={`card-nav ${section === 'book' ? 'active' : ''}`} onClick={() => { setSection('book'); setSelectedEntry(0); }}><span className="nav-icon"><BookOpen size={16}/></span> 角色书 <small>{book?.entries.length ?? 0}</small></button>
        <button className={`card-nav ${section === 'scripts' ? 'active' : ''}`} onClick={() => setSection('scripts')}><span className="nav-icon"><Code2 size={16}/></span> 酒馆助手脚本 <small>{scriptCount(characterScripts)}</small></button>
        <button className="card-nav delete-character" onClick={deleteCharacter}><span className="nav-icon"><Trash2 size={16}/></span> 删除当前角色</button>
        <div className="sidebar-spacer"/>
        <div className="export-check"><span className="eyebrow">EXPORT READINESS</span><div><Check size={15}/> 角色卡字段完整</div><div><Check size={15}/> {alternateCount} 条开场白已绑定</div><div><Check size={15}/> {scriptCount(characterScripts)} 个 Tavern Helper 脚本随卡导出</div><div className={pngBaseName ? '' : 'muted-check'}>{pngBaseName ? <><Check size={15}/> PNG 底图：{pngBaseName}</> : '○ 选择 PNG 底图后可封装角色卡'}</div><div><Check size={15}/> {scopedRegexScripts.length} 条角色专属正则已保存</div></div>
      </aside>

      <section className={`panel card-editor-panel ${section === 'book' ? 'book-editor-panel' : ''} ${section === 'scripts' ? 'script-editor-shell' : ''}`}>
        <div className="card-editor-heading"><div><span className="eyebrow">{section === 'scripts' ? 'TAVERN HELPER / CHARACTER CARD' : `CARD DEFINITION / ${card.spec === 'chara_card_v3' ? 'V3' : 'V2'}`}</span><h2>{section === 'basic' ? '角色卡信息' : section === 'greetings' ? '开场白浏览器' : section === 'advanced' ? '高级定义' : section === 'scripts' ? '酒馆助手脚本' : '角色书设置'}</h2><p>{section === 'basic' ? `这些内容会随 ${card.spec === 'chara_card_v3' ? 'V3' : 'V2'} 角色卡一起进入 SillyTavern。` : section === 'greetings' ? '介绍页固定对应 first_mes；其余卡片按顺序写入 alternate_greetings。' : section === 'advanced' ? '悬停字段名称可查看用途。V3 专属字段会原样保留；提示词覆盖是否生效也取决于 SillyTavern 的偏好设置。' : section === 'scripts' ? '只编辑当前角色卡内的酒馆助手脚本；保存后会随角色卡导出，并按官方 iframe 运行模型进行静态兼容性核对。' : '角色书随角色卡导出；条目和扩展数据会保留在 character_book 中。'}</p></div><div className="definition-chip"><span className="status-orb"/> 已同步</div></div>
        {section === 'basic' ? <div className="card-fields">
           <label className="field-wide">角色名 <span className="field-key">name</span><input value={card.data.name} onChange={event => updateCard('name', event.target.value)}/></label>{card.spec === 'chara_card_v3' && <><label className="field-wide">酒馆内称呼 <span className="field-key">nickname</span><FieldHint field="nickname" description="V3 中用于提示词里的角色称呼；留空时 SillyTavern 回退到 name。"/><input value={card.data.nickname ?? ''} onChange={event => updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, nickname: event.target.value } } }))} placeholder="留空时使用角色名"/></label><label className="field-wide">来源链接 <span className="field-key">source</span><FieldHint field="source" description="V3 的来源字符串数组；只记录来源，不会自动下载或上传外部资源。"/><input value={(card.data.source ?? []).join(', ')} onChange={event => updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, source: parseStringList(event.target.value) } } }))} placeholder="多个来源用逗号分隔"/></label></>}
          <label>创建者 <span className="field-key">creator</span><input value={card.data.creator} onChange={event => updateCard('creator', event.target.value)}/></label><label>角色版本 <span className="field-key">character_version</span><input value={card.data.character_version} onChange={event => updateCard('character_version', event.target.value)}/></label>
          <label className="field-wide">标签 <span className="field-key">tags</span><div className="tag-input" role="list" aria-label="角色标签">{card.data.tags.map((tag, index) => <span className="tag-chip" key={`${tag}-${index}`} role="listitem">{editingTagIndex === index ? <input className="tag-edit-input" autoFocus value={editingTagValue} aria-label={`编辑标签 ${tag}`} onChange={event => setEditingTagValue(event.target.value)} onBlur={() => commitTagEdit(index, editingTagValue)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commitTagEdit(index, editingTagValue); } if (event.key === 'Escape') setEditingTagIndex(null); }}/> : <button type="button" className="tag-edit-button" onClick={() => { setEditingTagIndex(index); setEditingTagValue(tag); }} title="点击编辑标签">#{tag}</button>}<button type="button" className="tag-remove-button" aria-label={`删除标签 ${tag}`} title="删除标签" onClick={() => removeTag(index)}><X size={12}/></button></span>)}<input aria-label="添加标签" placeholder="输入标签后回车" onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); if (addTag(event.currentTarget.value)) event.currentTarget.value = ''; } }}/></div><small>点击标签文字可重命名；重复标签不会再次添加。</small></label>
          <label className="field-wide"><span className="field-caption description-field-heading"><span>角色描述 <span className="field-key">description</span></span><button type="button" className="field-expand-button" onClick={() => setDescriptionExpanded(true)}><Maximize2 size={13}/> 沉浸式编辑</button></span><textarea value={card.data.description} onChange={event => updateCard('description', event.target.value)} placeholder="描述角色的外观、背景、行为和表达方式。"/></label>
          <label className="field-half">性格 <span className="field-key">personality</span><textarea value={card.data.personality} onChange={event => updateCard('personality', event.target.value)}/></label>
          <label className="field-half">场景 <span className="field-key">scenario</span><textarea value={card.data.scenario} onChange={event => updateCard('scenario', event.target.value)}/></label>
        </div> : section === 'greetings' ? <div className="greeting-stage" onTouchStart={handleGreetingTouchStart} onTouchMove={handleGreetingTouchMove} onTouchEnd={handleGreetingTouchEnd}>
          <div className="greeting-stage-toolbar"><div><span className="eyebrow">SWIPE BROWSER</span><h3>{current.id === 'intro' ? '介绍页 / 选择开场' : current.title || '未命名开场白'}</h3></div><span className="greeting-position">{Math.max(0, greetings.findIndex(item => item.id === current.id)) + 1} / {greetings.length}</span></div>
          <div key={current.id} className={`greeting-card ${greetingTransitionDirection === 'next' ? 'slide-next' : 'slide-previous'} ${greetingDragOffset ? 'is-dragging' : ''}`} style={greetingDragOffset ? { transform: `translateX(${greetingDragOffset}px)` } : undefined} role="group" aria-label="当前开场白编辑卡片">
            <div className="greeting-card-meta"><span className="greeting-card-kind">{current.id === 'intro' ? 'INTRODUCTION PAGE' : 'ALTERNATE GREETING'}</span><span className="field-key">{current.id === 'intro' ? 'first_mes' : `alternate_greetings[${Math.max(0, greetings.findIndex(item => item.id === current.id) - 1)}]`}</span></div>
            {current.id === 'intro' ? <input className="greeting-title-input" value={current.title} onChange={event => updateGreeting('title', event.target.value)} aria-label="介绍页标题"/> : <input className="greeting-title-input" value={current.title} onChange={event => updateGreeting('title', event.target.value)} aria-label="开场白标题"/>}
    {currentGreetingRenderEnabled ? <div className="greeting-render-preview-wrap"><div className="greeting-render-preview" role="region" aria-label="开场白渲染预览" dangerouslySetInnerHTML={{ __html: greetingRegexPreview.html }}/><small className={`greeting-render-status ${greetingRegexPreview.error || !greetingRegexPreview.matchCount ? 'error' : ''}`}>{greetingRegexPreview.error || (greetingRegexPreview.matchCount ? `已按开场白规则与状态栏规则匹配 ${greetingRegexPreview.matchCount} 次，并应用 Replace With。` : '未匹配：当前正文显示原文。请检查状态栏规则的 Find Regex、作用范围是否包含 AI Response。')}</small></div> : <textarea className="greeting-content-input greeting-stage-content" value={current.content} onChange={event => updateGreeting('content', event.target.value)} aria-label="开场白正文"/>}
            <div className="greeting-card-actions"><span className="muted">{currentGreetingRenderEnabled ? '已按当前开场白规则 + 状态栏规则渲染；点击“编辑源码”返回文字编辑。' : current.id === 'intro' ? '介绍页不会占用 alternate_greetings 序号。' : `导出序号：Swipe ${Math.max(1, greetings.findIndex(item => item.id === current.id))}`}</span><div className="opening-actions"><button className="button subtle insert-greeting-button" onClick={() => insertGreetingAfter(greetings.findIndex(item => item.id === current.id))}><Plus size={13}/> {current.id === 'intro' ? '新增开场白' : '在此后新增'}</button><button className={`button subtle greeting-render-toggle ${currentGreetingRenderEnabled ? 'active' : ''}`} onClick={() => { setRegexTarget('opening'); setGreetingRenderEnabled(value => ({ ...value, [current.id]: !value[current.id] })); }}><Sparkles size={13}/> {currentGreetingRenderEnabled ? '编辑源码' : '开启渲染'}</button>{current.id === 'intro' ? <><button className="icon-button" title="放大编辑与预览" aria-label="放大编辑与预览" onClick={() => setIntroExpanded(true)}><Maximize2 size={15}/></button><button className="button subtle opening-workbench-button" onClick={() => setRegexWorkbenchOpen(true)}><WandSparkles size={14}/> 正则工作台</button></> : <><button className="icon-button" title="沉浸式编辑" aria-label="打开当前开场白沉浸式编辑" onClick={() => setIntroExpanded(true)}><Maximize2 size={15}/></button><button className="icon-button" title="上移" aria-label="上移开场白" disabled={greetings.findIndex(item => item.id === current.id) <= 1} onClick={() => moveGreeting(-1)}><ArrowUp size={15}/></button><button className="icon-button" title="下移" aria-label="下移开场白" disabled={greetings.findIndex(item => item.id === current.id) >= greetings.length - 1} onClick={() => moveGreeting(1)}><ArrowDown size={15}/></button><button className="icon-button remove-opening" title="删除开场白" aria-label="删除开场白" onClick={deleteGreeting}><Trash2 size={15}/></button></>}</div></div>
          </div>
          <div className="greeting-pager" aria-label="开场白分页"><button className="icon-button" type="button" aria-label="上一条开场白" onClick={() => navigateGreeting(-1)} disabled={greetings.findIndex(item => item.id === current.id) <= 0}><ArrowLeft size={16}/></button>{greetings.map((greeting, index) => <button draggable={index > 0} onDragStart={() => index > 0 && setDraggingGreetingId(greeting.id)} onDragOver={event => { if (draggingGreetingId && index > 0) event.preventDefault(); }} onDrop={() => draggingGreetingId && reorderGreeting(draggingGreetingId, index)} onDragEnd={() => setDraggingGreetingId(null)} type="button" key={greeting.id} className={`greeting-page-button ${greeting.id === current.id ? 'active' : ''} ${draggingGreetingId === greeting.id ? 'dragging' : ''}`} aria-label={`跳转到${index === 0 ? '介绍页' : `第 ${index} 条开场白`}`} aria-current={greeting.id === current.id ? 'page' : undefined} onClick={() => { const currentIndex = greetings.findIndex(item => item.id === current.id); setGreetingTransitionDirection(index >= currentIndex ? 'next' : 'previous'); setGreetingDragOffset(0); setSelected(greeting.id); }}>{String(index).padStart(2, '0')}</button>)}<button className="icon-button" type="button" aria-label="下一条开场白" onClick={() => navigateGreeting(1)} disabled={greetings.findIndex(item => item.id === current.id) >= greetings.length - 1}><ChevronRight size={16}/></button></div>
          <p className="greeting-swipe-hint">可左右滑动切换，也可以使用分页按钮或键盘焦点操作。</p>
        </div> : section === 'advanced' ? <div className="card-fields advanced-fields">
          <div className="field-group-title field-wide"><strong>提示词覆盖</strong><span>只有在酒馆启用对应角色偏好时生效；{'{{original}}'} 可保留全局提示词。</span></div>
          <label className="field-wide"><span className="field-caption">主提示词 <FieldHint field="system_prompt" description="角色级主提示词覆盖。启用 Prefer Character Prompt 后，酒馆会优先使用此字段；留空时回退到全局主提示词。插入 {{original}} 可在当前位置保留全局主提示词。"/></span><textarea value={card.data.system_prompt} onChange={event => updateCard('system_prompt', event.target.value)} placeholder="留空时使用酒馆全局主提示词。可插入 {{original}}。"/></label>
          <label className="field-wide"><span className="field-caption">历史后指令 <FieldHint field="post_history_instructions" description="角色级历史后指令覆盖。启用 Prefer Character Instructions 后，酒馆会优先使用此字段；留空时回退到全局后置指令。插入 {{original}} 可在当前位置保留全局指令。"/></span><textarea value={card.data.post_history_instructions} onChange={event => updateCard('post_history_instructions', event.target.value)} placeholder="留空时使用酒馆全局后置指令。可插入 {{original}}。"/></label>
          <div className="field-group-title field-wide"><strong>作者信息</strong><span>供使用者查看，不作为角色提示词。</span></div>
          <label className="field-wide"><span className="field-caption">创建者备注 <FieldHint field="creator_notes" description="写给角色卡使用者看的说明，不参与提示词构建。SillyTavern 的创建者备注区域支持 Markdown 和 HTML。"/></span><textarea value={card.data.creator_notes} onChange={event => updateCard('creator_notes', event.target.value)} placeholder="写给下载或使用这张卡的人。"/></label>
           <label className="field-wide"><span className="field-caption">示例对话 <FieldHint field="mes_example" description="展示角色的说话方式。多组示例用 <START> 分隔；酒馆会在上下文有空间时加入示例。"/></span><textarea value={card.data.mes_example} onChange={event => updateCard('mes_example', event.target.value)} placeholder="使用 <START> 分隔示例对话。"/></label>
           {card.spec === 'chara_card_v3' && <><div className="field-group-title field-wide"><strong>V3 扩展字段</strong><span>这些字段会进入 ccv3；V2 回退块会自动移除 V3 专属字段。</span></div><label className="field-wide"><span className="field-caption">群聊专属开场白 <FieldHint field="group_only_greetings" description="只在群聊场景可用的 V3 开场白数组；每段用单独的分隔线编辑。"/></span><textarea value={(card.data.group_only_greetings ?? []).join('\n\n---\n\n')} onChange={event => updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, group_only_greetings: event.target.value.split(/\n\s*---\s*\n/).map(item => item.trim()).filter(Boolean) } } }))} placeholder="每段群聊开场白之间使用 --- 分隔。"/></label><label className="field-wide"><span className="field-caption">多语言创建者备注 <FieldHint field="creator_notes_multilingual" description="V3 的语言代码到创建者备注映射，例如 {&quot;zh-CN&quot;:&quot;中文说明&quot;,&quot;en&quot;:&quot;English notes&quot;}。"/></span><textarea className="json-field" spellCheck={false} value={v3NotesText} onChange={event => setV3NotesText(event.target.value)} onBlur={saveV3Notes}/></label><label className="field-wide"><span className="field-caption">V3 资产引用 <FieldHint field="assets" description="保留 V3 的资产描述和 URI；当前工作台不上传或内嵌二进制资源，只保证 JSON/PNG 元数据不丢失。"/></span><textarea className="json-field" spellCheck={false} value={v3AssetsText} onChange={event => setV3AssetsText(event.target.value)} onBlur={saveV3Assets}/></label>{extensionError && <p className="extension-error field-wide" role="status">{extensionError}</p>}</>}
        </div> : section === 'scripts' ? <TavernHelperScriptPanel scripts={characterScripts} onChange={updateCharacterScripts}/> : <>
          {!book && <div className="book-empty"><span>这张角色卡还没有嵌入角色书。</span><button className="button primary" onClick={ensureBook}>创建角色书</button></div>}
          {book && <div className="card-fields book-fields">
            <label className="field-wide">角色书名称 <span className="field-key">name</span><input value={book.name ?? ''} onChange={event => updateBook(current => ({ ...current, name: event.target.value }))}/></label>
            <label className="field-wide">描述 <span className="field-key">description</span><textarea value={book.description ?? ''} onChange={event => updateBook(current => ({ ...current, description: event.target.value }))}/></label>
            <label>扫描深度 <span className="field-key">scan_depth</span><input type="number" min="0" value={book.scan_depth ?? ''} onChange={event => updateBook(current => ({ ...current, scan_depth: numberValue(event.target.value) }))}/><small>卡内嵌旧字段；当前 SillyTavern 导入后以全局 World Info 扫描深度为准。</small></label>
            <label>Token 预算 <span className="field-key">token_budget</span><input type="number" min="0" value={book.token_budget ?? ''} onChange={event => updateBook(current => ({ ...current, token_budget: numberValue(event.target.value) }))}/><small>编辑预览使用近似预算；当前 SillyTavern 使用全局预算和模型 tokenizer。</small></label>
            <label className="field-toggle"><input type="checkbox" checked={book.recursive_scanning ?? false} onChange={event => updateBook(current => ({ ...current, recursive_scanning: event.target.checked }))}/><span className="field-toggle-copy">递归扫描</span><span className="field-key">recursive_scanning</span><small>卡内嵌旧字段；当前运行时由全局 Recursive Scan 控制。</small></label>
            <label className="field-wide">角色书扩展 <span className="field-key">extensions</span><textarea className="json-field" spellCheck={false} value={bookExtensionsText} onChange={event => setBookExtensions(event.target.value)} onBlur={saveBookExtensions}/></label>
            {extensionError && <p className="extension-error field-wide" role="status">{extensionError}</p>}
          </div>}
          {book && entry && <section className="book-content-editor" aria-labelledby="book-content-editor-title">
            <div className="book-content-heading"><div className="field-group-title"><strong id="book-content-editor-title">当前条目正文</strong><span>命中关键词后注入提示词的主要内容；这里是角色书最常用的编辑区。</span></div><button type="button" className="button subtle book-content-expand-button" onClick={() => setBookContentExpanded(true)}><Maximize2 size={13}/> 沉浸式编辑</button></div>
            <label className="field-wide"><span className="field-caption">条目内容 <span className="field-key">content</span></span><textarea className="book-content-textarea" aria-label="当前条目正文" placeholder="输入该条目要注入提示词的正文内容" value={entry.content} onChange={event => updateEntry(current => ({ ...current, content: event.target.value }))}/></label>
          </section>}
          {book && <section className="book-simulation-panel" aria-labelledby="book-simulation-title">
            <div className="book-content-heading"><div className="field-group-title"><strong id="book-simulation-title">角色书命中模拟</strong><span>按 SillyTavern 的关键词、Selective Logic、递归与插入顺序模拟；输入可用“---”分隔多条消息，最后一段视为最新消息。</span></div><span className="field-key">仅用于预览</span></div>
            <textarea className="book-simulation-input" aria-label="角色书测试输入" value={bookTestInput} onChange={event => setBookTestInput(event.target.value)} placeholder="输入当前消息；多条消息用 --- 分隔，例如：旧消息 --- 在旧车站等待澄音。"/>
            {bookSimulation && <div className="book-simulation-result"><div className="book-simulation-matches"><span>命中 {bookSimulation.before.length + bookSimulation.after.length + bookSimulation.advanced.length} 条</span>{bookSimulation.skipped.length > 0 && <span className="book-simulation-warning">预算截断 {bookSimulation.skipped.length} 条</span>}</div><div className="book-simulation-entry-list">{[...bookSimulation.before, ...bookSimulation.after, ...bookSimulation.advanced.map(item => item.entry)].map((item, index) => <span key={`${String(item.id ?? index)}-${index}`}>{item.name || item.comment || `条目 ${item.id ?? ''}`}</span>)}{!bookSimulation.before.length && !bookSimulation.after.length && !bookSimulation.advanced.length && <small>没有条目命中；常驻条目或关键词匹配后会显示在这里。</small>}</div><pre>{bookSimulation.text || '（没有注入内容）'}</pre><small className="book-simulation-note">{bookSimulation.usedLegacyBookSettings ? '当前预览使用 character_book 中的旧版 scan_depth / token_budget / recursive_scanning 作为编辑估算；导入当前 SillyTavern 后，实际扫描深度、预算和递归开关由 World Info 全局设置控制。' : '预算按近似字符估算；真实 SillyTavern 使用当前模型 tokenizer。'} 多来源顺序：{bookSimulation.sourceOrder.join(' → ') || '无'}。</small></div>}
          </section>}
          {book && <div className="book-entry-strip"><div><strong>条目</strong><small>{entries.length} 条</small></div><button className="icon-button add" onClick={addBookEntry} title="新增条目"><Plus size={16}/></button></div>}
        </>}
         {section !== 'scripts' && <div className="card-editor-footer"><span><span className="save-dot"/> 所有字段会保留未知扩展数据</span><span>{card.spec === 'chara_card_v3' ? 'V3 CHARACTER CARD' : 'V2 CHARACTER CARD'}</span></div>}
      </section>

      {section === 'book' ? <aside className="panel greeting-panel book-entry-panel">
        <div className="greeting-heading"><div><span className="eyebrow">CHARACTER BOOK</span><h2>条目 <span className="count">{entries.length}</span></h2></div><button className="icon-button add" onClick={addBookEntry} title="新增条目"><Plus size={18}/></button></div>
        <p className="muted">每条记录保留官方字段、扩展和导入的未知字段。批量操作只改选中条目的显式字段，不会重写未知字段。</p>
        {!entries.length && <div className="entry-empty">创建第一条条目，设置关键词和插入内容。</div>}
        {!!entries.length && <details className="book-bulk-disclosure"><summary><span className="book-bulk-summary-title">批量操作</span><span className="book-bulk-summary-count">已选 {selectedBookIndexes.length} / {entries.length}</span><ChevronRight size={15}/></summary><div className="book-bulk-toolbar"><div className="book-bulk-select-actions"><button type="button" className="button subtle" onClick={selectAllBookEntries}>全选</button><button type="button" className="button subtle" onClick={invertBookEntrySelection}>反选</button><button type="button" className="button subtle" onClick={() => setSelectedBookEntries([])} disabled={!selectedBookIndexes.length}>清空</button></div><div className="book-bulk-actions"><button type="button" className="button subtle" disabled={!selectedBookIndexes.length} onClick={() => batchUpdateBookEntries(current => ({ ...current, enabled: true }), '已批量启用角色书条目')}>启用</button><button type="button" className="button subtle" disabled={!selectedBookIndexes.length} onClick={() => batchUpdateBookEntries(current => ({ ...current, enabled: false }), '已批量停用角色书条目')}>停用</button><button type="button" className="button subtle" disabled={!selectedBookIndexes.length} onClick={() => batchSetBookPosition('before_char')}>前置</button><button type="button" className="button subtle" disabled={!selectedBookIndexes.length} onClick={() => batchSetBookPosition('after_char')}>后置</button><button type="button" className="button subtle" disabled={!selectedBookIndexes.length} onClick={() => batchShiftInsertionOrder(-10)}>顺序 −10</button><button type="button" className="button subtle" disabled={!selectedBookIndexes.length} onClick={() => batchShiftInsertionOrder(10)}>顺序 +10</button><button type="button" className="button subtle" disabled={!selectedBookIndexes.length} onClick={duplicateSelectedBookEntries}>复制</button><button type="button" className="button subtle" disabled={!selectedBookIndexes.length} onClick={exportSelectedBookEntries}>导出</button><button type="button" className="button subtle danger-action" disabled={!selectedBookIndexes.length} onClick={deleteSelectedBookEntries}>删除</button></div></div></details>}
        <div className="greeting-list book-entry-list">{entries.map((item, index) => <div key={`${item.id ?? 'entry'}-${index}`} className={`book-entry-row ${selectedBookIndexes.includes(index) ? 'bulk-selected' : ''}`}><label className="book-entry-select" title="选择此条目"><input type="checkbox" checked={selectedBookIndexes.includes(index)} onChange={() => toggleBookEntrySelection(index)} aria-label={`选择条目 ${index + 1}`}/></label><button type="button" className={`greeting-row ${selectedEntry === index ? 'selected' : ''}`} onClick={() => { setSelectedEntry(index); setExtensionError(''); }}><span className="greeting-index">{String(index + 1).padStart(2, '0')}</span><span className="greeting-copy"><strong>{item.name || item.comment || `条目 ${index + 1}`}</strong><small>{item.keys.join('、') || '未设置关键词'}{item.enabled ? '' : ' · 已停用'}</small></span><ChevronRight size={15}/></button></div>)}</div>
        {entry && <div className="book-entry-fields card-fields">
          <label className="field-wide">条目名称 <span className="field-key">name</span><input value={entry.name ?? ''} onChange={event => updateEntry(current => ({ ...current, name: event.target.value }))}/></label>
          <label className="field-wide">备注 <span className="field-key">comment</span><input value={entry.comment ?? ''} onChange={event => updateEntry(current => ({ ...current, comment: event.target.value }))}/></label>
          <label className="field-wide">关键词 <span className="field-key">keys</span><input value={stringList(entry.keys)} onChange={event => updateEntry(current => ({ ...current, keys: parseStringList(event.target.value) }))}/></label>
          <label className="field-wide">次关键词 <span className="field-key">secondary_keys</span><input value={stringList(entry.secondary_keys ?? [])} onChange={event => updateEntry(current => ({ ...current, secondary_keys: parseStringList(event.target.value) }))}/></label>
          <div className="field-wide book-content-redirect"><BookOpen size={14}/><span>条目正文已移到中间面板，右侧保留名称、关键词、位置和开关等元数据。</span></div>
          <label>插入顺序 <span className="field-key">insertion_order</span><input type="number" value={entry.insertion_order} onChange={event => updateEntry(current => ({ ...current, insertion_order: numberValue(event.target.value) }))}/></label>
          <label>兼容优先级 <span className="field-key">priority</span><input type="number" value={entry.priority ?? 0} onChange={event => updateEntry(current => ({ ...current, priority: numberValue(event.target.value) }))}/><small>角色卡旧字段；当前 SillyTavern 转换器不把它用于 World Info 排序或预算。</small></label>
          <label>条目 ID <span className="field-key">id</span><input type="number" value={entry.id ?? ''} onChange={event => updateEntry(current => ({ ...current, id: numberValue(event.target.value) }))}/></label>
          <label>插入位置 <span className="field-key">position</span><select value={entryPositionValue(entry)} onChange={event => updateEntryPosition(event.target.value as CharacterBookEntry['position'])}><option value="before_char">角色定义前</option><option value="after_char">角色定义后</option></select><small>若存在 extensions.position，SillyTavern 会优先读取扩展值；编辑时会同步它。</small></label>
          <label className="field-toggle"><input type="checkbox" checked={entry.enabled} onChange={event => updateEntry(current => ({ ...current, enabled: event.target.checked }))}/><span className="field-toggle-copy">启用</span><span className="field-key">enabled</span></label>
          <label className="field-toggle"><input type="checkbox" checked={entry.constant ?? false} onChange={event => updateEntry(current => ({ ...current, constant: event.target.checked }))}/><span className="field-toggle-copy">常驻条目</span><span className="field-key">constant</span></label>
          <label className="field-toggle"><input type="checkbox" checked={entry.selective ?? false} onChange={event => updateEntry(current => ({ ...current, selective: event.target.checked }))}/><span className="field-toggle-copy">次关键词筛选</span><span className="field-key">selective</span></label>
          <label>Selective Logic <span className="field-key">extensions.selectiveLogic</span><select value={selectiveLogicValue(entry)} onChange={event => updateSelectiveLogic(Number(event.target.value))}><option value={0}>AND ANY · 任一次关键词</option><option value={3}>AND ALL · 全部次关键词</option><option value={2}>NOT ANY · 不得命中任一</option><option value={1}>NOT ALL · 不必全部命中</option></select><small>仅在 selective 开启且存在 secondary_keys 时生效；缺省为 AND ANY。</small></label>
          <label className="field-toggle"><input type="checkbox" checked={entryCaseSensitiveValue(entry)} onChange={event => updateEntryCaseSensitive(event.target.checked)}/><span className="field-toggle-copy">区分大小写</span><span className="field-key">case_sensitive</span></label>
          <details className="field-wide book-advanced-details"><summary>World Info 高级触发与调度<FieldHint field="World Info 高级字段" description="这些字段会写入 character_book.entries[i].extensions，并由 SillyTavern 转换为 World Info 运行字段。当前页面只做确定性本地模拟，sticky/cooldown/delay 的聊天时间线仍需实机验证。"/></summary><div className="book-advanced-grid"><label className="field-toggle"><input type="checkbox" checked={entry.matchWholeWords ?? entryExtensionBoolean(entry, 'match_whole_words')} onChange={event => updateEntryExtension('match_whole_words', event.target.checked)}/><span className="field-toggle-copy">整词匹配</span><span className="field-key">match_whole_words</span></label><label className="field-toggle"><input type="checkbox" checked={entryExtensionBoolean(entry, 'match_persona_description')} onChange={event => updateEntryExtension('match_persona_description', event.target.checked)}/><span className="field-toggle-copy">扫描用户人设</span><span className="field-key">match_persona_description</span></label><label className="field-toggle"><input type="checkbox" checked={entryExtensionBoolean(entry, 'match_character_description')} onChange={event => updateEntryExtension('match_character_description', event.target.checked)}/><span className="field-toggle-copy">扫描角色描述</span><span className="field-key">match_character_description</span></label><label className="field-toggle"><input type="checkbox" checked={entryExtensionBoolean(entry, 'match_character_personality')} onChange={event => updateEntryExtension('match_character_personality', event.target.checked)}/><span className="field-toggle-copy">扫描角色性格</span><span className="field-key">match_character_personality</span></label><label className="field-toggle"><input type="checkbox" checked={entryExtensionBoolean(entry, 'match_character_depth_prompt')} onChange={event => updateEntryExtension('match_character_depth_prompt', event.target.checked)}/><span className="field-toggle-copy">扫描角色深度提示词</span><span className="field-key">match_character_depth_prompt</span></label><label className="field-toggle"><input type="checkbox" checked={entryExtensionBoolean(entry, 'match_scenario')} onChange={event => updateEntryExtension('match_scenario', event.target.checked)}/><span className="field-toggle-copy">扫描场景</span><span className="field-key">match_scenario</span></label><label className="field-toggle"><input type="checkbox" checked={entryExtensionBoolean(entry, 'match_creator_notes')} onChange={event => updateEntryExtension('match_creator_notes', event.target.checked)}/><span className="field-toggle-copy">扫描创建者笔记</span><span className="field-key">match_creator_notes</span></label><label>条目扫描深度 <span className="field-key">scan_depth</span><input type="number" min="0" value={entryExtensionNumber(entry, 'scan_depth', entry.scanDepth ?? 0) || ''} onChange={event => updateEntryExtension('scan_depth', numberValue(event.target.value))}/></label><label className="field-toggle"><input type="checkbox" checked={entryExtensionBoolean(entry, 'use_probability')} onChange={event => updateEntryExtension('use_probability', event.target.checked)}/><span className="field-toggle-copy">启用概率</span><span className="field-key">use_probability</span></label><label>命中概率 (%) <span className="field-key">probability</span><input type="number" min="0" max="100" value={entryExtensionNumber(entry, 'probability', entry.probability ?? 100)} onChange={event => updateEntryExtension('probability', Math.max(0, Math.min(100, numberValue(event.target.value, 100))))}/></label><label>分组名称 <span className="field-key">group</span><input value={typeof entry.extensions.group === 'string' ? entry.extensions.group : entry.group ?? ''} onChange={event => updateEntryExtension('group', event.target.value)}/></label><label>分组权重 <span className="field-key">group_weight</span><input type="number" min="1" value={entryExtensionNumber(entry, 'group_weight', entry.groupWeight ?? 100)} onChange={event => updateEntryExtension('group_weight', Math.max(1, numberValue(event.target.value, 100)))}/></label><label className="field-toggle"><input type="checkbox" checked={entryExtensionBoolean(entry, 'use_group_scoring')} onChange={event => updateEntryExtension('use_group_scoring', event.target.checked)}/><span className="field-toggle-copy">启用分组评分</span><span className="field-key">use_group_scoring</span></label><label className="field-toggle"><input type="checkbox" checked={entryExtensionBoolean(entry, 'group_override')} onChange={event => updateEntryExtension('group_override', event.target.checked)}/><span className="field-toggle-copy">分组覆盖</span><span className="field-key">group_override</span></label><label>Sticky <span className="field-key">sticky</span><input type="number" min="1" value={entryExtensionNumber(entry, 'sticky', entry.sticky ?? 0) || ''} onChange={event => updateEntryExtension('sticky', numberValue(event.target.value))}/></label><label>Cooldown <span className="field-key">cooldown</span><input type="number" min="1" value={entryExtensionNumber(entry, 'cooldown', entry.cooldown ?? 0) || ''} onChange={event => updateEntryExtension('cooldown', numberValue(event.target.value))}/></label><label>Delay <span className="field-key">delay</span><input type="number" min="1" value={entryExtensionNumber(entry, 'delay', entry.delay ?? 0) || ''} onChange={event => updateEntryExtension('delay', numberValue(event.target.value))}/></label><label className="field-toggle"><input type="checkbox" checked={entryExtensionBoolean(entry, 'exclude_recursion')} onChange={event => updateEntryExtension('exclude_recursion', event.target.checked)}/><span className="field-toggle-copy">递归时排除</span><span className="field-key">exclude_recursion</span></label><label className="field-toggle"><input type="checkbox" checked={entryExtensionBoolean(entry, 'prevent_recursion')} onChange={event => updateEntryExtension('prevent_recursion', event.target.checked)}/><span className="field-toggle-copy">阻止递归</span><span className="field-key">prevent_recursion</span></label><label className="field-toggle"><input type="checkbox" checked={entryExtensionBoolean(entry, 'delay_until_recursion')} onChange={event => updateEntryExtension('delay_until_recursion', event.target.checked)}/><span className="field-toggle-copy">仅递归触发</span><span className="field-key">delay_until_recursion</span></label><label className="field-toggle"><input type="checkbox" checked={entryExtensionBoolean(entry, 'ignore_budget')} onChange={event => updateEntryExtension('ignore_budget', event.target.checked)}/><span className="field-toggle-copy">忽略预算</span><span className="field-key">ignore_budget</span></label></div><small>本地模拟会读取关键词、来源开关、整词、概率、分组、预算和递归字段；概率使用固定种子以便每次预览稳定。Sticky/Cooldown/Delay 的“当前已激活/冷却”状态属于聊天元数据，需在真实 SillyTavern 验收。</small></details>
          <label className="field-wide">条目扩展 <span className="field-key">extensions</span><textarea className="json-field" spellCheck={false} value={entryExtensionsText} onChange={event => setEntryExtensions(event.target.value)} onBlur={saveEntryExtensions}/></label>
          {extensionError && <p className="extension-error field-wide" role="status">{extensionError}</p>}
          <button className="button subtle danger-action field-wide" onClick={removeBookEntry}>删除此条目</button>
        </div>}
      </aside> : <aside className="panel greeting-panel">
        <div className="greeting-heading"><div><span className="eyebrow">OPENING ROUTER</span><h2>开场白 <span className="count">{alternateCount}</span></h2></div><div className="greeting-heading-actions"><button className="button subtle opening-workbench-button" onClick={() => setRegexWorkbenchOpen(true)}><WandSparkles size={14}/> 正则工作台</button><button className="icon-button add" onClick={addGreeting} title="新增开场白"><Plus size={18}/></button></div></div>
        <p className="muted">第一条是介绍页；额外开场白只有启用时才会写入 <code>alternate_greetings</code>。</p>
        <div className="greeting-list">{greetings.map((greeting, index) => <div className="greeting-row-wrap" key={greeting.id}><button draggable={index > 0} className={`greeting-row ${selected === greeting.id ? 'selected' : ''} ${draggingGreetingId === greeting.id ? 'dragging' : ''}`} onDragStart={() => index > 0 && setDraggingGreetingId(greeting.id)} onDragOver={event => { if (draggingGreetingId && index > 0) event.preventDefault(); }} onDrop={() => draggingGreetingId && reorderGreeting(draggingGreetingId, index)} onDragEnd={() => setDraggingGreetingId(null)} onClick={() => { setSection('greetings'); setSelected(greeting.id); }}><span className="greeting-index">{String(index).padStart(2, '0')}</span><span className="greeting-copy"><strong>{greeting.title}</strong><small>{greeting.id === 'intro' ? '介绍页 · first_mes' : `${greeting.tags || '额外开场白'} · alternate_greetings[${index - 1}]`}</small></span><ChevronRight size={15}/></button>{index < greetings.length - 1 && <button type="button" className="insert-greeting-between" onClick={() => insertGreetingAfter(index)}><Plus size={12}/> 在此处新增</button>}</div>)}</div>
        <div className="router-card"><div className="router-card-head"><span className="eyebrow">LIVE LINK PREVIEW</span><Link2 size={15}/></div><div className="router-preview"><div className="router-title">选择你的开场</div><div className="router-buttons">{activeGreetings.map((greeting, index) => <button key={greeting.id} data-swipe={index + 1} onClick={() => { setSection('greetings'); setSelected(greeting.id); notify(`预览切换到 Swipe ${index + 1}`); }}>{String(index + 1).padStart(2, '0')} · {greeting.title}</button>)}</div></div><small className="router-note"><WandSparkles size={12}/> 将生成正则脚本 + 酒馆助手角色脚本</small></div>
        {section !== 'greetings' && <div className="selected-greeting"><div className="opening-editor-heading"><div className="opening-field-label"><span className="eyebrow">{current.id === 'intro' ? 'INTRODUCTION PAGE' : 'CURRENT OPENING'}</span><span className="field-key">{current.id === 'intro' ? 'first_mes' : `alternate_greetings[${Math.max(0, greetings.findIndex(item => item.id === current.id) - 1)}]`}</span></div><div className="opening-actions">
          <button className="icon-button" title="沉浸式编辑" aria-label="打开当前开场白沉浸式编辑" onClick={() => setIntroExpanded(true)}><Maximize2 size={15}/></button>{current.id === 'intro' ? <><button className="button subtle opening-workbench-button" onClick={() => setRegexWorkbenchOpen(true)}><WandSparkles size={14}/> 正则工作台</button></> : <><label className="greeting-active-toggle"><input type="checkbox" checked={current.active} onChange={event => updateDraft(draft => ({ ...draft, greetings: draft.greetings.map(item => item.id === current.id ? { ...item, active: event.target.checked } : item) }))}/><span className="greeting-active-switch" aria-hidden="true"><i/></span><span className="greeting-active-label">{current.active ? '导出中' : '已停用'}</span></label><button className="icon-button" title="上移" aria-label="上移开场白" disabled={greetings.findIndex(item => item.id === current.id) <= 1} onClick={() => moveGreeting(-1)}><ArrowUp size={15}/></button><button className="icon-button" title="下移" aria-label="下移开场白" disabled={greetings.findIndex(item => item.id === current.id) >= greetings.length - 1} onClick={() => moveGreeting(1)}><ArrowDown size={15}/></button><button className="icon-button remove-opening" title="删除开场白" aria-label="删除开场白" onClick={deleteGreeting}><Trash2 size={15}/></button></>}
        </div></div><input className="greeting-title-input" value={current.title} onChange={event => updateGreeting('title', event.target.value)}/><textarea className="greeting-content-input" value={current.content} onChange={event => updateGreeting('content', event.target.value)}/><button className="text-action" onClick={() => notify('开场白已自动保存')}><Check size={14}/> 保存状态正常</button></div>}
      </aside>}
    </main>
    {descriptionExpanded && <div className="card-modal-backdrop immersive-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setDescriptionExpanded(false); }}><section className="card-modal description-modal" role="dialog" aria-modal="true" aria-labelledby="description-modal-title"><header><div><span className="eyebrow">CHARACTER DESCRIPTION</span><h2 id="description-modal-title">沉浸式编辑 · 角色描述</h2><p className="immersive-modal-subtitle">对应角色卡官方字段 <code>data.description</code>；保存后会随 JSON / PNG 导出。</p></div><button className="icon-button" aria-label="关闭角色描述沉浸式编辑" onClick={() => setDescriptionExpanded(false)}><X size={17}/></button></header><textarea className="description-expanded-input" autoFocus value={card.data.description} onChange={event => updateCard('description', event.target.value)} placeholder="描述角色的外观、背景、行为和表达方式。"/><footer><span>{card.data.description.length} 字符 · 内容会实时保存到当前角色草稿</span><button className="button primary" onClick={() => setDescriptionExpanded(false)}>完成</button></footer></section></div>}
    {introExpanded && <div className="card-modal-backdrop immersive-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setIntroExpanded(false); }}><section className="card-modal intro-modal" role="dialog" aria-modal="true" aria-labelledby="greeting-modal-title"><header><div><span className="eyebrow">{current.id === 'intro' ? 'INTRODUCTION PAGE' : 'CURRENT OPENING'}</span><h2 id="greeting-modal-title">沉浸式编辑 · {current.title || '未命名开场白'}</h2><p className="immersive-modal-subtitle">{current.id === 'intro' ? '对应角色卡官方字段 data.first_mes。' : `对应 data.alternate_greetings[${Math.max(0, greetings.findIndex(item => item.id === current.id) - 1)}]；标题只属于编辑器辅助信息。`}</p></div><button className="icon-button" aria-label="关闭开场白沉浸式编辑" onClick={() => setIntroExpanded(false)}><X size={17}/></button></header><div className="intro-modal-grid"><label>当前开场白源码<textarea autoFocus value={current.content} onChange={event => updateGreeting('content', event.target.value)}/></label><section><div className="regex-preview-label">按当前开场白 + 状态栏正则的实际显示链预览</div><div className="intro-html-preview" dangerouslySetInnerHTML={{ __html: greetingRegexPreview.html }}/>{greetingRegexPreview.matchCount === 0 && <small className="preview-filter-note">当前两条显示规则都没有匹配到这段正文，因此预览显示原文。</small>}{greetingRegexPreview.filtered && <small className="preview-filter-note">预览已移除脚本、危险元素或内联事件。</small>}</section></div><footer><span>预览按 SillyTavern 的显示方向执行开场规则，再执行状态栏规则；不执行脚本。</span><button className="button primary" onClick={() => setIntroExpanded(false)}>完成</button></footer></section></div>}
    {htmlPreviewExpanded && <div className="card-modal-backdrop immersive-modal-backdrop html-preview-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setHtmlPreviewExpanded(false); }}><section className="card-modal html-preview-modal" role="dialog" aria-modal="true" aria-labelledby="html-preview-modal-title"><header><div><span className="eyebrow">SANITIZED HTML PREVIEW</span><h2 id="html-preview-modal-title">沉浸式查看 · HTML 渲染结果</h2><p className="immersive-modal-subtitle">此处展示当前正则结果的安全过滤预览；不会执行脚本或内联事件。</p></div><button className="icon-button" aria-label="关闭 HTML 沉浸式预览" onClick={() => setHtmlPreviewExpanded(false)}><X size={17}/></button></header><div className="html-preview-modal-toolbar"><div className="regex-device-switch" role="group" aria-label="沉浸式预览设备"><button type="button" aria-pressed={previewDevice === 'desktop'} className={previewDevice === 'desktop' ? 'active' : ''} onClick={() => setPreviewDevice('desktop')}><Monitor size={15}/> 电脑</button><button type="button" aria-pressed={previewDevice === 'mobile'} className={previewDevice === 'mobile' ? 'active' : ''} onClick={() => setPreviewDevice('mobile')}><Smartphone size={15}/> 手机</button></div><span>{regexPreview.filtered ? '预览已过滤危险内容' : '预览已按当前主题渲染'}</span></div><div className={`immersive-html-stage ${previewDevice}`}><div className="regex-workbench-html" dangerouslySetInnerHTML={{ __html: editedRegexHtml }}/></div><footer><span>{regexTarget === 'opening' ? `${regexPreview.swipeNumbers.length} 个 data-swipe · ${regexPreview.sequential ? '编号连续' : '请检查编号'}` : '普通状态栏预览 · 不写入 alternate_greetings'}</span><button className="button primary" onClick={() => setHtmlPreviewExpanded(false)}>完成</button></footer></section></div>}
    {bookContentExpanded && entry && <div className="card-modal-backdrop book-content-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setBookContentExpanded(false); }}><section className="card-modal book-content-modal" role="dialog" aria-modal="true" aria-labelledby="book-content-modal-title"><header><div><span className="eyebrow">CHARACTER BOOK ENTRY</span><h2 id="book-content-modal-title">沉浸式编辑 · {entry.name || `条目 ${selectedEntry + 1}`}</h2></div><button className="icon-button" aria-label="关闭沉浸式编辑" onClick={() => setBookContentExpanded(false)}><X size={17}/></button></header><p className="modal-description">当前内容会实时写回角色书条目；关键词、插入位置和开关仍在右侧面板管理。</p><textarea className="book-content-expanded-input" autoFocus value={entry.content} onChange={event => updateEntry(current => ({ ...current, content: event.target.value }))}/><footer><span>支持长文本写作；关闭窗口不会丢失内容。</span><button className="button primary" onClick={() => setBookContentExpanded(false)}>完成</button></footer></section></div>}
    {regexWorkbenchOpen && <div className={`card-modal-backdrop regex-workbench-backdrop ${regexWorkbenchMaximized ? 'maximized' : ''}`} role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setRegexWorkbenchOpen(false); }}>
      <section className={`card-modal regex-workbench-modal ${regexWorkbenchMaximized ? 'maximized' : ''}`} role="dialog" aria-modal="true" aria-labelledby="regex-modal-title">
        <header><div><span className="eyebrow">OPENING ROUTER</span><h2 id="regex-modal-title">正则工作台</h2></div><div className="workbench-window-actions"><button className="button subtle regex-import-button" onClick={() => regexFileRef.current?.click()}><FileUp size={13}/> 导入 JSON</button><input ref={regexFileRef} type="file" accept="application/json,.json" hidden onChange={event => importRegex(event.target.files?.[0])}/><button className="icon-button" aria-label={regexWorkbenchMaximized ? '退出全屏' : '放大到全屏'} title={regexWorkbenchMaximized ? '退出全屏' : '放大到全屏'} onClick={() => setRegexWorkbenchMaximized(value => !value)}>{regexWorkbenchMaximized ? <Minimize2 size={17}/> : <Maximize2 size={17}/>}</button><button className="icon-button" aria-label="关闭" onClick={() => setRegexWorkbenchOpen(false)}><X size={17}/></button></div></header>
        <div className="regex-target-switch" role="tablist" aria-label="正则规则类型"><button type="button" role="tab" aria-selected={regexTarget === 'opening'} className={regexTarget === 'opening' ? 'active' : ''} onClick={() => setRegexTarget('opening')}>介绍页开场按钮</button><button type="button" role="tab" aria-selected={regexTarget === 'status'} className={regexTarget === 'status' ? 'active' : ''} onClick={() => setRegexTarget('status')}>普通状态栏</button></div>
         <div className="scoped-regex-panel scoped-regex-panel-top"><div className="scoped-regex-heading"><div><span className="eyebrow">SCOPED REGEX</span><strong>角色专属正则</strong></div><FieldHint field="Scoped Regex" description="只随当前角色卡保存到 data.extensions.regex_scripts。导入 SillyTavern 后，还需要在 Regex 扩展中允许该角色的 Scoped Regex，规则才会运行。"/></div><small>当前编辑：{activeRegexName} · 名称按钮用于载入规则，垃圾桶用于删除。</small><div className="scoped-regex-list">{scopedRegexScripts.length ? scopedRegexScripts.map((script, index) => <div className="scoped-regex-item" key={`${String(script.id ?? script.scriptName ?? index)}`}><button type="button" className="scoped-regex-item-name" onClick={() => selectRegexScript(script)}>{String(script.scriptName ?? `规则 ${index + 1}`)}</button><button type="button" className="scoped-regex-item-delete" aria-label={`删除${String(script.scriptName ?? `规则 ${index + 1}`)}`} title="删除此规则" onClick={() => removeScopedRegex(script)}><Trash2 size={13}/></button></div>) : <span className="muted">当前角色还没有保存专属正则</span>}</div><div className="scoped-regex-actions"><button className="button subtle" onClick={saveRegexToCharacter}>保存当前规则到角色</button><button className="button subtle danger-action" disabled={!activeRegexSaved} onClick={removeRegexFromCharacter}>移除当前规则</button></div></div>
        <p className="modal-description">{regexTarget === 'opening' ? '匹配 first_mes，生成可点击的 alternate_greetings 开场按钮。' : '把状态栏测试文本当作普通聊天内容处理，可用于加标签、换样式或清理格式。'}</p>
         <div className="workbench-controls"><label className="regex-test-field"><span className="workbench-field-heading"><span className="workbench-field-title">测试输入<FieldHint field="测试输入" description="用一段真实文本检查规则的匹配、替换和 HTML 预览结果。"/></span><button type="button" className="field-expand-button" onClick={() => setRegexTestExpanded(true)}><Maximize2 size={13}/> 放大编辑</button></span><textarea value={activeRegexInput} onChange={event => updateRegexTestInput(event.target.value)} rows={4}/><small>{regexTarget === 'opening' ? `来源：${current.id === 'intro' ? '当前介绍页 first_mes' : `当前额外开场白 alternate_greetings[${Math.max(0, greetings.findIndex(item => item.id === current.id) - 1)}]`}；修改会写回当前卡片。` : '可直接编辑状态栏样例，实时查看修改结果。'}</small></label><label><span className="workbench-label-with-hint">Find Regex<FieldHint field="Find Regex" description="用于匹配目标文本的 JavaScript 正则表达式；可使用 /表达式/gi 形式。"/></span><input value={activeRegexFind} onChange={event => setActiveRegexFind(event.target.value)} spellCheck={false}/></label><label><span className="workbench-label-with-hint">Replace With<FieldHint field="Replace With" description={'匹配成功后替换成的内容，支持 $1、$2、$<name> 和 {{match}}。'}/></span><textarea value={activeRegexReplace} onChange={event => setActiveRegexReplace(event.target.value)} rows={3}/><small>支持 $1、$2、{'{{match}}'}；{regexTarget === 'opening' ? <>用 {'{{buttons}}'} 插入开场按钮。</> : '状态栏规则不会生成开场按钮。'}</small></label><label><span className="workbench-label-with-hint">Trim Strings<FieldHint field="Trim Strings" description="在替换前从完整匹配文本中移除的片段，每行一项。"/></span><textarea value={activeRegexTrim} onChange={event => setActiveRegexTrim(event.target.value)} rows={2} placeholder="每行一个要从匹配文本中移除的片段"/></label></div>
         <fieldset className="regex-runtime-fieldset"><legend>运行语义<FieldHint field="运行语义" description="这些选项会随 Regex JSON 导出，并由 SillyTavern 在聊天显示、发出提示词、编辑消息和历史深度上下文中决定实际是否生效。"/></legend><div className="regex-runtime-grid"><label className="regex-option-toggle" title="禁用脚本；即使保存，SillyTavern 也不会运行它。"><input type="checkbox" checked={activeRegexOptions.disabled} onChange={event => updateActiveRegexOption('disabled', event.target.checked)}/><span>Disabled</span><small>暂不运行</small></label><label className="regex-option-toggle" title="只处理渲染到聊天界面的 Markdown 显示，不改变发给模型的提示词。"><input type="checkbox" checked={activeRegexOptions.markdownOnly} onChange={event => updateActiveRegexOption('markdownOnly', event.target.checked)}/><span>Markdown Only</span><small>只影响显示</small></label><label className="regex-option-toggle" title="只处理发给模型的提示词，不改变聊天界面的显示内容。"><input type="checkbox" checked={activeRegexOptions.promptOnly} onChange={event => updateActiveRegexOption('promptOnly', event.target.checked)}/><span>Prompt Only</span><small>只影响模型</small></label><label className="regex-option-toggle" title="消息被编辑后再次运行这条规则；关闭时，编辑已有消息不会触发它。"><input type="checkbox" checked={activeRegexOptions.runOnEdit} onChange={event => updateActiveRegexOption('runOnEdit', event.target.checked)}/><span>Run on Edit</span><small>编辑消息时运行</small></label><label className="regex-option-select"><span>Macros in Find Regex<FieldHint field="substituteRegex" description="控制 Find Regex 中的 {{user}}、{{char}} 等宏：0 不替换，1 使用原始值，2 使用正则转义后的值。当前预览只知道角色名，其他宏需在酒馆运行时解析。"/></span><select value={activeRegexOptions.substituteRegex} onChange={event => updateActiveRegexOption('substituteRegex', Number(event.target.value))}><option value={0}>Don't substitute</option><option value={1}>Substitute (raw)</option><option value={2}>Substitute (escaped)</option></select></label><label className="regex-depth-field"><span>Min Depth<FieldHint field="Min Depth" description="聊天深度下限：0 是最新消息，1 是上一条。空白或 -1 代表不限制，并会作用于 Continue 的消息。"/></span><input type="number" min="-1" max="9999" placeholder="Unlimited" value={activeRegexOptions.minDepth ?? ''} onChange={event => updateActiveRegexDepth('minDepth', event.target.value)}/></label><label className="regex-depth-field"><span>Max Depth<FieldHint field="Max Depth" description="聊天深度上限：只处理不比该数更深的消息；通常应大于 Min Depth。系统提示和工具提示不受此设置影响。"/></span><input type="number" min="0" max="9999" placeholder="Unlimited" value={activeRegexOptions.maxDepth ?? ''} onChange={event => updateActiveRegexDepth('maxDepth', event.target.value)}/></label></div></fieldset>
          <fieldset className="regex-scope-fieldset"><legend>作用范围<FieldHint field="作用范围" description="决定规则处理用户输入、AI 回复、Slash Commands、World Info 或 Reasoning 的哪类文本。它与 Markdown Only / Prompt Only 是两组独立条件。"/></legend>{[[1,'User Input','用户发送的内容'],[2,'AI Response','生成接口返回的 AI 消息'],[3,'Slash Commands','Slash Command 注入的内容'],[5,'World Info','注入提示词的世界书内容，需要 Prompt Only 或允许修改原始文本'],[6,'Reasoning','模型返回或后续提示词中的推理块']].map(([value,label,description]) => <label key={value} title={String(description)}><input type="checkbox" checked={activeRegexPlacement.includes(Number(value))} onChange={event => setActiveRegexPlacement(currentPlacement => event.target.checked ? [...new Set([...currentPlacement, Number(value)])].sort((a,b)=>a-b) : currentPlacement.filter(item => item !== Number(value)))}/><span>{String(label)}</span><FieldHint field={String(label)} description={String(description)}/></label>)}</fieldset>
         <div className={`regex-workbench-status ${regexPreview.error ? 'error' : ''}`}>{regexPreview.error || regexPreview.skippedReason || `${regexPreview.matchCount} 个匹配 · ${regexPreview.pattern || '等待输入'}`}<span>{regexTarget === 'opening' ? `${regexPreview.swipeNumbers.length} 个 data-swipe · ${regexPreview.sequential ? '编号连续' : '编号检查未通过'}` : '普通状态栏预览 · 不会写入 alternate_greetings'} · {activeRegexOptions.promptOnly && activeRegexOptions.markdownOnly ? '显示 + 提示词' : activeRegexOptions.promptOnly ? '仅提示词' : activeRegexOptions.markdownOnly ? '仅显示' : '原始文本'}{regexPreview.filtered ? ' · 预览已过滤危险内容' : ''}</span></div>
         <p className="regex-preview-note">预览会模拟当前输入的替换、捕获组、Trim Strings 和 HTML 过滤；Run on Edit、Min/Max Depth 需要真实聊天编辑与楼层深度，Prompt Only 也要在酒馆发出提示词时才会体现。</p>
         <div className="regex-workbench-preview"><section className="regex-source-pane"><div className="regex-preview-label">测试输入 <span className="field-key">可编辑</span></div><textarea className="regex-workbench-source-input" aria-label="正则测试输入" value={activeRegexInput} onChange={event => updateRegexTestInput(event.target.value)} spellCheck={false}/><div className="regex-preview-label regex-output-label">替换结果 / 源码 <span className="field-key">可编辑临时结果</span></div><textarea className="regex-workbench-output" aria-label="替换结果源码" value={regexOutputDraft ?? regexPreview.output} onChange={event => setRegexOutputDraft(event.target.value)} spellCheck={false}/></section><section className={`regex-render-pane ${previewDevice}`}><div className="regex-preview-toolbar"><span className="regex-preview-label">HTML 渲染结果</span><div className="regex-preview-toolbar-actions"><div className="regex-device-switch" role="group" aria-label="预览设备"><button type="button" aria-pressed={previewDevice === 'desktop'} className={previewDevice === 'desktop' ? 'active' : ''} onClick={() => setPreviewDevice('desktop')}><Monitor size={15}/> 电脑</button><button type="button" aria-pressed={previewDevice === 'mobile'} className={previewDevice === 'mobile' ? 'active' : ''} onClick={() => setPreviewDevice('mobile')}><Smartphone size={15}/> 手机</button></div><button type="button" className="field-expand-button" onClick={() => setHtmlPreviewExpanded(true)}><Maximize2 size={13}/> 沉浸式查看</button></div></div><div className="regex-workbench-preview-stage"><div className="regex-workbench-html" dangerouslySetInnerHTML={{ __html: editedRegexHtml }}/></div></section></div>
         <div className="regex-workbench-footnote"><Info size={13}/><span>当前工作区上方的“角色专属正则”负责载入、保存、删除和导出；未标记的旧规则会按你当前选中的目标打开，不会根据名称猜测类型。</span></div>
         <footer><span>保存会写入当前角色的 Scoped Regex；测试输入只用于预览，不会改变运行时聊天历史。</span><div className="workbench-footer-actions"><button className="button subtle" onClick={exportCurrentRegex}>导出当前规则</button><button className="button primary" onClick={() => setRegexWorkbenchOpen(false)}>完成</button></div></footer>
      </section>
    </div>}
    {regexTestExpanded && <div className="card-modal-backdrop regex-test-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setRegexTestExpanded(false); }}><section className="card-modal regex-test-modal" role="dialog" aria-modal="true" aria-labelledby="regex-test-modal-title"><header><div><span className="eyebrow">REGEX TEST INPUT</span><h2 id="regex-test-modal-title">放大编辑测试输入</h2></div><button className="icon-button" aria-label="关闭测试输入放大编辑" onClick={() => setRegexTestExpanded(false)}><X size={17}/></button></header><p className="modal-description">{regexTarget === 'opening' ? `这里编辑的内容会同步写回${current.id === 'intro' ? '角色卡的 first_mes' : '当前额外开场白'}。` : '这里编辑普通状态栏样例，不会写入角色卡正文。'}</p><textarea className="regex-test-expanded-input" autoFocus value={activeRegexInput} onChange={event => updateRegexTestInput(event.target.value)}/><footer><span>正则结果会在工作台实时更新。</span><button className="button primary" onClick={() => setRegexTestExpanded(false)}>完成</button></footer></section></div>}
    {confirmation && <div className="card-modal-backdrop confirm-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) settleConfirmation(false); }}><section className={`card-modal confirm-modal ${confirmation.danger ? 'danger' : ''}`} role="dialog" aria-modal="true" aria-labelledby="confirm-modal-title" aria-describedby="confirm-modal-message"><header><div className="confirm-modal-heading"><span className="confirm-modal-icon"><AlertTriangle size={18}/></span><div><span className="eyebrow">CONFIRM ACTION</span><h2 id="confirm-modal-title">{confirmation.title}</h2></div></div><button className="icon-button" aria-label="取消" onClick={() => settleConfirmation(false)}><X size={17}/></button></header><p id="confirm-modal-message">{confirmation.message}</p><footer><span>请确认后继续。</span><div className="confirm-modal-actions"><button className="button subtle" onClick={() => settleConfirmation(false)}>{confirmation.cancelLabel ?? '取消'}</button><button className={`button ${confirmation.danger ? 'danger-button' : 'primary'}`} onClick={() => settleConfirmation(true)}>{confirmation.confirmLabel ?? '确定'}</button></div></footer></section></div>}
    {tourOpen && <div className="tour-backdrop" role="presentation">
      <section className="tour-modal" role="dialog" aria-modal="true" aria-labelledby="character-tour-title">
        <div className="tour-progress"><span>{currentTour.eyebrow}</span><span>{tourStep + 1} / {tourSteps.length}</span></div>
        <div className="tour-icon"><Sparkles size={20}/></div><h2 id="character-tour-title">{currentTour.title}</h2><p>{currentTour.text}</p>
        <div className="tour-dots">{tourSteps.map((step, index) => <button key={step.eyebrow} className={index === tourStep ? 'active' : ''} aria-label={`第 ${index + 1} 步`} onClick={() => { setTourStep(index); setSection(step.section); }}/>)}</div>
        <footer><button className="text-action" onClick={finishTour}>跳过引导</button><div><button className="button subtle" disabled={tourStep === 0} onClick={() => { const previous = tourSteps[tourStep - 1]; setTourStep(value => value - 1); setSection(previous.section); }}>上一步</button><button className="button primary" onClick={advanceTour}>{tourStep === tourSteps.length - 1 ? '开始编辑' : '下一步'} <ChevronRight size={15}/></button></div></footer>
      </section>
    </div>}
    {notice && <div className="toast"><Check size={15}/>{notice}</div>}
  </div>;
}
