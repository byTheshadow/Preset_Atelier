import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, Command, FileDown, FileUp, Grip, Plus, Search, ShieldCheck, WandSparkles, X } from 'lucide-react';
import { DndContext, DragOverlay, MeasuringStrategy, PointerSensor, closestCenter, pointerWithin, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { activeOrder, parsePreset, starterPreset, type OrderItem, type Preset, type Prompt } from './preset';

const THEMES = [
  { id: 'island', label: '青屿', emoji: '◌', motif: '蓝莓切片' }, { id: 'citrus', label: '柑橘', emoji: '✳', motif: '柑橘切片' },
  { id: 'violet', label: '紫雾', emoji: '✧', motif: '漂浮水母' }, { id: 'berry', label: '莓果', emoji: '✿', motif: '花朵切片' },
];
const MOTIF_SRC: Record<string, string> = { island: '/xray-berry.svg', citrus: '/xray-citrus.svg', violet: '/xray-jellyfish.svg', berry: '/xray-flower.svg' };
const pointerFirstCollision: CollisionDetection = args => {
  const pointerHits = pointerWithin(args).filter(hit => hit.id !== args.active.id);
  return pointerHits.length ? pointerHits : closestCenter(args);
};
const ROLE_NAMES: Record<string, string> = { system: 'SYSTEM', assistant: 'ASSISTANT', user: 'USER' };
type PresetRecord = { id: string; name: string; data: Preset };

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

function SortablePromptRow({ id, index, name, role, contentLength, marker, enabled, active, isOver, onSelect, onToggle }: {
  id: string; index: number; name: string; role: string; contentLength: number; marker: boolean; enabled: boolean; active: boolean; isOver: boolean; onSelect: () => void; onToggle: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={`prompt-row ${active ? 'active' : ''} ${isDragging ? 'dragging' : ''} ${isOver ? 'drop-target' : ''}`}>
    <button className="row-main" onClick={onSelect}><span className="drag-handle" {...attributes} {...listeners} onClick={e=>e.stopPropagation()} aria-label={`拖动排序：${name}`}><Grip className="grip" size={15}/></span><span className="row-number">{String(index).padStart(2,'0')}</span><span className="row-copy"><strong>{name}</strong><small>{role} <i>·</i> {marker ? '酒馆注入位' : `${contentLength} 字符`}</small></span></button>
    <button className={`toggle ${enabled ? 'on' : ''}`} aria-label={`${enabled ? '关闭' : '开启'} ${name}`} onClick={onToggle}><span/></button>
  </div>;
}

export default function App() {
  const [preset, setPreset] = useState<Preset>(() => {
    try { const raw = localStorage.getItem('atelier-preset'); return raw ? parsePreset(JSON.parse(raw)) : starterPreset(); }
    catch { return starterPreset(); }
  });
  const [selected, setSelected] = useState(0);
  const [theme, setTheme] = useState(() => localStorage.getItem('atelier-theme') || 'island');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState('统计');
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
  const [renderMarkdown, setRenderMarkdown] = useState(false);
  const [highlightSyntax, setHighlightSyntax] = useState(true);
  const [modal, setModal] = useState(false);
  const [newName, setNewName] = useState('新提示词');
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const syntaxLayerRef = useRef<HTMLPreElement>(null);
  const lineRailRef = useRef<HTMLDivElement>(null);
  const prompt = preset.prompts[selected];
  const group = activeOrder(preset);
  const ordered = useMemo(() => {
    const byId = new Map(preset.prompts.map(p => [p.identifier, p]));
    return (group?.order ?? []).map(o => ({ order: o, prompt: byId.get(o.identifier) })).filter((x): x is { order: OrderItem; prompt: Prompt } => !!x.prompt);
  }, [preset, group]);
  const visible = ordered.filter(x => `${x.prompt.name} ${x.prompt.content ?? ''}`.toLowerCase().includes(query.toLowerCase()));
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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); document.getElementById('global-search')?.focus(); }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); setModal(true); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, []);
  const notify = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 2200); };
  const changePrompt = (patch: Record<string, unknown>) => setPreset(p => ({ ...p, prompts: p.prompts.map((item, i) => i === selected ? { ...item, ...patch } : item) }));
  const changeOrder = (id: string, patch: Record<string, unknown>) => setPreset(p => ({ ...p, prompt_order: p.prompt_order.map(g => g === activeOrder(p) ? { ...g, order: g.order.map(o => o.identifier === id ? { ...o, ...patch } : o) } : g) }));
  const move = (id: string, direction: -1 | 1) => setPreset(p => ({ ...p, prompt_order: p.prompt_order.map(g => {
    if (g !== activeOrder(p)) return g;
    const list = [...g.order], i = list.findIndex(x => x.identifier === id), j = i + direction;
    if (j < 0 || j >= list.length) return g;
    [list[i], list[j]] = [list[j], list[i]]; return { ...g, order: list };
  }) }));
  const moveTo = (id: string, beforeId: string) => setPreset(p => ({ ...p, prompt_order: p.prompt_order.map(g => {
    if (g !== activeOrder(p)) return g;
    const list = [...g.order], from = list.findIndex(x => x.identifier === id), to = list.findIndex(x => x.identifier === beforeId);
    if (from < 0 || to < 0 || from === to) return g;
    const [item] = list.splice(from, 1); list.splice(to, 0, item); return { ...g, order: list };
  }) }));
  const onDragEnd = (event: DragEndEvent) => {
    setDraggingId(null);
    setOverId(null);
    const activeId = String(event.active.id), overId = event.over ? String(event.over.id) : '';
    if (overId && activeId !== overId) moveTo(activeId, overId);
  };
  const addPreset = () => {
    const data = starterPreset();
    let suffix = library.length + 1, name = `新预设 ${suffix}`;
    while (library.some(item => item.name === name)) name = `新预设 ${++suffix}`;
    setPreset(data); setFileName(name); setSelected(0); notify('已创建新预设');
  };
  const importFile = async (file?: File) => {
    if (!file) return;
    try {
      const parsed = parsePreset(JSON.parse(await file.text())), name = file.name.replace(/\.json$/i, '');
      const found = library.find(item => item.name === name);
      setLibrary(current => found ? current.map(item => item.id === found.id ? { ...item, data: parsed } : item) : [...current, { id: crypto.randomUUID(), name, data: parsed }]);
      setPreset(parsed); setFileName(name); setSelected(0); notify('预设已导入');
    }
    catch (e) { notify(e instanceof Error ? e.message : '无法读取该文件'); }
  };
  const exportFile = () => {
    const blob = new Blob([JSON.stringify(preset, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `${fileName || 'preset'}.json`; a.click(); URL.revokeObjectURL(url); notify('JSON 已导出');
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

  return <div className="app-shell">
    <div className="glow glow-a"/><div className="glow glow-b"/><div className="grain"/>
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><WandSparkles size={18}/></div><div><div className="brand-name">PRESET ATELIER <span>✳</span></div><div className="brand-sub">预设工坊 <i>·</i> {fileName}</div></div></div>
      <div className="top-actions">
        <select className="preset-picker" aria-label="选择预设" value={fileName} onChange={e => { const record = library.find(item => item.name === e.target.value); if (record) { setPreset(record.data); setFileName(record.name); setSelected(0); } }}>
          {[...new Set([...library.map(item => item.name), fileName])].map(name => <option key={name} value={name}>{name}</option>)}
        </select>
        <button className="button subtle" onClick={addPreset}><Plus size={15}/> 新预设</button>
        <div className="theme-switch" aria-label="主题切换">{THEMES.map(t => <button key={t.id} title={`${t.label}主题 · ${t.motif}`} className={theme === t.id ? 'theme-dot selected' : 'theme-dot'} onClick={() => setTheme(t.id)}>{t.emoji}</button>)}</div>
        <button className="button subtle" onClick={() => fileRef.current?.click()}><FileUp size={16}/> 导入</button>
        <button className="button primary" onClick={exportFile}><FileDown size={16}/> 导出预设</button>
        <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={e => importFile(e.target.files?.[0])}/>
      </div>
    </header>
    <div className={`berry-decoration motif-${theme}`} aria-hidden="true"><img src={MOTIF_SRC[theme] ?? MOTIF_SRC.island} alt=""/><span>Feeling the beauty of objects</span></div>
    <main className="workspace">
      <aside className="panel sidebar">
        <div className="panel-heading"><div><span className="eyebrow">PROMPT ORDER</span><h2>条目 <span className="count">{ordered.length}</span></h2></div><button className="icon-button add" title="新建条目" onClick={() => setModal(true)}><Plus size={18}/></button></div>
        <label className="searchbox"><Search size={15}/><input id="global-search" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索条目与正文…"/><kbd><Command size={10}/> K</kbd></label>
        <div className="list-caption"><span>当前顺序</span><span>{enabledCount} 已启用</span></div>
        <DndContext sensors={sensors} collisionDetection={pointerFirstCollision} measuring={{ droppable: { strategy: MeasuringStrategy.Always } }} autoScroll onDragStart={event=>{setDraggingId(String(event.active.id));setOverId(null)}} onDragOver={event=>setOverId(event.over ? String(event.over.id) : null)} onDragCancel={()=>{setDraggingId(null);setOverId(null)}} onDragEnd={onDragEnd}>
        <SortableContext items={visible.map(x=>x.prompt.identifier)} strategy={verticalListSortingStrategy}>
        <div className="prompt-list">{visible.map(({ prompt: item, order }) => {
          const realIndex = preset.prompts.findIndex(p => p.identifier === item.identifier);
          return <SortablePromptRow key={item.identifier} id={item.identifier} index={ordered.findIndex(x=>x.prompt.identifier===item.identifier)+1} name={item.name} role={ROLE_NAMES[item.role ?? 'system'] ?? item.role ?? 'SYSTEM'} contentLength={(item.content ?? '').length} marker={!!item.marker} enabled={order.enabled} active={selected===realIndex} isOver={overId===item.identifier && draggingId!==item.identifier} onSelect={()=>setSelected(realIndex)} onToggle={()=>changeOrder(item.identifier,{enabled:!order.enabled})}/>;
        })}{visible.length === 0 && <div className="empty-list">没有找到匹配条目</div>}</div>
        </SortableContext><DragOverlay dropAnimation={{ duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' }}>{draggingId ? <div className="drag-overlay">{preset.prompts.find(item=>item.identifier===draggingId)?.name}</div> : null}</DragOverlay>
        </DndContext>
        <div className="sidebar-footer"><ShieldCheck size={15}/><span>{diagnostics.length ? `${diagnostics.length} 项结构检查提示` : '结构检查通过'}</span><ChevronDown size={14}/></div>
      </aside>
      <section className="panel editor-panel">
        {prompt ? <>
          <div className="editor-heading"><div className="title-edit"><input aria-label="条目名称" value={prompt.name} onChange={e => changePrompt({ name: e.target.value })}/><span className="role-chip">{ROLE_NAMES[prompt.role ?? 'system'] ?? prompt.role}</span></div><div className="editor-actions"><button className="icon-button" title="上移" onClick={() => move(prompt.identifier, -1)}><ArrowUp size={16}/></button><button className="icon-button" title="下移" onClick={() => move(prompt.identifier, 1)}><ArrowDown size={16}/></button><select aria-label="消息角色" value={prompt.role ?? 'system'} onChange={e => changePrompt({ role: e.target.value })}><option value="system">System</option><option value="user">User</option><option value="assistant">Assistant</option></select></div></div>
          {prompt.marker && <div className="marker-note"><span>◇</span> 这是酒馆内置注入位，正文由角色卡、世界书或聊天记录提供。</div>}
          <details className="generation-settings"><summary>生成参数 <span>与导入预设字段对应</span></summary><div className="parameter-grid">{PARAMS.map(param=>{const location=parameterLocation(preset,param.keys);const current=location.scope==='oai_settings'?(preset.oai_settings as Record<string,unknown>)[location.key]:preset[location.key];return <label key={param.label}>{param.label}<input type="number" step={param.step} value={Number(current ?? param.fallback)} onChange={e=>setPreset(p=>location.scope==='oai_settings'?({...p,oai_settings:{...(p.oai_settings as Record<string,unknown>),[location.key]:Number(e.target.value)}}):({...p,[location.key]:Number(e.target.value)}))}/></label>})}</div></details>
          <div className="editor-tools"><span>正文模式</span><button className={`mode-toggle ${!renderMarkdown?'active':''}`} onClick={()=>setRenderMarkdown(v=>!v)}>{renderMarkdown?'渲染预览':'纯文本编辑'}</button><button className={highlightSyntax?'mode-toggle active':'mode-toggle'} onClick={()=>setHighlightSyntax(v=>!v)}>语法高亮 {highlightSyntax?'开':'关'}</button></div>
          {renderMarkdown ? <article className="markdown-preview">{renderContent(prompt.content ?? '',true,highlightSyntax)}</article> : <div className={`textarea-wrap ${highlightSyntax?'syntax-enabled':''}`}><pre ref={syntaxLayerRef} className="syntax-layer" aria-hidden="true">{renderContent(prompt.content ?? '',false,highlightSyntax)}<span> </span></pre><div ref={lineRailRef} className="line-rail">{Array.from({length:Math.max(1,(prompt.content ?? '').split('\n').length)},(_,i)=><span key={i}>{String(i+1).padStart(2,'0')}</span>)}</div><textarea ref={textareaRef} spellCheck={false} value={prompt.content ?? ''} onScroll={e=>{if(syntaxLayerRef.current)syntaxLayerRef.current.scrollTop=e.currentTarget.scrollTop;if(lineRailRef.current)lineRailRef.current.scrollTop=e.currentTarget.scrollTop}} onChange={e => changePrompt({ content: e.target.value })} placeholder="在这里编写提示词…" aria-label="提示词正文"/></div>}
          <footer className="editor-footer"><span><i className="save-dot"/> 自动保存在此浏览器</span><span>{wordCount} 词 <i>·</i> {prompt.content?.length ?? 0} 字符</span><span>Ctrl + Enter 在下方新建</span></footer>
        </> : <div className="empty-editor">从左侧选择一条提示词</div>}
      </section>
      <aside className="panel tools-panel">
        <div className="tabs">{['统计','检查','预览'].map(t => <button key={t} className={tab===t?'selected':''} onClick={()=>setTab(t)}>{t}</button>)}</div>
        {tab === '统计' && <div className="tool-content"><span className="eyebrow">WORKSPACE SNAPSHOT</span><div className="big-stat">{enabledCount}<small> / {ordered.length}</small></div><p className="muted">已启用条目</p><div className="stat-divider"/><div className="stat-line"><span>提示词总量</span><b>{preset.prompts.length}</b></div><div className="stat-line"><span>可编辑正文</span><b>{preset.prompts.filter(p=>!p.marker).length}</b></div><div className="stat-line"><span>预设参数字段</span><b>{Object.keys(preset).length - 2}</b></div><div className="tip-card"><span>✦</span><p>导入后未修改的字段会在导出时完整保留。</p></div></div>}
        {tab === '检查' && <div className="tool-content"><span className="eyebrow">PRESET DIAGNOSTICS</span><h3>{diagnostics.length ? '需要留意' : '预设结构正常'}</h3><p className="muted">检查条目 ID 和顺序引用</p>{diagnostics.length ? diagnostics.map(x=><div className="diag-item" key={x}>{x}</div>) : <div className="check-card"><Check size={17}/> prompts 与 prompt_order 可解析</div>}<div className="tip-card"><span>i</span><p>未知顶层字段与条目字段会随原文件一同导出。</p></div></div>}
        {tab === '预览' && <div className="tool-content"><span className="eyebrow">ORDER PREVIEW</span><h3>发送顺序</h3><p className="muted">预览仅展示启用状态与正文</p>{ordered.filter(x=>x.order.enabled).map(({prompt:item},i)=><div className="preview-item" key={item.identifier}><span>{String(i+1).padStart(2,'0')}</span><div><b>{item.name}</b><small>{(item.content || (item.marker ? '由酒馆动态注入' : '空条目')).slice(0,90)}</small></div></div>)}</div>}
      </aside>
    </main>
    {toast && <div className="toast"><Check size={15}/>{toast}</div>}
    {modal && <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setModal(false)}}><div className="modal"><button className="modal-close" onClick={()=>setModal(false)}><X size={18}/></button><span className="eyebrow">NEW PROMPT</span><h2>添加条目</h2><p>可放在当前条目之后，或输入编号，直接插入到该条目前面。</p><input autoFocus value={newName} onChange={e=>setNewName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')addPrompt()}}/><label className="insert-select">放在编号前面<input type="number" min="1" max={ordered.length} placeholder="留空：当前条目之后" value={insertNumber} onChange={e=>setInsertNumber(e.target.value)}/></label><label className="insert-select">或选择条目<select value={insertBefore} onChange={e=>{setInsertBefore(e.target.value);setInsertNumber('')}}><option value="">当前条目之后</option>{ordered.map(({prompt:item},i)=><option key={item.identifier} value={item.identifier}>#{String(i+1).padStart(2,'0')} {item.name} 之前</option>)}</select></label><div className="modal-actions"><button className="button subtle" onClick={()=>setModal(false)}>取消</button><button className="button primary" onClick={addPrompt}><Plus size={15}/> 创建条目</button></div></div></div>}
  </div>;
}
