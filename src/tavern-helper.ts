import type { JsonValue, TavernCardData } from './character-card';

export type TavernHelperScriptButton = { name: string; visible: boolean };

export type TavernHelperScript = {
  type: 'script';
  enabled: boolean;
  name: string;
  id: string;
  content: string;
  info: string;
  button: { enabled: boolean; buttons: TavernHelperScriptButton[] };
  export_with: { data: boolean; button: boolean };
  data: Record<string, JsonValue>;
  [key: string]: JsonValue;
};

export type TavernHelperScriptFolder = {
  type: 'folder';
  enabled: boolean;
  name: string;
  id: string;
  icon: string;
  color: string;
  scripts: TavernHelperScript[];
  [key: string]: JsonValue;
};

export type TavernHelperScriptTree = TavernHelperScript | TavernHelperScriptFolder;

export type ScriptDiagnostic = {
  severity: 'error' | 'warning' | 'info';
  message: string;
  line?: number;
};

const asRecord = (value: unknown): Record<string, JsonValue> => value && typeof value === 'object' && !Array.isArray(value)
  ? structuredClone(value as Record<string, JsonValue>) : {};

const asString = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback;

const scriptId = () => `script-${crypto.randomUUID()}`;

function normalizeButton(value: unknown): TavernHelperScriptButton {
  const source = asRecord(value);
  return { name: asString(source.name, '新按钮'), visible: source.visible !== false };
}

function normalizeScript(value: unknown): TavernHelperScript {
  const source = asRecord(value);
  const button = asRecord(source.button);
  return {
    ...source,
    type: 'script',
    enabled: source.enabled !== false,
    name: asString(source.name, '未命名脚本'),
    id: asString(source.id, scriptId()),
    content: asString(source.content),
    info: asString(source.info),
    button: {
      ...button,
      enabled: button.enabled === true,
      buttons: Array.isArray(button.buttons) ? button.buttons.map(normalizeButton) : [],
    },
    export_with: {
      ...asRecord(source.export_with),
      data: asRecord(source.export_with).data !== false,
      button: asRecord(source.export_with).button !== false,
    },
    data: asRecord(source.data),
  };
}

function normalizeTree(value: unknown): TavernHelperScriptTree | null {
  const source = asRecord(value);
  if (source.type === 'folder') {
    return {
      ...source,
      type: 'folder',
      enabled: source.enabled !== false,
      name: asString(source.name, '未命名文件夹'),
      id: asString(source.id, `folder-${crypto.randomUUID()}`),
      icon: asString(source.icon, 'folder'),
      color: asString(source.color, '#8c9eff'),
      scripts: Array.isArray(source.scripts) ? source.scripts.map(normalizeScript) : [],
    };
  }
  if (source.type === 'script' || source.content !== undefined || source.name !== undefined) return normalizeScript(source);
  return null;
}

export function getCharacterScripts(card: TavernCardData): TavernHelperScriptTree[] {
  const helper = asRecord(card.extensions.tavern_helper);
  return Array.isArray(helper.scripts) ? helper.scripts.map(normalizeTree).filter((item): item is TavernHelperScriptTree => Boolean(item)) : [];
}

export function withCharacterScripts(card: TavernCardData, scripts: TavernHelperScriptTree[]): TavernCardData {
  const helper = asRecord(card.extensions.tavern_helper);
  return { ...card, extensions: { ...card.extensions, tavern_helper: { ...helper, scripts } } };
}

export function emptyTavernHelperScript(name = '新脚本'): TavernHelperScript {
  return { type: 'script', enabled: true, name, id: scriptId(), content: '// 在这里编写酒馆助手脚本\n', info: '', button: { enabled: false, buttons: [] }, export_with: { data: true, button: true }, data: {} };
}

export function scriptCount(scripts: TavernHelperScriptTree[]) {
  return scripts.reduce((total, item) => total + (item.type === 'folder' ? item.scripts.length : 1), 0);
}

const OFFICIAL_APIS = new Set([
  'eventOn', 'eventOnce', 'eventMake', 'eventEmit', 'getButtonEvent', 'getScriptButtons', 'getScriptName', 'getScriptInfo',
  'getScriptTrees', 'replaceScriptTrees', 'updateScriptTreesWith', 'replaceScriptButtons', 'updateScriptButtonsWith',
  'appendInexistentScriptButtons', 'replaceScriptInfo', 'triggerSlash', 'getVariable', 'replaceVariable', 'updateVariable',
  'getCharacter', 'replaceCharacter', 'updateCharacterWith', 'getWorldbook', 'replaceWorldbook', 'updateWorldbookWith',
  'generate', 'generateRaw', 'getChatMessages', 'getCurrentChatId', 'getCurrentCharacterName', 'getCurrentCharacterId',
  'getTavernHelperVersion', 'toastr', '$', '_', 'fetch', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval',
]);

function lineOf(source: string, index: number) { return source.slice(0, index).split(/\r?\n/).length; }

