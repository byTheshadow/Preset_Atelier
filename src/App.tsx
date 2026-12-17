import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ChangeEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, CloudRain, Command, FileDown, FileText, FileUp, Grip, Plus, Search, ShieldCheck, Snowflake, Sun, Trash2, WandSparkles, X } from 'lucide-react';
import { DndContext, MeasuringStrategy, PointerSensor, closestCenter, pointerWithin, useSensor, useSensors, type CollisionDetection, type DragEndEvent, type DragMoveEvent, type DragOverEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { activeOrder, parsePreset, parseRegexScripts, presetRegexScripts, starterPreset, withPresetRegexScripts, type OrderItem, type Preset, type PresetRegexScript, type Prompt } from './preset';
import CharacterCardPage from './CharacterCardPage';
import { runRegexPreview } from './regex-engine';

const THEMES = [
  { id: 'island', label: '蓝莓', emoji: '●', motif: '蓝莓切片' }, { id: 'citrus', label: '柑橘', emoji: '✳', motif: '柑橘切片' },
  { id: 'violet', label: '紫雾', emoji: '✧', motif: '漂浮水母' }, { id: 'berry', label: '莓果', emoji: '✿', motif: '花朵切片' },
  { id: 'grape', label: '绿葡萄', emoji: '❉', motif: '绿葡萄切片' },
];
const MOTIF_SRC: Record<string, string> = { island: 'xray-berry.svg', citrus: 'xray-citrus.svg', violet: 'xray-jellyfish.svg', berry: 'xray-flower.svg', grape: 'xray-grape.svg' };
type Ambience = 'clear' | 'rain' | 'snow';
const AMBIENCE_OPTIONS: { id: Ambience; label: string }[] = [
  { id: 'clear', label: '清风' }, { id: 'rain', label: '下雨' }, { id: 'snow', label: '下雪' },
];
const RAIN_PARTICLES = [
  { left: '4%', top: '-18%', length: '62px', width: '1px', angle: '13deg', endAngle: '13deg', drift: '-28vw', opacity: .38, duration: '1.05s', delay: '-.18s' },
  { left: '11%', top: '-6%', length: '84px', width: '2px', angle: '19deg', endAngle: '16deg', drift: '-39vw', opacity: .52, duration: '1.42s', delay: '-.82s' },
  { left: '18%', top: '-24%', length: '48px', width: '1px', angle: '9deg', endAngle: '12deg', drift: '-21vw', opacity: .34, duration: '.92s', delay: '-.41s' },
  { left: '26%', top: '-12%', length: '74px', width: '2px', angle: '16deg', endAngle: '14deg', drift: '-34vw', opacity: .45, duration: '1.26s', delay: '-1.08s' },
  { left: '33%', top: '-4%', length: '56px', width: '1px', angle: '22deg', endAngle: '18deg', drift: '-44vw', opacity: .31, duration: '1.18s', delay: '-.63s' },
  { left: '41%', top: '-20%', length: '92px', width: '2px', angle: '12deg', endAngle: '10deg', drift: '-26vw', opacity: .56, duration: '1.58s', delay: '-1.34s' },
  { left: '49%', top: '-8%', length: '66px', width: '1px', angle: '18deg', endAngle: '15deg', drift: '-37vw', opacity: .42, duration: '1.12s', delay: '-.27s' },
  { left: '57%', top: '-28%', length: '44px', width: '1px', angle: '7deg', endAngle: '10deg', drift: '-18vw', opacity: .3, duration: '.86s', delay: '-.55s' },
  { left: '64%', top: '-15%', length: '78px', width: '2px', angle: '15deg', endAngle: '13deg', drift: '-31vw', opacity: .5, duration: '1.35s', delay: '-1.16s' },
  { left: '72%', top: '-2%', length: '58px', width: '1px', angle: '24deg', endAngle: '19deg', drift: '-47vw', opacity: .35, duration: '1.02s', delay: '-.74s' },
  { left: '80%', top: '-22%', length: '88px', width: '2px', angle: '11deg', endAngle: '9deg', drift: '-24vw', opacity: .54, duration: '1.5s', delay: '-.36s' },
  { left: '89%', top: '-9%', length: '52px', width: '1px', angle: '20deg', endAngle: '16deg', drift: '-41vw', opacity: .33, duration: '1.1s', delay: '-1.02s' },
];
const pointerFirstCollision: CollisionDetection = args => {
  const pointerHits = pointerWithin(args).filter(hit => hit.id !== args.active.id);
  if (pointerHits.length) return pointerHits;
  return closestCenter(args).filter(hit => hit.id !== args.active.id);
};
const ROLE_NAMES: Record<string, string> = { system: 'SYSTEM', assistant: 'ASSISTANT', user: 'USER' };
type PresetRecord = { id: string; name: string; data: Preset };
type SelectOption = { value: string; label: string };
const ATELIER_REGEX_ID = 'atelier-regex-beautify';
const REGEX_PLACEMENT_CODES: Record<string, number> = { user: 1, response: 2, slash: 3, world: 5, reasoning: 6 };
const REGEX_PLACEMENT_LABELS: Record<number, string> = { 1: 'User Input', 2: 'AI Response', 3: 'Slash Commands', 5: 'World Info', 6: 'Reasoning' };

function CustomSelect({ value, options, onChange, ariaLabel, className = '' }: {
  value: string; options: SelectOption[]; onChange: (value: string) => void; ariaLabel: string; className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(Math.max(0, options.findIndex(option => option.value === value)));
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listboxId = useId();
  const selectedIndex = Math.max(0, options.findIndex(option => option.value === value));
  const selected = options[selectedIndex] ?? options[0];

  useEffect(() => {
    setActiveIndex(selectedIndex);
  }, [selectedIndex]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  const choose = (option: SelectOption) => {
    onChange(option.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const key = event.key;
    if (key === 'Tab') { setOpen(false); return; }
    if (key === 'Escape') { event.preventDefault(); setOpen(false); return; }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      if (open) choose(options[activeIndex] ?? selected);
      else { setActiveIndex(selectedIndex); setOpen(true); }
      return;
    }
    if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      const delta = key === 'ArrowDown' ? 1 : -1;
      if (!open) { setActiveIndex(selectedIndex); setOpen(true); return; }
      setActiveIndex(index => (index + delta + options.length) % options.length);
    }
    if (key === 'Home' || key === 'End') {
      event.preventDefault();
      setOpen(true);
      setActiveIndex(key === 'Home' ? 0 : Math.max(0, options.length - 1));
    }
  };

  return <div ref={rootRef} className={`custom-select ${className}`}>
    <button ref={triggerRef} type="button" className="custom-select-trigger" aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open} aria-controls={listboxId} onClick={() => { setActiveIndex(selectedIndex); setOpen(current => !current); }} onKeyDown={onTriggerKeyDown}>
      <span>{selected?.label ?? ''}</span><ChevronDown size={14} aria-hidden="true" />
    </button>
    {open && <div id={listboxId} className="custom-select-menu" role="listbox" aria-label={ariaLabel}>
      {options.map((option, index) => <div key={option.value} role="option" aria-selected={option.value === value} className={`custom-select-option ${option.value === value ? 'selected' : ''} ${index === activeIndex ? 'active' : ''}`} onMouseEnter={() => setActiveIndex(index)} onMouseDown={event => event.preventDefault()} onClick={() => choose(option)}>
        <span>{option.label}</span>{option.value === value && <Check size={14} aria-hidden="true" />}
      </div>)}
    </div>}
  </div>;
}

function renderContent(source: string, markdown: boolean, highlight = true) {
  const tokenPattern = /({{[^{}]+}}|<\/?[a-z][^>]*>|<!--.*?-->|(?:temperature|temp_openai|top_[a-z]+(?:_openai)?|top_a|min_p(?:_openai)?|frequency_penalty|freq_pen_openai|presence_penalty|pres_pen_openai|repetition_penalty(?:_openai)?|openai_max_(?:context|tokens)|max_(?:context|tokens))\s*[:=]\s*-?\d+(?:\.\d+)?|\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/gi;
  const renderInline = (line: string, keyPrefix: string) => {
    const pieces = line.split(tokenPattern).filter(Boolean);
    return pieces.map((piece, i) => {
      const key = `${keyPrefix}-${i}`;
      if (highlight && /^{{/.test(piece)) return <span className="syntax-variable" key={key}>{piece}</span>;
      if (highlight && (/^<!--|^<\//.test(piece) || /^<[a-z]/i.test(piece))) return <span className="syntax-tag" key={key}>{piece}</span>;
      if (highlight && /^(temperature|temp_openai|top_|top_a|min_p|frequency_penalty|freq_pen_openai|presence_penalty|pres_pen_openai|repetition_penalty|openai_max_|max_)/i.test(piece)) return <span className="syntax-parameter" key={key}>{piece}</span>;
      if (markdown && /^\*\*.*\*\*$/.test(piece)) return <strong key={key}>{piece.slice(2,-2)}</strong>;
      if (!markdown && (/^\*\*.*\*\*$/.test(piece) || /^`.*`$/.test(piece) || /^\*[^*]+\*$/.test(piece))) return <span className="syntax-markdown" key={key}>{piece}</span>;
      if (markdown && /^`.*`$/.test(piece)) return <code key={key}>{piece.slice(1,-1)}</code>;
      if (markdown && /^\*[^*]+\*$/.test(piece)) return <em key={key}>{piece.slice(1,-1)}</em>;
      return <span key={key}>{piece}</span>;
    });
  };
  return <>{source.split('\n').map((line,i) => {
    const heading = /^(#{1,4})\s+(.*)$/.exec(line);
    if (!markdown && heading) return <div className="md-line" key={i}><span className={highlight ? 'syntax-markdown' : undefined}>{heading[1]} </span>{renderInline(heading[2],String(i))}</div>;
    const renderedHeading = markdown ? heading : null;
    const list = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (!markdown && list) return <div className="md-line" key={i}><span className={highlight ? 'syntax-markdown' : undefined}>{line.match(/^\s*[-*+]/)?.[0]}</span> {renderInline(list[1],String(i))}</div>;
    if (renderedHeading) { const Tag = `h${renderedHeading[1].length}` as 'h1'|'h2'|'h3'|'h4'; return <Tag key={i}>{renderInline(renderedHeading[2],String(i))}</Tag>; }
    if (markdown && list) return <div className="md-list-item" key={i}><span>•</span>{renderInline(list[1],String(i))}</div>;
    return <div className="md-line" key={i}>{renderInline(line || ' ',String(i))}</div>;
  })}</>;
}

const PARAMS = [
  { label: 'Temperature', keys: ['temperature','temp_openai'], fallback: 1, step: .01 },
  { label: 'Top K', keys: ['top_k','top_k_openai'], fallback: 0, step: 1 },
  { label: 'Top P', keys: ['top_p','top_p_openai'], fallback: 1, step: .01 },
  { label: 'Top A', keys: ['top_a'], fallback: 0, step: .01 },
  { label: 'Min P', keys: ['min_p','min_p_openai'], fallback: 0, step: .01 },
  { label: 'Frequency penalty', keys: ['frequency_penalty','freq_pen_openai'], fallback: 0, step: .01 },
  { label: 'Presence penalty', keys: ['presence_penalty','pres_pen_openai'], fallback: 0, step: .01 },
  { label: 'Repetition penalty', keys: ['repetition_penalty','repetition_penalty_openai'], fallback: 1, step: .01 },
  { label: '上下文长度', keys: ['openai_max_context','max_context'], fallback: 4095, step: 1 },
  { label: '最大回复长度', keys: ['openai_max_tokens','max_tokens'], fallback: 300, step: 1 },
];

function parameterLocation(preset: Preset, aliases: string[]) {
  const settings = preset.oai_settings;
  if (settings && typeof settings === 'object') {
    const key = aliases.find(alias => alias in (settings as Record<string, unknown>));
    if (key) return { scope: 'oai_settings', key };
  }
  return { scope: 'root', key: aliases.find(alias => alias in preset) ?? aliases[0] };
}

type SearchResult = { identifier: string; name: string; field: 'name' | 'content'; index: number; length: number; count: number; excerpt: string };
type PreviewContext = { char: string; user: string; persona: string; world: string; chat: string; userMessage: string };
type PreviewMessage = { identifier: string; name: string; role: string; content: string; source: 'prompt' | 'user' };
type MacroSource = 'sillytavern' | 'tavern-helper';
type MacroSuggestion = { name: string; description: string; source: MacroSource; category: string; insertion?: string };
type VariableOperation = 'get' | 'set' | 'update' | 'check' | 'delete' | 'macro' | 'unknown';
type VariableLocation = { promptIndex: number; promptName: string; line: number; index: number; expression: string; operation: VariableOperation; source: MacroSource | 'custom'; scope: string };
type ParsedVariable = { name: string; expression: string; operation: VariableOperation; source: MacroSource | 'custom'; scope: string; kind: 'variable' | 'macro' | 'unknown' };
type VariableRow = { key: string; name: string; source: MacroSource | 'custom'; scope: string; kind: 'variable' | 'macro' | 'unknown'; getCount: number; setCount: number; updateCount: number; locations: VariableLocation[] };

const stMacro = (name: string, description: string, category: string): MacroSuggestion => ({ name, description, source: 'sillytavern', category, insertion: category === 'SillyTavern 变量' ? name + '::' : undefined });
const helperMacro = (name: string, description: string, category = '酒馆助手变量'): MacroSuggestion => ({ name, description, source: 'tavern-helper', category, insertion: name + '::' });
const MACRO_CATALOG: MacroSuggestion[] = [
  stMacro('char', '当前角色名', '角色与用户'), stMacro('user', '当前用户/人设名称', '角色与用户'), stMacro('group', '群聊成员名称列表', '角色与用户'), stMacro('groupNotMuted', '未静音的群聊成员列表', '角色与用户'),
  stMacro('charIfNotGroup', '非群聊时返回角色名', '角色与用户'), stMacro('notChar', '除当前说话者外的参与者', '角色与用户'),
  stMacro('description', '角色描述', '角色卡'), stMacro('personality', '角色性格', '角色卡'), stMacro('scenario', '角色场景', '角色卡'), stMacro('persona', '用户人设描述', '角色卡'),
  stMacro('charPrompt', '角色卡主提示词覆盖', '角色卡'), stMacro('charInstruction', '角色卡后置指令覆盖', '角色卡'), stMacro('charDepthPrompt', '角色卡深度提示词', '角色卡'), stMacro('charCreatorNotes', '角色卡创建者笔记', '角色卡'),
  stMacro('charVersion', '角色卡版本号', '角色卡'), stMacro('mesExamples', '格式化示例对话', '角色卡'), stMacro('mesExamplesRaw', '原始示例对话', '角色卡'), stMacro('charFirstMessage', '角色卡首条消息', '角色卡'), stMacro('original', '原始消息内容', '角色卡'),
  stMacro('lastMessage', '当前模拟上下文的最后一条消息', '聊天记录'), stMacro('lastMessageId', '最后一条消息索引', '聊天记录'), stMacro('lastUserMessage', '当前模拟发送的最后一条用户消息', '聊天记录'), stMacro('lastCharMessage', '最后一条角色消息', '聊天记录'),
  stMacro('firstIncludedMessageId', '当前上下文的首条消息索引', '聊天记录'), stMacro('firstDisplayedMessageId', '当前显示区域的首条消息索引', '聊天记录'), stMacro('lastSwipeId', '最后一条消息的最后 swipe', '聊天记录'), stMacro('currentSwipeId', '当前 swipe 索引', '聊天记录'), stMacro('allChatRange', '完整聊天范围', '聊天记录'), stMacro('summary', '最新聊天摘要', '聊天记录'),
  stMacro('time', '当前本地时间', '时间'), stMacro('date', '当前本地日期', '时间'), stMacro('weekday', '当前星期', '时间'), stMacro('isotime', 'HH:mm 时间', '时间'), stMacro('isodate', 'YYYY-MM-DD 日期', '时间'), stMacro('datetimeformat', '按格式输出日期时间', '时间'), stMacro('idleDuration', '距上一条用户消息的时长', '时间'),
  stMacro('getvar', '读取局部变量', 'SillyTavern 变量'), stMacro('setvar', '写入局部变量', 'SillyTavern 变量'), stMacro('addvar', '累加或拼接局部变量', 'SillyTavern 变量'), stMacro('incvar', '局部变量加一', 'SillyTavern 变量'), stMacro('decvar', '局部变量减一', 'SillyTavern 变量'), stMacro('hasvar', '检查局部变量是否存在', 'SillyTavern 变量'), stMacro('deletevar', '删除局部变量', 'SillyTavern 变量'),
  stMacro('getglobalvar', '读取全局变量', 'SillyTavern 变量'), stMacro('setglobalvar', '写入全局变量', 'SillyTavern 变量'), stMacro('addglobalvar', '累加或拼接全局变量', 'SillyTavern 变量'), stMacro('incglobalvar', '全局变量加一', 'SillyTavern 变量'), stMacro('decglobalvar', '全局变量减一', 'SillyTavern 变量'), stMacro('hasglobalvar', '检查全局变量是否存在', 'SillyTavern 变量'), stMacro('deleteglobalvar', '删除全局变量', 'SillyTavern 变量'),
  stMacro('maxPrompt', '最大提示词上下文', '运行时'), stMacro('maxContextTokens', '最大上下文 token 数', '运行时'), stMacro('maxResponseTokens', '最大回复 token 数', '运行时'), stMacro('model', '当前模型名', '运行时'), stMacro('isMobile', '是否移动端', '运行时'), stMacro('lastGenerationType', '上一次生成类型', '运行时'), stMacro('hasExtension', '检查扩展是否启用', '运行时'),
  stMacro('systemPrompt', '当前系统提示词', '提示模板'), stMacro('defaultSystemPrompt', '默认系统提示词', '提示模板'), stMacro('authorsNote', '作者注释', '提示模板'), stMacro('charAuthorsNote', '角色作者注释', '提示模板'), stMacro('chatSeparator', '示例对话分隔符', '提示模板'), stMacro('chatStart', '聊天起始标记', '提示模板'), stMacro('reasoningPrefix', '思维链前缀', '提示模板'), stMacro('reasoningSuffix', '思维链后缀', '提示模板'),
  stMacro('if', '条件块宏', '工具'), stMacro('random', '随机选择', '工具'), stMacro('pick', '稳定随机选择', '工具'), stMacro('roll', '骰子表达式', '工具'), stMacro('newline', '插入换行', '工具'), stMacro('space', '插入空格', '工具'), stMacro('noop', '输出空字符串', '工具'), stMacro('trim', '去除两端换行', '工具'), stMacro('reverse', '反转文本', '工具'), stMacro('input', '当前聊天输入框内容', '工具'),
  helperMacro('get_global_variable', '读取酒馆助手 global 变量', '酒馆助手变量'), helperMacro('get_preset_variable', '读取酒馆助手 preset 变量', '酒馆助手变量'), helperMacro('get_character_variable', '读取酒馆助手 character 变量', '酒馆助手变量'), helperMacro('get_chat_variable', '读取酒馆助手 chat 变量', '酒馆助手变量'), helperMacro('get_message_variable', '读取酒馆助手 message 变量', '酒馆助手变量'), helperMacro('format_message_variable', '格式化读取最新楼层变量', '酒馆助手变量'),
  stMacro('.variable', '局部变量读取/操作简写', '变量简写'), stMacro('$variable', '全局变量读取/操作简写', '变量简写'),
];
const KNOWN_MACROS = new Set(MACRO_CATALOG.map(item => item.name.toLowerCase()));
const ST_VARIABLE_OPERATIONS: Record<string, { operation: VariableOperation; scope: string }> = {
  getvar: { operation: 'get', scope: 'local' }, setvar: { operation: 'set', scope: 'local' }, addvar: { operation: 'update', scope: 'local' }, incvar: { operation: 'update', scope: 'local' }, decvar: { operation: 'update', scope: 'local' }, hasvar: { operation: 'check', scope: 'local' }, deletevar: { operation: 'delete', scope: 'local' },
  getglobalvar: { operation: 'get', scope: 'global' }, setglobalvar: { operation: 'set', scope: 'global' }, addglobalvar: { operation: 'update', scope: 'global' }, incglobalvar: { operation: 'update', scope: 'global' }, decglobalvar: { operation: 'update', scope: 'global' }, hasglobalvar: { operation: 'check', scope: 'global' }, deleteglobalvar: { operation: 'delete', scope: 'global' },
};
const HELPER_VARIABLE_OPERATIONS: Record<string, { operation: VariableOperation; scope: string }> = {
  get_global_variable: { operation: 'get', scope: 'global' }, get_preset_variable: { operation: 'get', scope: 'preset' }, get_character_variable: { operation: 'get', scope: 'character' }, get_chat_variable: { operation: 'get', scope: 'chat' }, get_message_variable: { operation: 'get', scope: 'message' }, format_message_variable: { operation: 'get', scope: 'message' },
};

function escapeRegExp(value: string) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

function compileSearch(query: string, regex: boolean, caseSensitive: boolean) {
  if (!query) return null;
  try { return new RegExp(regex ? query : escapeRegExp(query), `${caseSensitive ? '' : 'i'}g`); }
  catch { return null; }
}

function applyRegexScript(input: string, findRegex: string, replaceString: string, trimString: string, macroMode: 'none' | 'raw' | 'escaped', previewContext: PreviewContext) {
  const substituteRegex = macroMode === 'none' ? 0 : macroMode === 'raw' ? 1 : 2;
  return runRegexPreview({
    input,
    findRegex,
    replaceString,
    trimStrings: trimString.split(/\r?\n/).filter(item => item.length > 0),
    substituteRegex,
    macros: {
      char: previewContext.char,
      user: previewContext.user,
      persona: previewContext.persona,
      world: previewContext.world,
      scenario: previewContext.world,
      chat: previewContext.chat,
      chathistory: previewContext.chat,
      lastmessage: previewContext.userMessage || previewContext.chat,
      lastusermessage: previewContext.userMessage,
    },
  });
}

function sanitizePreviewHtml(source: string) {
  if (typeof DOMParser === 'undefined') return '';
  const document = new DOMParser().parseFromString(`<div>${source}</div>`, 'text/html');
  document.querySelectorAll('style').forEach(node => {
    node.textContent = (node.textContent ?? '')
      .replace(/@import[^;]+;/gi, '')
      .replace(/url\s*\(\s*(['"]?)(?:https?:|data:|javascript:)[^)]*\1\s*\)/gi, 'none');
  });
  document.querySelectorAll('script,iframe,object,embed,form,link,meta').forEach(node => node.remove());
  document.querySelectorAll('*').forEach(element => {
    [...element.attributes].forEach(attribute => {
      if (attribute.name.toLowerCase().startsWith('on') || /^(javascript|data):/i.test(attribute.value)) element.removeAttribute(attribute.name);
    });
  });
  return document.body.firstElementChild?.innerHTML ?? '';
}

function collectMatches(value: string, pattern: RegExp) {
  const matches: { index: number; length: number }[] = [];
  const matcher = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  let match: RegExpExecArray | null;
  while ((match = matcher.exec(value))) {
    matches.push({ index: match.index, length: match[0].length });
    if (match[0] === '') matcher.lastIndex += 1;
  }
  return matches;
}

function makeSearchResults(prompts: Prompt[], query: string, regex: boolean, caseSensitive: boolean): SearchResult[] {
  const pattern = compileSearch(query, regex, caseSensitive);
  if (!pattern) return [];
  return prompts.flatMap(prompt => (['name', 'content'] as const).flatMap(field => {
    const value = String(prompt[field] ?? '');
    const matches = collectMatches(value, pattern);
    return matches.map(match => ({
      identifier: prompt.identifier, name: prompt.name, field, index: match.index, length: Math.max(1, match.length), count: matches.length,
      excerpt: value.slice(Math.max(0, match.index - 18), Math.min(value.length, match.index + Math.max(30, query.length + 18))).replace(/\n/g, ' ↵ '),
    }));
  }));
}

function expandMacros(source: string, context: PreviewContext) {
  const values: Record<string, string> = {
    char: context.char, user: context.user, persona: context.persona,
    scenario: context.world, world: context.world, chat: context.chat, chathistory: context.chat,
    lastmessage: context.userMessage || context.chat, lastusermessage: context.userMessage,
    lastcharmessage: '〔最近角色消息未提供〕', lastmessageid: '模拟-1',
    firstincludedmessageid: '0', firstdisplayedmessageid: '0', lastswipeid: '1', currentswipeid: '1',
    allchatrange: '0-模拟-1', summary: '〔暂无聊天摘要〕', system: '系统上下文（模拟）',
    description: '〔角色描述未提供〕', personality: '〔角色性格未提供〕',
  };
  return source.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_, rawName: string) => {
    const expression = rawName.trim();
    const sections = expression.split('::');
    const head = sections.shift()?.trim() ?? '';
    const headParts = head.split(/\s+/).filter(Boolean);
    const key = (headParts.shift() ?? '').toLowerCase();
    const args = [...headParts, ...sections].map(item => item.trim());
    if (['getvar', 'getglobalvar', 'get_global_variable', 'get_preset_variable', 'get_character_variable', 'get_chat_variable', 'get_message_variable'].includes(key)) {
      return '〔' + key + '：' + (args[0] || '未命名') + ' 未提供预览值〕';
    }
    if (['setvar', 'setglobalvar'].includes(key)) return args[1] ?? '';
    if (key === 'newline') return '\n';
    if (key === 'space') return ' ';
    if (key === 'noop') return '';
    if (key === 'trim') return args.join(' ').trim();
    if (key === 'reverse') return args.join(' ').split('').reverse().join('');
    if (key === 'random' || key === 'pick') return args[0] ?? ('〔' + key + '：没有候选值〕');
    if (key === 'input') return '〔当前输入框未提供〕';
    if (key in values) return values[key] || ('〔' + key + '：预览值为空〕');
    if (KNOWN_MACROS.has(key)) return '〔' + key + '：预览上下文未提供〕';
    return '〔未解析宏：' + expression + '〕';
  });
}

function markerPreview(prompt: Prompt, context: PreviewContext) {
  if (!prompt.marker) return expandMacros(prompt.content ?? '', context) || '〔空条目〕';
  const label = `${prompt.identifier} ${prompt.name}`.toLowerCase();
  if (label.includes('world') || label.includes('世界')) return context.world || '〔世界书模拟为空〕';
  if (label.includes('chat') || label.includes('history') || label.includes('聊天') || label.includes('记录')) return context.chat || '〔聊天记录模拟为空〕';
  if (label.includes('description') || label.includes('描述')) return context.persona || '〔角色描述模拟为空〕';
  if (label.includes('scenario') || label.includes('场景')) return context.world || '〔场景模拟为空〕';
  return `〔酒馆注入位：${prompt.name}〕`;
}

function isPostHistoryPrompt(prompt: Prompt) {
  const label = `${prompt.identifier} ${prompt.name}`.toLowerCase();
  return label.includes('jailbreak') || label.includes('post-history') || label.includes('后置') || label.includes('历史后');
}

function extractMacroOccurrences(source: string) {
  const occurrences: { expression: string; index: number; end: number }[] = [];
  let cursor = 0;
  while (cursor < source.length) {
    const start = source.indexOf('{{', cursor);
    if (start < 0) break;
    let depth = 1;
    let position = start + 2;
    let end = -1;
    while (position < source.length && depth > 0) {
      const nextOpen = source.indexOf('{{', position);
      const nextClose = source.indexOf('}}', position);
      if (nextClose < 0) break;
      if (nextOpen >= 0 && nextOpen < nextClose) { depth += 1; position = nextOpen + 2; }
      else { depth -= 1; end = nextClose + 2; position = end; }
    }
    if (depth === 0) {
      occurrences.push({ expression: source.slice(start + 2, end - 2), index: start, end });
      cursor = end;
    } else cursor = start + 2;
  }
  return occurrences;
}

function classifyMacroExpression(expression: string): ParsedVariable {
  const clean = expression.trim().replace(/^[#!/]+\s*/, '');
  const shorthand = /^([.$])\s*([A-Za-z][A-Za-z0-9_-]*)(?:\s*(.*))?$/.exec(clean);
  if (shorthand) {
    const rest = (shorthand[3] ?? '').trim();
    const operation: VariableOperation = !rest ? 'get' : /^(?:\+\+|--|\+=|-=)/.test(rest) ? 'update' : 'set';
    return { name: shorthand[2], source: 'custom', scope: shorthand[1] === '.' ? 'local' : 'global', operation, expression, kind: 'variable' };
  }
  const headMatch = /^([A-Za-z][A-Za-z0-9_-]*)(?:(?:::|:|\s+)(.*))?$/.exec(clean);
  const head = (headMatch?.[1] ?? clean).toLowerCase();
  const args = (headMatch?.[2] ?? '').trim();
  const variableName = args.split(/::|\s+/)[0]?.trim() || head;
  const stOperation = ST_VARIABLE_OPERATIONS[head];
  if (stOperation) return { name: variableName, source: 'custom', scope: stOperation.scope, operation: stOperation.operation, expression, kind: 'variable' };
  const helperOperation = HELPER_VARIABLE_OPERATIONS[head];
  if (helperOperation) return { name: variableName, source: 'tavern-helper', scope: helperOperation.scope, operation: helperOperation.operation, expression, kind: 'variable' };
  if (KNOWN_MACROS.has(head)) return { name: head, source: MACRO_CATALOG.find(item => item.name.toLowerCase() === head)?.source ?? 'sillytavern', scope: 'context', operation: 'macro', expression, kind: 'macro' };
  return { name: head || 'unknown', source: 'custom', scope: 'custom', operation: 'unknown', expression, kind: 'unknown' };
}

function variableRows(prompts: Prompt[]): VariableRow[] {
  const rows = new Map<string, VariableRow>();
  prompts.forEach((prompt, promptIndex) => {
    const source = prompt.content ?? '';
    for (const occurrence of extractMacroOccurrences(source)) {
      const nested = extractMacroOccurrences(occurrence.expression);
      const targets = nested.length ? [occurrence, ...nested.map(item => ({ ...item, index: occurrence.index + 2 + item.index }))] : [occurrence];
      for (const target of targets) {
        const parsed = classifyMacroExpression(target.expression);
        const key = [parsed.source, parsed.scope, parsed.kind, parsed.name.toLowerCase()].join(':');
        const row: VariableRow = rows.get(key) ?? { key, name: parsed.name, source: parsed.source, scope: parsed.scope, kind: parsed.kind, getCount: 0, setCount: 0, updateCount: 0, locations: [] };
        if (parsed.operation === 'get') row.getCount += 1;
        if (parsed.operation === 'set') row.setCount += 1;
        if (parsed.operation === 'update') row.updateCount += 1;
        row.locations.push({ expression: parsed.expression, operation: parsed.operation, source: parsed.source, scope: parsed.scope, promptIndex, promptName: prompt.name, line: source.slice(0, target.index).split('\n').length, index: target.index });
        rows.set(key, row);
      }
    }
  });
  return [...rows.values()].sort((a, b) => a.source.localeCompare(b.source) || a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}

function SortablePromptRow({ id, index, name, role, contentLength, marker, enabled, detached, active, isOver, dropPosition, onSelect, onToggle }: {
  id: string; index: number; name: string; role: string; contentLength: number; marker: boolean; enabled: boolean; detached: boolean; active: boolean; isOver: boolean; dropPosition: 'before' | 'after' | null; onSelect: () => void; onToggle: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id, disabled: detached });
  return <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={`prompt-row ${detached ? 'detached' : ''} ${active ? 'active' : ''} ${isDragging ? 'dragging' : ''} ${isOver ? 'drop-target' : ''}`}>
    <button className="row-main" onClick={onSelect}><span className="drag-handle" {...(!detached ? attributes : {})} {...(!detached ? listeners : {})} onClick={e=>e.stopPropagation()} aria-label={`拖动排序：${name}`}><Grip className="grip" size={15}/></span><span className="row-number">{String(index).padStart(2,'0')}</span><span className="row-copy"><strong>{name}</strong><small>{role} <i>·</i> {detached ? '未列入当前顺序' : marker ? '酒馆注入位' : `${contentLength} 字符`}</small></span></button>
    <button className={`toggle ${enabled ? 'on' : ''}`} aria-label={`${detached ? '加入顺序' : enabled ? '关闭' : '开启'} ${name}`} title={detached ? '加入当前 prompt_order' : undefined} onClick={onToggle}><span/></button>
    {isOver && dropPosition && <div className={`drop-indicator ${dropPosition}`} aria-hidden="true"><span/><b>放在这里</b><span/></div>}
  </div>;
}

function RegexLibraryPanel({ scripts, selectedId, floating = false, onLoad, onDelete, onClose }: {
  scripts: PresetRegexScript[]; selectedId: string | null; floating?: boolean;
  onLoad: (script: PresetRegexScript) => void; onDelete: (id: string) => void; onClose?: () => void;
}) {
  return <div className={floating ? 'regex-library-floating-inner' : 'regex-library-sidebar-inner'}>
    <div className="regex-library-heading"><div><span className="eyebrow">PRESET REGEX</span><h2>绑定正则 <span className="count">{scripts.length}</span></h2></div>{onClose && <button type="button" className="icon-button" title="关闭浮动面板" onClick={onClose}><X size={15}/></button>}</div>
    <p className="regex-library-note">从左侧选择脚本，中间查看渲染结果。</p>
    <div className="regex-library-list">{scripts.map(script => <article className={`regex-library-item ${selectedId === script.id ? 'selected' : ''}`} key={script.id}>
      <button type="button" className="regex-library-select" onClick={() => onLoad(script)}><span className="binding-dot"/><span><b>{script.scriptName || '未命名正则'}</b><small>{script.findRegex || '空匹配'} · {(script.placement ?? []).map(code => REGEX_PLACEMENT_LABELS[code] ?? `Placement ${code}`).join(' / ') || '未设置作用范围'}</small></span></button>
      <button type="button" className="regex-library-delete" title="删除此正则" onClick={() => onDelete(script.id)}><Trash2 size={13}/></button>
    </article>)}{!scripts.length && <div className="empty-list">当前预设还没有绑定正则</div>}</div>
  </div>;
}

function PresetPage() {
  const [preset, setPreset] = useState<Preset>(() => {
    try { const raw = localStorage.getItem('atelier-preset'); return raw ? parsePreset(JSON.parse(raw)) : starterPreset(); }
    catch { return starterPreset(); }
  });
  const [selected, setSelected] = useState(0);
  const [theme, setTheme] = useState(() => localStorage.getItem('atelier-theme') || 'island');
  const [ambience, setAmbience] = useState<Ambience>(() => {
    const stored = localStorage.getItem('atelier-ambience');
    return stored === 'rain' || stored === 'snow' ? stored : 'clear';
  });
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('统计');
  const [regexFind, setRegexFind] = useState('/\\*\\*(.*?)\\*\\*/g');
  const [regexReplace, setRegexReplace] = useState('<strong>$1</strong>');
  const [regexName, setRegexName] = useState('预设工坊 · Markdown 美化');
  const [regexInput, setRegexInput] = useState('这是一段 **需要美化的文本**。');
  const [regexTrim, setRegexTrim] = useState('');
  const [regexMacroMode, setRegexMacroMode] = useState<'none' | 'raw' | 'escaped'>('none');
  const [regexPlacement, setRegexPlacement] = useState('response');
  const [selectedRegexId, setSelectedRegexId] = useState<string | null>(null);
  const [regexPanelPosition, setRegexPanelPosition] = useState({ x: 360, y: 118 });
  const regexPanelDrag = useRef<{ offsetX: number; offsetY: number } | null>(null);
  const [variableSourceFilter, setVariableSourceFilter] = useState('all');
  const [variableOperationFilter, setVariableOperationFilter] = useState('all');
  const [variableScopeFilter, setVariableScopeFilter] = useState('all');
  const [variableQuery, setVariableQuery] = useState('');
  const [searchRegex, setSearchRegex] = useState(false);
  const [searchCaseSensitive, setSearchCaseSensitive] = useState(false);
  const [replaceText, setReplaceText] = useState('');
  const [macroOpen, setMacroOpen] = useState(false);
  const [macroMode, setMacroMode] = useState<'macro' | 'variable'>('macro');
  const [macroFilter, setMacroFilter] = useState('');
  const [macroIndex, setMacroIndex] = useState(0);
  const [macroMenuPosition, setMacroMenuPosition] = useState({ left: 53, top: 15, above: false });
  const [previewContext, setPreviewContext] = useState<PreviewContext>({ char: '角色', user: '用户', persona: '暂无用户人设', world: '这里是世界书条目模拟内容。', chat: '这里是聊天记录模拟内容。', userMessage: '你好，请介绍一下现在的场景。' });
  const [toast, setToast] = useState('');
  const [fileName, setFileName] = useState('我的日常预设');
  const [library, setLibrary] = useState<PresetRecord[]>(() => {
    try { const saved = JSON.parse(localStorage.getItem('atelier-library') || '[]') as PresetRecord[]; return Array.isArray(saved) ? saved : []; }
    catch { return []; }
  });
  const [insertBefore, setInsertBefore] = useState('');
  const [insertNumber, setInsertNumber] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const [dropPosition, setDropPosition] = useState<'before' | 'after' | null>(null);
  const [renderMarkdown, setRenderMarkdown] = useState(false);
  const [highlightSyntax, setHighlightSyntax] = useState(true);
  const [modal, setModal] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [newName, setNewName] = useState('新提示词');
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const fileRef = useRef<HTMLInputElement>(null);
  const regexFileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const syntaxLayerRef = useRef<HTMLPreElement>(null);
  const lineRailRef = useRef<HTMLDivElement>(null);
  const prompt = preset.prompts[selected];
  const group = activeOrder(preset);
  const ordered = useMemo(() => {
    const byId = new Map(preset.prompts.map(p => [p.identifier, p]));
    const listed = (group?.order ?? []).map(o => ({ order: o, prompt: byId.get(o.identifier) })).filter((x): x is { order: OrderItem; prompt: Prompt } => !!x.prompt);
    const listedIds = new Set(listed.map(item => item.prompt.identifier));
    const detached = preset.prompts.filter(item => !listedIds.has(item.identifier)).map(item => ({ order: { identifier: item.identifier, enabled: false, __detached: true }, prompt: item }));
    return [...listed, ...detached];
  }, [preset, group]);
  const searchPattern = useMemo(() => compileSearch(query, searchRegex, searchCaseSensitive), [query, searchRegex, searchCaseSensitive]);
  const visible = ordered.filter(x => { const value = `${x.prompt.name}\n${x.prompt.content ?? ''}`; if (!query) return true; if (!searchPattern) return value.toLowerCase().includes(query.toLowerCase()); searchPattern.lastIndex = 0; return searchPattern.test(value); });
  const searchResults = useMemo(() => makeSearchResults(preset.prompts, query, searchRegex, searchCaseSensitive), [preset.prompts, query, searchRegex, searchCaseSensitive]);
  const variables = useMemo(() => variableRows(preset.prompts), [preset.prompts]);
  const filteredVariables = useMemo(() => variables.filter(row => { const sourceMatch = variableSourceFilter === 'all' || row.source === variableSourceFilter; const scopeMatch = variableScopeFilter === 'all' || row.scope === variableScopeFilter; const operationMatch = variableOperationFilter === 'all' || row.locations.some(location => variableOperationFilter === 'get' ? location.operation === 'get' : variableOperationFilter === 'set' ? location.operation === 'set' : ['update','check','delete'].includes(location.operation)); const queryMatch = !variableQuery || row.name.toLowerCase().includes(variableQuery.toLowerCase()); return sourceMatch && scopeMatch && operationMatch && queryMatch; }), [variables, variableSourceFilter, variableOperationFilter, variableScopeFilter, variableQuery]);
  const previewMessages = useMemo<PreviewMessage[]>(() => {
    const messages: PreviewMessage[] = [];
    let userInserted = false;
    const insertUserMessage = () => {
      if (userInserted) return;
      messages.push({ identifier: '__preview_user__', name: '模拟 User 消息', role: 'user', content: expandMacros(previewContext.userMessage, previewContext), source: 'user' });
      userInserted = true;
    };
    for (const { prompt: item } of ordered.filter(x => x.order.enabled)) {
      if (isPostHistoryPrompt(item)) insertUserMessage();
      const isChatHistory = item.identifier.toLowerCase() === 'chathistory' || item.name.toLowerCase().includes('聊天记录');
      messages.push({ identifier: item.identifier, name: item.name, role: isChatHistory ? 'chat' : item.role ?? 'system', content: markerPreview(item, previewContext), source: 'prompt' });
    }
    insertUserMessage();
    return messages;
  }, [ordered, previewContext]);
  const variableSuggestions = useMemo<MacroSuggestion[]>(() => {
    const seen = new Set<string>();
    return variables.filter(row => {
      if (row.kind !== 'variable') return false;
      const key = row.name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).map(row => ({ name: row.name, description: `${row.scope} 变量 · 已在预设中出现`, source: row.source === 'tavern-helper' ? 'tavern-helper' : 'sillytavern', category: '已有变量', insertion: row.name }));
  }, [variables]);
  const macroSuggestions = useMemo(() => (macroMode === 'variable' ? variableSuggestions : MACRO_CATALOG).filter(item => !macroFilter || item.name.toLowerCase().includes(macroFilter.toLowerCase())), [macroMode, macroFilter, variableSuggestions]);
  const positionMacroMenu = () => {
    const area = textareaRef.current;
    const wrap = area?.parentElement;
    if (!area || !wrap || !macroOpen || !macroSuggestions.length) return;
    const styles = window.getComputedStyle(area);
    const areaRect = area.getBoundingClientRect();
    const mirror = document.createElement('div');
    const marker = document.createElement('span');
    Object.assign(mirror.style, {
      position: 'fixed', left: `${areaRect.left}px`, top: `${areaRect.top}px`, visibility: 'hidden', pointerEvents: 'none', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere',
      boxSizing: 'border-box', width: `${area.clientWidth}px`, padding: styles.padding, border: styles.border,
      font: styles.font, letterSpacing: styles.letterSpacing, lineHeight: styles.lineHeight, tabSize: styles.tabSize,
    });
    mirror.textContent = (area.value ?? '').slice(0, area.selectionStart);
    marker.textContent = '\u200b';
    mirror.appendChild(marker);
    document.body.appendChild(mirror);
    const markerRect = marker.getBoundingClientRect();
    const wrapRect = wrap.getBoundingClientRect();
    const caretTop = markerRect.top - area.scrollTop - wrapRect.top;
    const caretLeft = markerRect.left - area.scrollLeft - wrapRect.left;
    const menuHeight = 190;
    const above = wrap.clientHeight - caretTop < menuHeight + 18;
    const top = above ? Math.max(8, caretTop - menuHeight - 4) : Math.min(wrap.clientHeight - 42, caretTop + 4);
    const left = Math.max(53, Math.min(caretLeft, wrap.clientWidth - 250));
    setMacroMenuPosition({ left, top, above });
    mirror.remove();
  };
  useEffect(() => {
    if (!macroOpen || !macroSuggestions.length) return;
    const frame = requestAnimationFrame(positionMacroMenu);
    const area = textareaRef.current;
    const reposition = () => requestAnimationFrame(positionMacroMenu);
    area?.addEventListener('scroll', reposition);
    window.addEventListener('resize', reposition);
    return () => { cancelAnimationFrame(frame); area?.removeEventListener('scroll', reposition); window.removeEventListener('resize', reposition); };
  }, [macroOpen, macroSuggestions.length, macroFilter, prompt?.content]);
  const regexPreview = useMemo(() => {
    try {
      const result = applyRegexScript(regexInput, regexFind, regexReplace, regexTrim, regexMacroMode, previewContext);
      return { ...result, html: sanitizePreviewHtml(result.output), error: '' };
    } catch (error) {
      const expandedInput = expandMacros(regexInput, previewContext);
      return { output: expandedInput, matchCount: 0, pattern: '', html: sanitizePreviewHtml(expandedInput), error: error instanceof Error ? error.message : '正则表达式无效' };
    }
  }, [regexFind, regexReplace, regexInput, regexTrim, regexMacroMode, previewContext]);
  const boundRegexScripts = useMemo(() => presetRegexScripts(preset), [preset]);
  const currentBoundRegex = boundRegexScripts.find(script => script.id === ATELIER_REGEX_ID);
  const enabledCount = ordered.filter(x => x.order.enabled).length;
  const wordCount = (prompt?.content ?? '').trim().split(/\s+/).filter(Boolean).length;

  useEffect(() => { localStorage.setItem('atelier-preset', JSON.stringify(preset)); }, [preset]);
  useEffect(() => {
    setLibrary(current => {
      const existing = current.findIndex(item => item.name === fileName);
      const record = { id: existing >= 0 ? current[existing].id : crypto.randomUUID(), name: fileName, data: preset };
      const next = [...current];
      if (existing >= 0) next[existing] = record; else next.push(record);
      localStorage.setItem('atelier-library', JSON.stringify(next));
      return next;
    });
  }, [preset, fileName]);
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('atelier-theme', theme); }, [theme]);
  useEffect(() => { localStorage.setItem('atelier-ambience', ambience); }, [ambience]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); document.getElementById('global-search')?.focus(); }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); setModal(true); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);
  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 2200); };
  const syncEditorScroll = (source: HTMLElement) => {
    const scrollTop = source.scrollTop;
    if (source !== textareaRef.current && textareaRef.current) textareaRef.current.scrollTop = scrollTop;
    if (source !== lineRailRef.current && lineRailRef.current) lineRailRef.current.scrollTop = scrollTop;
    if (source !== syntaxLayerRef.current && syntaxLayerRef.current) syntaxLayerRef.current.scrollTop = scrollTop;
  };
  const handleEditorChange = (event: ChangeEvent<HTMLTextAreaElement>) => {
    const value = event.currentTarget.value;
    changePrompt({ content: value });
    const fragment = value.slice(0, event.currentTarget.selectionStart);
    const variableMatch = /\{\{(getvar|setvar|getglobalvar|setglobalvar)::([a-zA-Z0-9_.-]*)$/i.exec(fragment);
    const macroMatch = /\{\{([a-zA-Z0-9_.-]*)$/.exec(fragment);
    if (variableMatch) { setMacroMode('variable'); setMacroFilter(variableMatch[2]); setMacroIndex(0); setMacroOpen(true); }
    else if (macroMatch) { setMacroMode('macro'); setMacroFilter(macroMatch[1]); setMacroIndex(0); setMacroOpen(true); }
    else setMacroOpen(false);
  };
  const handleEditorKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (!macroOpen || !macroSuggestions.length) return;
    if (event.key === 'Escape') { event.preventDefault(); setMacroOpen(false); setMacroMode('macro'); return; }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); const delta = event.key === 'ArrowDown' ? 1 : -1; setMacroIndex(index => (index + delta + macroSuggestions.length) % macroSuggestions.length); return; }
    if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); insertMacro(macroSuggestions[macroIndex].insertion ?? macroSuggestions[macroIndex].name); }
  };
  const insertMacro = (name: string) => {
    const area = textareaRef.current;
    if (!area || !prompt) return;
    const value = prompt.content ?? '';
    const cursor = area.selectionStart;
    const before = value.slice(0, cursor);
    const variableMatch = /\{\{(?:getvar|setvar|getglobalvar|setglobalvar)::[a-zA-Z0-9_.-]*$/i.exec(before);
    const macroMatch = /\{\{[a-zA-Z0-9_.-]*$/.exec(before);
    const match = variableMatch ?? macroMatch;
    const start = match ? match.index : cursor;
    const prefix = variableMatch ? variableMatch[0].replace(/[a-zA-Z0-9_.-]*$/i, '') : '{{';
    const next = `${value.slice(0, start)}${prefix}${name}}}${value.slice(cursor)}`;
    changePrompt({ content: next });
    setMacroOpen(false);
    setMacroMode('macro');
    requestAnimationFrame(() => { area.focus(); const position = start + prefix.length + name.length + 2; area.setSelectionRange(position, position); });
  };
  const focusSearchResult = (result: SearchResult) => {
    const index = preset.prompts.findIndex(item => item.identifier === result.identifier);
    if (index < 0) return;
    setSelected(index);
    if (result.field === 'content') requestAnimationFrame(() => { textareaRef.current?.focus(); textareaRef.current?.setSelectionRange(result.index, result.index + result.length); });
  };
  const focusVariableLocation = (location: VariableLocation) => {
    setSelected(location.promptIndex);
    requestAnimationFrame(() => { textareaRef.current?.focus(); textareaRef.current?.setSelectionRange(location.index, location.index + location.expression.length + 4); });
  };
  const replaceAllMatches = () => {
    if (!query) { notify('先输入要查找的内容'); return; }
    const pattern = compileSearch(query, searchRegex, searchCaseSensitive);
    if (!pattern) { notify('正则表达式无效'); return; }
    const total = searchResults.length;
    if (!total) { notify('没有可替换的结果'); return; }
    setPreset(current => ({ ...current, prompts: current.prompts.map(item => ({ ...item, name: item.name.replace(pattern, replaceText), content: item.content?.replace(pattern, replaceText) })) }));
    notify(`已批量替换 ${total} 处`);
  };
  const updatePreviewContext = (key: keyof PreviewContext, value: string) => setPreviewContext(current => ({ ...current, [key]: value }));
  const changeTheme = (nextTheme: string) => {
    if (nextTheme === theme) return;
    document.documentElement.classList.add('theme-changing');
    const updateTheme = () => setTheme(nextTheme);
    const viewTransitionDocument = document as Document & { startViewTransition?: (update: () => void) => unknown };
    if (viewTransitionDocument.startViewTransition) viewTransitionDocument.startViewTransition(updateTheme);
    else updateTheme();
    window.setTimeout(() => document.documentElement.classList.remove('theme-changing'), 900);
  };
  const changePrompt = (patch: Record<string, unknown>) => setPreset(p => ({ ...p, prompts: p.prompts.map((item, i) => i === selected ? { ...item, ...patch } : item) }));
  const changeParameter = (param: typeof PARAMS[number], value: number) => setPreset(p => {
    const location = parameterLocation(p, param.keys);
    if (location.scope === 'oai_settings') return { ...p, oai_settings: { ...(p.oai_settings as Record<string, unknown>), [location.key]: value } };
    return { ...p, [location.key]: value };
  });
  const toggleOrder = (id: string, enabled: boolean) => setPreset(p => {
    const current = activeOrder(p);
    if (!current) return p;
    return { ...p, prompt_order: p.prompt_order.map(g => g === current ? { ...g, order: g.order.some(item => item.identifier === id) ? g.order.map(item => item.identifier === id ? { ...item, enabled } : item) : [...g.order, { identifier: id, enabled: true }] } : g) };
  });
  const move = (id: string, direction: -1 | 1) => setPreset(p => ({ ...p, prompt_order: p.prompt_order.map(g => {
    if (g !== activeOrder(p)) return g;
    const list = [...g.order], i = list.findIndex(x => x.identifier === id), j = i + direction;
    if (j < 0 || j >= list.length) return g;
    [list[i], list[j]] = [list[j], list[i]]; return { ...g, order: list };
  }) }));
  const onDragEnd = (event: DragEndEvent) => {
    setDraggingId(null);
    setOverId(null);
    const finalDropPosition = dropPosition;
    setDropPosition(null);
    const activeId = String(event.active.id), overId = event.over ? String(event.over.id) : '';
    if (!overId || activeId === overId) return;
    const overRect = event.over?.rect;
    const activeRect = event.active.rect.current.translated;
    const movingDown = (group?.order.findIndex(item => item.identifier === activeId) ?? -1) < (group?.order.findIndex(item => item.identifier === overId) ?? -1);
    const pointerBelowOver = finalDropPosition ? finalDropPosition === 'after' : overRect && activeRect ? activeRect.top + activeRect.height / 2 > overRect.top + overRect.height / 2 : movingDown;
    setPreset(current => ({ ...current, prompt_order: current.prompt_order.map(g => {
      if (g !== activeOrder(current)) return g;
      const list = [...g.order];
      const from = list.findIndex(item => item.identifier === activeId);
      const over = list.findIndex(item => item.identifier === overId);
      if (from < 0 || over < 0 || from === over) return g;
      const [item] = list.splice(from, 1);
      const destination = from < over
        ? (pointerBelowOver ? over : Math.max(0, over - 1))
        : (pointerBelowOver ? Math.min(list.length, over + 1) : over);
      list.splice(destination, 0, item);
      return { ...g, order: list };
    }) }));
  };
  const updateDropPreview = (event: DragOverEvent | DragMoveEvent) => {
    const over = event.over;
    setOverId(over ? String(over.id) : null);
    if (!over) { setDropPosition(null); return; }
    const activeRect = event.active.rect.current.translated;
    const pointerCenter = activeRect ? activeRect.top + activeRect.height / 2 : over.rect.top;
    setDropPosition(pointerCenter > over.rect.top + over.rect.height / 2 ? 'after' : 'before');
  };
  const addPreset = () => {
    const data = starterPreset();
    let suffix = library.length + 1, name = `新预设 ${suffix}`;
    while (library.some(item => item.name === name)) name = `新预设 ${++suffix}`;
    setPreset(data); setFileName(name); setSelected(0); notify('已创建新预设');
  };
  const deleteCurrentPreset = () => {
    if (library.length <= 1) { setConfirmDelete(false); notify('至少保留一个预设，当前预设未删除'); return; }
    const currentIndex = library.findIndex(item => item.name === fileName);
    const remaining = library.filter(item => item.name !== fileName);
    const next = remaining[Math.max(0, Math.min(currentIndex, remaining.length - 1))] ?? remaining[0];
    if (!next) return;
    setLibrary(remaining);
    setPreset(parsePreset(next.data));
    setFileName(next.name);
    setSelected(0);
    setConfirmDelete(false);
    notify(`已删除「${fileName}」`);
  };
  const importFile = async (file?: File) => {
    if (!file) return;
    try {
      const parsed = parsePreset(JSON.parse(await file.text())), name = file.name.replace(/\.json$/i, '');
      const found = library.find(item => item.name === name);
      setLibrary(current => found ? current.map(item => item.id === found.id ? { ...item, data: parsed } : item) : [...current, { id: crypto.randomUUID(), name, data: parsed }]);
      setPreset(parsed); setFileName(name); setSelected(0);
      const regexCount = presetRegexScripts(parsed).length;
      notify(regexCount ? `预设已导入 · 已回导 ${regexCount} 个绑定正则` : '预设已导入 · 未发现绑定正则');
    }
    catch (e) { notify(e instanceof Error ? e.message : '无法读取该文件'); }
  };
  const exportFile = () => {
    const blob = new Blob([JSON.stringify(preset, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `${fileName || 'preset'}.json`; a.click(); URL.revokeObjectURL(url); notify('JSON 已导出');
  };
  const buildCurrentRegexScript = (): PresetRegexScript => ({
    id: ATELIER_REGEX_ID,
    scriptName: regexName.trim() || '预设工坊正则',
    findRegex: regexFind,
    replaceString: regexReplace,
    trimStrings: regexTrim.split(/\r?\n/).filter(Boolean),
    placement: [REGEX_PLACEMENT_CODES[regexPlacement] ?? 2],
    disabled: false,
    markdownOnly: false,
    promptOnly: false,
    runOnEdit: false,
    substituteRegex: regexMacroMode === 'none' ? 0 : regexMacroMode === 'raw' ? 1 : 2,
    minDepth: -1,
    maxDepth: -1,
  });
  const bindCurrentRegex = () => {
    const script = buildCurrentRegexScript();
    setSelectedRegexId(script.id);
    setPreset(current => withPresetRegexScripts(current, [...presetRegexScripts(current).filter(item => item.id !== script.id), script]));
    notify(currentBoundRegex ? '已更新当前预设中的绑定正则' : '已绑定到当前预设');
  };
  const unbindRegex = (id: string) => {
    if (selectedRegexId === id) setSelectedRegexId(null);
    setPreset(current => withPresetRegexScripts(current, presetRegexScripts(current).filter(item => item.id !== id)));
    notify('已从当前预设解绑正则');
  };
  const loadRegexScript = (script: PresetRegexScript) => {
    setSelectedRegexId(script.id);
    setRegexName(script.scriptName || '导入正则');
    setRegexFind(script.findRegex ?? '');
    setRegexReplace(script.replaceString ?? '');
    setRegexTrim((script.trimStrings ?? []).join('\n'));
    setRegexMacroMode(script.substituteRegex === 1 ? 'raw' : script.substituteRegex === 2 ? 'escaped' : 'none');
    const placement = (script.placement ?? []).find(code => REGEX_PLACEMENT_LABELS[code]);
    setRegexPlacement(placement ? Object.entries(REGEX_PLACEMENT_CODES).find(([, code]) => code === placement)?.[0] ?? 'response' : 'response');
    setTab('正则');
    notify(`已载入「${script.scriptName || '未命名正则'}」预览`);
  };
  const startRegexPanelDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const panel = event.currentTarget.parentElement;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    regexPanelDrag.current = { offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!regexPanelDrag.current) return;
      const { offsetX, offsetY } = regexPanelDrag.current;
      setRegexPanelPosition({ x: Math.max(12, Math.min(window.innerWidth - 300, event.clientX - offsetX)), y: Math.max(70, Math.min(window.innerHeight - 180, event.clientY - offsetY)) });
    };
    const end = () => { regexPanelDrag.current = null; };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', end);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', end); };
  }, []);
  const importRegexFiles = async (files?: FileList | File[]) => {
    if (!files?.length) return;
    try {
      const imported = (await Promise.all(Array.from(files).map(async file => parseRegexScripts(JSON.parse(await file.text()))))).flat();
      if (!imported.length) throw new Error('未找到可用正则。请导入 SillyTavern 正则 JSON。');
      setPreset(current => {
        const existing = presetRegexScripts(current);
        const byId = new Map(existing.map(script => [script.id, script]));
        imported.forEach(script => byId.set(script.id, script));
        return withPresetRegexScripts(current, [...byId.values()]);
      });
      loadRegexScript(imported[0]);
      notify(`已批量导入 ${imported.length} 个正则`);
    } catch (error) {
      notify(error instanceof Error ? error.message : '无法读取正则文件');
    }
  };
  const addPrompt = () => {
    const id = `atelier_${crypto.randomUUID().replaceAll('-', '').slice(0, 10)}`;
    const item = { identifier: id, name: newName.trim() || '新提示词', role: 'system', content: '' };
    setPreset(p => ({ ...p, prompts: [...p.prompts, item], prompt_order: p.prompt_order.map(g => {
      if (g !== activeOrder(p)) return g;
      const order = [...g.order];
      const selectedId = p.prompts[selected]?.identifier;
      const explicit = insertNumber ? Math.max(0, Math.min(order.length, Number(insertNumber) - 1)) : insertBefore ? order.findIndex(o => o.identifier === insertBefore) : -1;
      const insertion = explicit >= 0 ? explicit : Math.max(0, order.findIndex(o => o.identifier === selectedId) + 1);
      order.splice(insertion, 0, { identifier: id, enabled: true });
      return { ...g, order };
    }) }));
    setSelected(preset.prompts.length); setModal(false); setNewName('新提示词'); setInsertBefore(''); setInsertNumber('');
  };
  const diagnostics = useMemo(() => {
    const issues: string[] = [];
    const ids = preset.prompts.map(p => p.identifier);
    if (new Set(ids).size !== ids.length) issues.push('条目 identifier 重复');
    for (const entry of group?.order ?? []) if (!ids.includes(entry.identifier)) issues.push(`排序引用缺失条目：${entry.identifier}`);
    return issues;
  }, [preset, group]);

  const snowParticles = Array.from({ length: 26 }, (_, index) => index);
  return <div className={`app-shell ambience-${ambience}`} style={{ '--motif-art': `url("${import.meta.env.BASE_URL}${MOTIF_SRC[theme] ?? MOTIF_SRC.island}")` } as CSSProperties}>
    <div className="glow glow-a"/><div className="glow glow-b"/><div className="grain"/>
    <div className="atmosphere" aria-hidden="true">
      {ambience === 'rain' && <div className="rain-field">{RAIN_PARTICLES.map((particle, index) => <i key={index} style={{ '--rain-left': particle.left, '--rain-top': particle.top, '--rain-length': particle.length, '--rain-width': particle.width, '--rain-angle': particle.angle, '--rain-end-angle': particle.endAngle, '--rain-drift': particle.drift, '--rain-opacity': particle.opacity, '--rain-duration': particle.duration, '--rain-delay': particle.delay } as CSSProperties}/>)}</div>}
      {ambience === 'snow' && <div className="snow-field">{snowParticles.map(index => <i key={index} style={{ '--particle': index } as CSSProperties}/>)}</div>}
    </div>
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><WandSparkles size={18}/></div><div><div className="brand-name">PRESET ATELIER <span>✳</span></div><div className="brand-sub">预设工坊 <i>·</i> {fileName}</div></div></div>
      <div className="top-actions">
        <CustomSelect className="preset-picker" ariaLabel="选择预设" value={fileName} options={[...new Set([...library.map(item => item.name), fileName])].map(name => ({ value: name, label: name }))} onChange={name => { const record = library.find(item => item.name === name); if (record) { setPreset(record.data); setFileName(record.name); setSelected(0); } }}/>
        <button className="icon-button preset-delete" type="button" aria-label={library.length > 1 ? `删除预设 ${fileName}` : '至少保留一个预设，无法删除'} title={library.length > 1 ? '删除当前预设' : '至少保留一个预设'} disabled={library.length <= 1} onClick={() => setConfirmDelete(true)}><Trash2 size={16}/></button>
        <button className="button subtle" onClick={addPreset}><Plus size={15}/> 新预设</button>
        <div className="theme-switch" aria-label="主题切换">{THEMES.map(t => <button key={t.id} title={`${t.label}主题 · ${t.motif}`} className={theme === t.id ? 'theme-dot selected' : 'theme-dot'} onClick={() => changeTheme(t.id)}>{t.emoji}</button>)}</div>
        <div className="ambience-switch" aria-label="氛围效果">{AMBIENCE_OPTIONS.map(option => { const Icon = option.id === 'rain' ? CloudRain : option.id === 'snow' ? Snowflake : Sun; return <button key={option.id} type="button" title={option.label} aria-label={option.label} className={ambience === option.id ? 'ambience-dot selected' : 'ambience-dot'} onClick={() => setAmbience(option.id)}><Icon size={15}/></button>; })}</div>
        <button className="button subtle" onClick={() => { window.location.hash = 'character-card'; }}><WandSparkles size={15}/> 角色卡工坊</button>
        <button className="button subtle" onClick={() => fileRef.current?.click()}><FileUp size={16}/> 导入</button>
        <button className="button primary" onClick={exportFile}><FileDown size={16}/> 导出预设</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={e => importFile(e.target.files?.[0])}/>
        <button className="button subtle" onClick={() => regexFileRef.current?.click()}><FileUp size={15}/> 导入正则</button>
        <input ref={regexFileRef} type="file" accept="application/json,.json" multiple hidden onChange={e => { void importRegexFiles(e.target.files ?? undefined); e.currentTarget.value = ''; }}/>
      </div>
    </header>
    <div className={`berry-decoration motif-${theme}`} aria-hidden="true"><img src={`${import.meta.env.BASE_URL}${MOTIF_SRC[theme] ?? MOTIF_SRC.island}`} alt=""/><span>Feeling the beauty of objects</span></div>
    <main className="workspace">
      <aside className={`panel sidebar ${tab === '正则' ? 'regex-sidebar-mode' : ''}`}>
        <div className="regex-sidebar-content"><RegexLibraryPanel scripts={boundRegexScripts} selectedId={selectedRegexId} onLoad={loadRegexScript} onDelete={unbindRegex}/></div>
        <div className="panel-heading"><div><span className="eyebrow">PROMPT ORDER</span><h2>条目 <span className="count">{ordered.length}</span></h2></div><button className="icon-button add" title="新建条目" onClick={() => setModal(true)}><Plus size={18}/></button></div>
        <label className="searchbox"><Search size={15}/><input id="global-search" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索条目与正文…"/><kbd><Command size={10}/> K</kbd></label>
        <div className="list-caption"><span>当前顺序</span><span>{enabledCount} 已启用</span></div>
        <DndContext sensors={sensors} collisionDetection={pointerFirstCollision} measuring={{ droppable: { strategy: MeasuringStrategy.Always } }} autoScroll onDragStart={event=>{setDraggingId(String(event.active.id));setOverId(null);setDropPosition(null)}} onDragMove={updateDropPreview} onDragOver={updateDropPreview} onDragCancel={()=>{setDraggingId(null);setOverId(null);setDropPosition(null)}} onDragEnd={onDragEnd}>
        <SortableContext items={visible.map(x=>x.prompt.identifier)} strategy={verticalListSortingStrategy}>
        <div className="prompt-list">{visible.map(({ prompt: item, order }) => {
          const realIndex = preset.prompts.findIndex(p => p.identifier === item.identifier);
          return <SortablePromptRow key={item.identifier} id={item.identifier} index={ordered.findIndex(x=>x.prompt.identifier===item.identifier)+1} name={item.name} role={ROLE_NAMES[item.role ?? 'system'] ?? item.role ?? 'SYSTEM'} contentLength={(item.content ?? '').length} marker={!!item.marker} enabled={order.enabled} detached={!!order.__detached} active={selected===realIndex} isOver={overId===item.identifier && draggingId!==item.identifier} dropPosition={overId===item.identifier && draggingId!==item.identifier ? dropPosition : null} onSelect={()=>setSelected(realIndex)} onToggle={()=>toggleOrder(item.identifier,!order.enabled)}/>;
        })}{visible.length === 0 && <div className="empty-list">没有找到匹配条目</div>}</div>
        </SortableContext>
        </DndContext>
        <div className="sidebar-footer"><ShieldCheck size={15}/><span>{diagnostics.length ? `${diagnostics.length} 项结构检查提示` : '结构检查通过'}</span><ChevronDown size={14}/></div>
      </aside>
      <section className="panel editor-panel">
        {tab === '正则' ? <div className="regex-canvas"><div className="regex-canvas-heading"><span className="eyebrow">RENDERED BEAUTY</span><h2>HTML 美化预览</h2><span className="regex-canvas-count">{regexPreview.error || regexPreview.matchCount + ' 个匹配'}</span></div><p className="muted">左侧主面板展示替换后的 HTML 渲染效果；右侧面板负责输入和规则设置。</p><div className="regex-canvas-body" dangerouslySetInnerHTML={{__html:regexPreview.html}}/><pre className="regex-canvas-source">{regexPreview.output}</pre></div> : prompt ? <>
          <div className="editor-heading"><div className="title-edit"><input aria-label="条目名称" value={prompt.name} onChange={e => changePrompt({ name: e.target.value })}/><span className="role-chip">{ROLE_NAMES[prompt.role ?? 'system'] ?? prompt.role}</span></div><div className="editor-actions"><button className="icon-button" title="上移" onClick={() => move(prompt.identifier, -1)}><ArrowUp size={16}/></button><button className="icon-button" title="下移" onClick={() => move(prompt.identifier, 1)}><ArrowDown size={16}/></button><CustomSelect className="role-picker" ariaLabel="消息角色" value={prompt.role ?? 'system'} options={[{ value: 'system', label: 'System' }, { value: 'user', label: 'User' }, { value: 'assistant', label: 'Assistant' }]} onChange={role => changePrompt({ role })}/></div></div>
          {prompt.marker && <div className="marker-note"><span>◇</span> 这是酒馆内置注入位，正文由角色卡、世界书或聊天记录提供。</div>}
          <div className="editor-tools"><span>正文模式</span><button className={`mode-toggle ${!renderMarkdown?'active':''}`} onClick={()=>setRenderMarkdown(v=>!v)}>{renderMarkdown?'渲染预览':'纯文本编辑'}</button><button className={highlightSyntax?'mode-toggle active':'mode-toggle'} onClick={()=>setHighlightSyntax(v=>!v)}>语法高亮 {highlightSyntax?'开':'关'}</button></div>
          {renderMarkdown ? <article className="markdown-preview">{renderContent(prompt.content ?? '',true,highlightSyntax)}</article> : <div className={`textarea-wrap ${highlightSyntax?'syntax-enabled':''}`}><pre ref={syntaxLayerRef} className="syntax-layer" aria-hidden="true">{renderContent(prompt.content ?? '',false,highlightSyntax)}<span> </span></pre><div ref={lineRailRef} className="line-rail" onScroll={e=>syncEditorScroll(e.currentTarget)}>{Array.from({length:Math.max(1,(prompt.content ?? '').split('\n').length)},(_,i)=><span key={i}>{String(i+1).padStart(2,'0')}</span>)}</div><textarea ref={textareaRef} spellCheck={false} value={prompt.content ?? ''} onScroll={e=>syncEditorScroll(e.currentTarget)} onKeyDown={handleEditorKeyDown} onChange={handleEditorChange} placeholder="在这里编写提示词…" aria-label="提示词正文"/>{macroOpen && macroSuggestions.length > 0 && <div className={`macro-menu ${macroMenuPosition.above ? 'above' : ''}`} style={{ left: macroMenuPosition.left, top: macroMenuPosition.top }} role="listbox" aria-label="宏补全">{macroSuggestions.map((item,index)=><button type="button" key={item.name} className={index===macroIndex?'selected':''} onMouseDown={event=>event.preventDefault()} onClick={()=>insertMacro(item.insertion ?? item.name)}><span>{macroMode === 'variable' ? item.name : `{{${item.insertion ?? item.name}}}`}</span><small>{item.description}</small></button>)}</div>}</div>}
          <footer className="editor-footer"><span><i className="save-dot"/> 自动保存在此浏览器</span><span>{wordCount} 词 <i>·</i> {prompt.content?.length ?? 0} 字符</span><span>Ctrl + Enter 在下方新建</span></footer>
        </> : <div className="empty-editor">从左侧选择一条提示词</div>}
      </section>
      <aside className="panel tools-panel">
        <details className="generation-settings preset-settings" open><summary>预设参数 <span>作用于整个预设</span></summary><p className="settings-hint">这些字段属于当前 Chat Completion preset，不属于某一条提示词。</p><div className="parameter-grid">{PARAMS.map(param=>{const location=parameterLocation(preset,param.keys);const current=location.scope==='oai_settings'?(preset.oai_settings as Record<string,unknown>)[location.key]:preset[location.key];return <label key={param.label}>{param.label}<input type="number" step={param.step} value={Number(current ?? param.fallback)} onChange={e=>changeParameter(param, Number(e.target.value))}/></label>})}</div></details>
        <div className="tabs">{['统计','检查','搜索','变量','正则','预览'].map(t => <button key={t} className={tab===t?'selected':''} onClick={()=>setTab(t)}>{t}</button>)}</div>
        {tab === '正则' && <div className="tool-content regex-tool"><span className="eyebrow">REGEX BEAUTIFY PREVIEW</span><h3>正则与替换预览</h3><p className="muted">按 SillyTavern 的 Find Regex、Replace With、Trim Out 逻辑即时测试。HTML 预览经过安全过滤，仅用于本地查看。</p><div className="regex-editor-grid"><label>测试输入<textarea value={regexInput} onChange={e=>setRegexInput(e.target.value)} rows={5}/></label><div><label>Find Regex<input value={regexFind} onChange={e=>setRegexFind(e.target.value)} placeholder="例如 /\\*\\*(.*?)\\*\\*/g"/></label><label>Replace With<textarea value={regexReplace} onChange={e=>setRegexReplace(e.target.value)} rows={3} placeholder="支持 {{match}}、$1、$2…"/></label><label>Trim Out<textarea value={regexTrim} onChange={e=>setRegexTrim(e.target.value)} rows={2} placeholder="每行一个要先移除的片段"/></label></div></div><div className="regex-options"><CustomSelect ariaLabel="宏处理方式" value={regexMacroMode} options={[{value:'none',label:'宏：不替换'},{value:'raw',label:'宏：原始值'},{value:'escaped',label:'宏：正则转义'}]} onChange={value=>setRegexMacroMode(value as 'none'|'raw'|'escaped')}/><CustomSelect ariaLabel="作用范围模拟" value={regexPlacement} options={[{value:'user',label:'User Input'},{value:'response',label:'AI Response'},{value:'slash',label:'Slash Commands'},{value:'world',label:'World Info'},{value:'reasoning',label:'Reasoning'}]} onChange={setRegexPlacement}/></div><div className={`regex-status ${regexPreview.error?'error':''}`}>{regexPreview.error || `${regexPreview.matchCount} 个匹配 · ${regexPreview.pattern || '等待输入'}`}<span>{regexPlacement === 'response' ? '预览 AI Response' : `预览 ${regexPlacement}`}</span></div><div className="regex-preview-grid"><section><div className="regex-preview-label">替换后的文本</div><pre className="regex-output">{regexPreview.output}</pre></section><section><div className="regex-preview-label">HTML 渲染结果</div><div className="regex-rendered" dangerouslySetInnerHTML={{__html:regexPreview.html}}/></section></div><section className="regex-binding-card"><div><span className="eyebrow">PRESET LINK</span><h4>绑定到当前预设</h4><p className="muted">绑定后会写入 <code>extensions.regex_scripts</code>，随预设 JSON 一起导出。</p></div><label className="regex-name-field">脚本名称<input value={regexName} onChange={e=>setRegexName(e.target.value)} /></label><div className="regex-binding-actions"><button type="button" className="button primary" onClick={bindCurrentRegex}>{currentBoundRegex ? '更新绑定' : '绑定正则'}</button>{currentBoundRegex && <button type="button" className="button subtle" onClick={()=>unbindRegex(currentBoundRegex.id)}>解绑当前</button>}<span className="binding-state">{currentBoundRegex ? `已绑定 · ${currentBoundRegex.placement?.map(code => REGEX_PLACEMENT_LABELS[code] ?? `Placement ${code}`).join(' / ')}` : '尚未绑定'}</span></div></section></div>}
        {tab === '统计' && <div className="tool-content"><span className="eyebrow">WORKSPACE SNAPSHOT</span><div className="big-stat">{enabledCount}<small> / {ordered.length}</small></div><p className="muted">已启用条目</p><div className="stat-divider"/><div className="stat-line"><span>提示词总量</span><b>{preset.prompts.length}</b></div><div className="stat-line"><span>可编辑正文</span><b>{preset.prompts.filter(p=>!p.marker).length}</b></div><div className="stat-line"><span>预设参数字段</span><b>{Object.keys(preset).length - 2}</b></div><div className="tip-card"><span>✦</span><p>导入后未修改的字段会在导出时完整保留。</p></div></div>}
        {tab === '检查' && <div className="tool-content"><span className="eyebrow">PRESET DIAGNOSTICS</span><h3>{diagnostics.length ? '需要留意' : '预设结构正常'}</h3><p className="muted">检查条目 ID 和顺序引用</p>{diagnostics.length ? diagnostics.map(x=><div className="diag-item" key={x}>{x}</div>) : <div className="check-card"><Check size={17}/> prompts 与 prompt_order 可解析</div>}<div className="tip-card"><span>i</span><p>未知顶层字段与条目字段会随原文件一同导出。</p></div></div>}
        {tab === '搜索' && <div className="tool-content search-tool"><span className="eyebrow">GLOBAL SEARCH</span><h3>查找与替换</h3><label className="tool-input-label">查找<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="名称、正文或正则表达式"/></label><label className="tool-input-label">替换为<input value={replaceText} onChange={e=>setReplaceText(e.target.value)} placeholder="留空表示删除匹配内容"/></label><div className="search-options"><button type="button" className={`mode-toggle ${searchRegex?'active':''}`} onClick={()=>setSearchRegex(value=>!value)}>正则</button><button type="button" className={`mode-toggle ${searchCaseSensitive?'active':''}`} onClick={()=>setSearchCaseSensitive(value=>!value)}>区分大小写</button></div><p className={`muted ${searchRegex && query && !searchPattern ? 'search-error' : ''}`}>{searchRegex && query && !searchPattern ? '正则表达式无效，请检查语法。' : query ? `找到 ${searchResults.length} 处匹配，可点击结果定位到条目。` : '搜索会同时检查条目名称与正文。'}</p><button type="button" className="button primary replace-button" disabled={!query || !searchResults.length} onClick={replaceAllMatches}>批量替换 {searchResults.length ? `(${searchResults.length})` : ''}</button><div className="search-results">{searchResults.slice(0,80).map((result,index)=><button type="button" className="search-result" key={`${result.identifier}-${result.field}-${result.index}-${index}`} onClick={()=>focusSearchResult(result)}><span>{String(index+1).padStart(2,'0')}</span><div><b>{result.name} · {result.field === 'name' ? '名称' : '正文'}</b><small>{result.excerpt}</small></div></button>)}{searchResults.length > 80 && <small className="muted">仅展示前 80 个结果。</small>}{query && !searchResults.length && searchPattern && <div className="empty-list">没有找到匹配内容</div>}</div></div>}
        {tab === '变量' && <div className="tool-content variable-tool"><span className="eyebrow">MACRO INSPECTOR</span><h3>宏与变量</h3><p className="muted">按来源、作用域和读写操作查看。SillyTavern 内置宏、酒馆助手变量与自定义/未知宏会分开标记。</p><input className="variable-filter-input" value={variableQuery} onChange={e=>setVariableQuery(e.target.value)} placeholder="筛选变量名或宏名…"/><div className="variable-filters"><CustomSelect className="variable-filter-select" ariaLabel="变量来源" value={variableSourceFilter} options={[{value:'all',label:'全部来源'},{value:'sillytavern',label:'SillyTavern'},{value:'tavern-helper',label:'酒馆助手'},{value:'custom',label:'自定义 / 未知'}]} onChange={setVariableSourceFilter}/><CustomSelect className="variable-filter-select" ariaLabel="变量操作" value={variableOperationFilter} options={[{value:'all',label:'全部操作'},{value:'get',label:'GET / 读取'},{value:'set',label:'SET / 写入'},{value:'other',label:'更新 / 检查 / 删除'}]} onChange={setVariableOperationFilter}/><CustomSelect className="variable-filter-select scope-select" ariaLabel="变量作用域" value={variableScopeFilter} options={[{value:'all',label:'全部作用域'},{value:'local',label:'local 局部'},{value:'global',label:'global 全局'},{value:'preset',label:'preset 预设'},{value:'character',label:'character 角色卡'},{value:'chat',label:'chat 聊天'},{value:'message',label:'message 楼层'},{value:'context',label:'上下文宏'},{value:'custom',label:'自定义'}]} onChange={setVariableScopeFilter}/></div><p className="muted">显示 {filteredVariables.length} / {variables.length} 项；点击位置可跳转到对应条目和正文。</p>{filteredVariables.length ? <div className="variable-list">{filteredVariables.map(row=><article className={`variable-row-card ${row.kind}`} key={row.key}><div className="variable-row-head"><span className={`variable-kind ${row.source}`}>{row.source === 'sillytavern' ? 'ST' : row.source === 'tavern-helper' ? '助手' : '自定义'}</span><b>{`{{${row.name}}}`}</b><small>{row.scope}</small></div><div className="variable-counts"><span>读取 {row.getCount}</span><span>写入 {row.setCount}</span><span>其他 {row.updateCount}</span></div><div className="variable-locations">{row.locations.map((location,index)=><button type="button" key={`${row.key}-${location.index}-${index}`} title={location.expression} onClick={()=>focusVariableLocation(location)}><b>{location.operation === 'get' ? 'GET' : location.operation === 'set' ? 'SET' : location.operation === 'update' ? 'UPDATE' : location.operation === 'macro' ? 'MACRO' : location.operation.toUpperCase()}</b><small>{location.promptName} · 第 {location.line} 行</small></button>)}</div></article>)}</div> : <div className="empty-list">没有符合筛选条件的宏或变量</div>}</div>}
        {tab === '预览' && <div className="tool-content preview-tool"><span className="eyebrow">ASSEMBLED PROMPT</span><h3>User 消息后的完整上下文</h3><p className="muted">输入一条 User 消息后，下面会按当前 prompt_order 模拟 SillyTavern 的消息拼装；后置指令会显示在 User 消息之后。&#123;&#123;lastUserMessage&#125;&#125; 与 &#123;&#123;lastMessage&#125;&#125; 会解析为这条模拟消息。这里只做本地预览，不会真的发送请求。</p><div className="preview-context"><label>char<input value={previewContext.char} onChange={e=>updatePreviewContext('char',e.target.value)}/></label><label>user<input value={previewContext.user} onChange={e=>updatePreviewContext('user',e.target.value)}/></label><label>persona<input value={previewContext.persona} onChange={e=>updatePreviewContext('persona',e.target.value)}/></label><label>世界书模拟<textarea value={previewContext.world} onChange={e=>updatePreviewContext('world',e.target.value)} rows={2}/></label><label>聊天记录模拟<textarea value={previewContext.chat} onChange={e=>updatePreviewContext('chat',e.target.value)} rows={2}/></label><label className="preview-user-input">模拟发送的 User 消息<textarea value={previewContext.userMessage} onChange={e=>updatePreviewContext('userMessage',e.target.value)} rows={3}/></label></div><div className="preview-messages">{previewMessages.map((message,i)=><article className={`preview-message ${message.source === 'user' ? 'preview-user-message' : ''}`} key={`${message.identifier}-${i}`}><div className="preview-message-head"><span>{String(i+1).padStart(2,'0')}</span><b>{message.role === 'chat' ? 'CHAT HISTORY' : message.role === 'user' ? 'USER' : ROLE_NAMES[message.role] ?? message.role.toUpperCase()}</b><small>{message.name}</small></div><pre>{message.content}</pre></article>)}{!previewMessages.length && <div className="empty-list">没有启用的条目</div>}</div></div>}
      </aside>
    </main>
    {tab === '正则' && <div className="regex-floating-panel" style={{ left: regexPanelPosition.x, top: regexPanelPosition.y }}><div className="regex-floating-grip" onPointerDown={startRegexPanelDrag}><Grip size={14}/><span>绑定正则 · 可拖动</span></div><RegexLibraryPanel floating scripts={boundRegexScripts} selectedId={selectedRegexId} onLoad={loadRegexScript} onDelete={unbindRegex}/></div>}
    {toast && <div className="toast"><Check size={15}/>{toast}</div>}
    {modal && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(false)}}><div className="modal"><button className="modal-close" onClick={()=>setModal(false)}><X size={18}/></button><span className="eyebrow">NEW PROMPT</span><h2>添加条目</h2><p>可放在当前条目之后，或输入编号，直接插入到该条目前面。</p><input autoFocus value={newName} onChange={e=>setNewName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')addPrompt()}}/><label className="insert-select">放在编号前面<input type="number" min="1" max={ordered.length} placeholder="留空：当前条目之后" value={insertNumber} onChange={e=>setInsertNumber(e.target.value)}/></label><label className="insert-select">或选择条目前面<CustomSelect ariaLabel="选择插入位置" value={insertBefore} options={[{ value: '', label: '当前条目之后' }, ...ordered.map(({prompt:item},i) => ({ value: item.identifier, label: `#${String(i+1).padStart(2,'0')} ${item.name} 之前` }))]} onChange={value => { setInsertBefore(value); setInsertNumber(''); }}/></label><div className="modal-actions"><button className="button subtle" onClick={()=>setModal(false)}>取消</button><button className="button primary" onClick={addPrompt}><Plus size={15}/> 创建条目</button></div></div></div>}
    {confirmDelete && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setConfirmDelete(false)}}><div className="modal danger-modal"><button className="modal-close" onClick={()=>setConfirmDelete(false)}><X size={18}/></button><span className="eyebrow">DELETE PRESET</span><h2>删除当前预设？</h2><p>「{fileName}」及其本地保存内容会从此工作台移除。导出的 JSON 文件不会受影响。</p><div className="modal-actions"><button className="button subtle" onClick={()=>setConfirmDelete(false)}>取消</button><button className="button danger" onClick={deleteCurrentPreset}><Trash2 size={15}/> 确认删除</button></div></div></div>}
  </div>;
}

export default function App() {
  const [route, setRoute] = useState<'preset' | 'card'>(() => window.location.hash === '#character-card' ? 'card' : 'preset');
  const [welcomeOpen, setWelcomeOpen] = useState(() => localStorage.getItem('atelier-welcome-seen') !== 'true');
  useEffect(() => {
    const onHashChange = () => setRoute(window.location.hash === '#character-card' ? 'card' : 'preset');
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  const enter = (destination: 'preset' | 'card') => {
    localStorage.setItem('atelier-welcome-seen', 'true');
    if (destination === 'card') localStorage.setItem('atelier-character-tour-pending', 'true');
    setWelcomeOpen(false);
    if (destination === 'card') window.location.hash = 'character-card';
  };
  return <>
    {route === 'card' ? <CharacterCardPage/> : <PresetPage/>}
    {welcomeOpen && route === 'preset' && <div className="welcome-backdrop" role="presentation">
      <section className="welcome-modal" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
        <div className="welcome-art"><div className="welcome-orb"><WandSparkles size={28}/></div><span>PRESET ATELIER</span><i>✳</i></div>
        <div className="welcome-copy"><span className="eyebrow">WELCOME / SHADOW</span><h1 id="welcome-title">预设工坊 &amp; 角色卡编辑</h1><p className="welcome-byline">by shadow</p><p className="welcome-description">把提示词、角色设定、开场白和角色书，放进一个更容易理解、也更容易检查的工作台。</p></div>
        <div className="welcome-choices"><button className="welcome-choice preset-choice" onClick={() => enter('preset')}><span className="welcome-choice-icon"><FileText size={20}/></span><span><strong>先编辑预设</strong><small>管理条目、变量、正则和请求预览</small></span><ChevronDown size={17} className="welcome-arrow"/></button><button className="welcome-choice card-choice" onClick={() => enter('card')}><span className="welcome-choice-icon"><WandSparkles size={20}/></span><span><strong>先编辑角色卡</strong><small>创建角色、编写开场白并绑定角色书</small></span><ChevronDown size={17} className="welcome-arrow"/></button></div>
        <div className="welcome-footer"><button className="text-action" onClick={() => enter('preset')}>先看看工作台</button><span>之后可以在帮助入口重新查看引导</span></div>
      </section>
    </div>}
  </>;
}
