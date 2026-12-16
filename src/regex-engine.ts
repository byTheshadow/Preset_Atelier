export type RegexSubstituteMode = 0 | 1 | 2;

export type RegexPreviewContext = Record<string, string>;

export type RegexPreviewResult = {
  output: string;
  matchCount: number;
  pattern: string;
};

function isEscaped(source: string, index: number) {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && source[cursor] === '\\'; cursor -= 1) backslashes += 1;
  return backslashes % 2 === 1;
}

export function parseRegexSource(source: string) {
  const value = source.trim();
  if (!value.startsWith('/')) return new RegExp(value);
  let closing = -1;
  for (let index = value.length - 1; index > 0; index -= 1) {
    if (value[index] === '/' && !isEscaped(value, index)) {
      closing = index;
      break;
    }
  }
  if (closing < 1) throw new Error('Find Regex 的斜杠格式不完整');
  return new RegExp(value.slice(1, closing), value.slice(closing + 1));
}

function escapeRegexMacro(value: string) {
  return value
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
    .replace(/[\\^$.*+?()[\]{}|\/]/g, '\\$&');
}

function expandMacros(value: string, context: RegexPreviewContext) {
  return value.replace(/\{\{([^{}]+)\}\}/gi, (_whole, rawName: string) => {
    const key = rawName.trim().split('::')[0].trim().toLowerCase();
    return key in context ? context[key] : _whole;
  });
}

function filterString(value: unknown, trimStrings: string[], context: RegexPreviewContext) {
  return trimStrings.reduce((result, trimString) => result.replaceAll(expandMacros(trimString, context), ''), String(value ?? ''));
}

/**
 * Local preview of SillyTavern's runRegexScript. Both editors use this helper
 * so capture groups, trim strings, and substituteRegex have one semantic path.
 */
export function runRegexPreview({
  input,
  findRegex,
  replaceString,
  trimStrings,
  substituteRegex = 0,
  macros = {},
}: {
  input: string;
  findRegex: string;
  replaceString: string;
  trimStrings: string[];
  substituteRegex?: RegexSubstituteMode;
  macros?: RegexPreviewContext;
}): RegexPreviewResult {
  const findSource = substituteRegex === 0
    ? findRegex
    : expandMacros(findRegex, substituteRegex === 2
      ? Object.fromEntries(Object.entries(macros).map(([key, value]) => [key, escapeRegexMacro(value)]))
      : macros);
  const pattern = parseRegexSource(findSource);
  let matchCount = 0;
  const output = input.replace(pattern, (...args: unknown[]) => {
    matchCount += 1;
    const matched = String(args[0] ?? '');
    const offsetIndex = args.findIndex((value, index) => index > 0 && typeof value === 'number');
    const captures = args.slice(1, offsetIndex < 0 ? undefined : offsetIndex);
    const groups = args.length && args[args.length - 1] && typeof args[args.length - 1] === 'object'
      ? args[args.length - 1] as Record<string, unknown>
      : {};
    const replacement = replaceString.replace(/\{\{match\}\}/gi, '$0');
    const withGroups = replacement.replace(/\$(\d+)|\$<([^>]+)>/g, (_, number: string, name: string) => {
      const value = number ? (number === '0' ? matched : captures[Number(number) - 1]) : groups[name];
      return filterString(value, trimStrings, macros);
    });
    return expandMacros(withGroups, macros);
  });
  return { output, matchCount, pattern: pattern.toString() };
}