export function checkTavernHelperScript(script: TavernHelperScript): ScriptDiagnostic[] {
  const diagnostics: ScriptDiagnostic[] = [];
  if (!script.id.trim()) diagnostics.push({ severity: 'error', message: '脚本缺少 id，导入酒馆后可能无法稳定识别。' });
  if (!script.name.trim()) diagnostics.push({ severity: 'warning', message: '脚本名称为空，建议补充名称。' });
  if (!script.content.trim()) diagnostics.push({ severity: 'warning', message: '脚本内容为空，启用后不会执行任何逻辑。' });

  if (script.content.trim()) {
    const hasModuleSyntax = /(^|\n)\s*(?:import\s+|export\s+)/m.test(script.content);
    try {
      if (!hasModuleSyntax) {
        const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as FunctionConstructor;
        AsyncFunction(`"use strict";\n${script.content}`);
      }
    }
    catch (error) {
      const message = error instanceof Error ? error.message : 'JavaScript 语法错误';
      const line = Number(message.match(/line\s+(\d+)/i)?.[1] ?? 0) || undefined;
      diagnostics.push({ severity: 'error', message: `JavaScript 语法检查失败：${message}`, line });
    }
  }

  const buttonNames = new Set<string>();
  const duplicateButtonNames = new Set<string>();
  script.button.buttons.forEach(button => {
    const name = button.name.trim();
    if (!name) diagnostics.push({ severity: 'error', message: '脚本按钮名称不能为空；酒馆助手需要用按钮名称生成对应事件。' });
    if (buttonNames.has(name)) duplicateButtonNames.add(name);
    buttonNames.add(name);
  });
  duplicateButtonNames.forEach(name => diagnostics.push({ severity: 'warning', message: `脚本按钮列表中有重复名称“${name}”；点击事件会对应同名事件，建议保持名称唯一。` }));
  const buttonPattern = /getButtonEvent\s*\(\s*(['"`])([^'"`]+)\1\s*\)/g;
  let buttonMatch: RegExpExecArray | null;
  while ((buttonMatch = buttonPattern.exec(script.content))) {
    if (!buttonNames.has(buttonMatch[2])) diagnostics.push({ severity: 'warning', message: `脚本监听了按钮“${buttonMatch[2]}”，但脚本按钮列表中没有同名按钮。`, line: lineOf(script.content, buttonMatch.index) });
  }

  const callPattern = /\b([A-Za-z_$][\w$]*)\s*\(/g;
  const declared = new Set<string>(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof', 'console', 'Math', 'JSON', 'String', 'Number', 'Boolean', 'Array', 'Object', 'Promise', 'Date', 'RegExp', 'Error', 'Map', 'Set', 'URL', 'Blob', 'window', 'document']);
  const unknown = new Set<string>();
  let callMatch: RegExpExecArray | null;
  while ((callMatch = callPattern.exec(script.content))) {
    const name = callMatch[1];
    if (!OFFICIAL_APIS.has(name) && !declared.has(name) && !/^(log|warn|error|info|debug|parse|then|catch|push|map|filter|forEach|includes|some|find|join|replace|trim|toLocale|addEvent|removeEvent|querySelector|getElement|createElement|append|setAttribute|add|remove|now|random|resolve|reject|all)$/.test(name)) unknown.add(name);
  }
  if (unknown.size) diagnostics.push({ severity: 'info', message: `发现未能从官方接口清单确认的函数：${[...unknown].slice(0, 6).join('、')}${unknown.size > 6 ? '…' : ''}。这可能是脚本自定义函数，也可能需要额外扩展。` });
  if (/\beval\s*\(|new\s+Function\s*\(/.test(script.content)) diagnostics.push({ severity: 'warning', message: '脚本使用了动态执行代码，酒馆中可能带来安全风险，也不利于兼容性排查。' });
  if (/\bimport\s+|\bexport\s+/.test(script.content)) diagnostics.push({ severity: 'warning', message: '检测到 import/export；编辑台不会把模块脚本当作普通脚本解析，请确认当前酒馆助手版本和脚本执行方式支持模块语法。' });
  if (/\bwindow\.parent\b|\btop\.location\b/.test(script.content)) diagnostics.push({ severity: 'warning', message: '脚本访问了 iframe 外层窗口，可能受浏览器同源策略或酒馆助手隔离环境影响。' });
  if (!script.button.enabled && script.button.buttons.length) diagnostics.push({ severity: 'info', message: '脚本有按钮定义但按钮功能未启用；酒馆中不会显示这组按钮。' });
  if (script.button.enabled && !script.button.buttons.some(button => button.visible && button.name.trim())) diagnostics.push({ severity: 'warning', message: '脚本按钮功能已启用，但没有可见且有名称的按钮；酒馆中不会显示可用按钮。' });
  if (!script.button.enabled && /getButtonEvent\s*\(/.test(script.content)) diagnostics.push({ severity: 'warning', message: '脚本正在监听按钮事件，但按钮功能未启用；请开启按钮功能，或移除对应监听代码。' });
  return diagnostics;
}

export function checkCharacterScripts(scripts: TavernHelperScriptTree[]): ScriptDiagnostic[] {
  const diagnostics: ScriptDiagnostic[] = [];
  const ids = new Set<string>();
  scripts.forEach(item => {
    if (ids.has(item.id)) diagnostics.push({ severity: 'error', message: `脚本树中存在重复 id：${item.id}` });
    ids.add(item.id);
    if (item.type === 'folder') item.scripts.forEach(script => {
      if (ids.has(script.id)) diagnostics.push({ severity: 'error', message: `脚本树中存在重复 id：${script.id}` });
      ids.add(script.id);
      diagnostics.push(...checkTavernHelperScript(script));
    });
    else diagnostics.push(...checkTavernHelperScript(item));
  });
  return diagnostics;
}
