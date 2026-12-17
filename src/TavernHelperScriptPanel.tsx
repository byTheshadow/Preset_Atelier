import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Code2, Copy, FileCode2, FolderOpen, Plus, ShieldCheck, Trash2, X } from 'lucide-react';
import { checkCharacterScripts, checkTavernHelperScript, emptyTavernHelperScript, type ScriptDiagnostic, type TavernHelperScript, type TavernHelperScriptTree } from './tavern-helper';

type Props = { scripts: TavernHelperScriptTree[]; onChange: (scripts: TavernHelperScriptTree[]) => void };

const flattenScripts = (scripts: TavernHelperScriptTree[]) => scripts.flatMap(item => item.type === 'folder' ? item.scripts : [item]);

function DiagnosticList({ diagnostics }: { diagnostics: ScriptDiagnostic[] }) {
  if (!diagnostics.length) return <div className="script-check-ok"><CheckCircle2 size={16}/> 当前脚本通过基础兼容性核对</div>;
  return <div className="script-diagnostics">{diagnostics.map((item, index) => <div className={`script-diagnostic ${item.severity}`} key={`${item.message}-${index}`}><span>{item.severity === 'error' ? <AlertTriangle size={14}/> : item.severity === 'warning' ? <AlertTriangle size={14}/> : <ShieldCheck size={14}/>}</span><div><b>{item.severity === 'error' ? '错误' : item.severity === 'warning' ? '注意' : '提示'}{item.line ? ` · 第 ${item.line} 行` : ''}</b><p>{item.message}</p></div></div>)}</div>;
}

export default function TavernHelperScriptPanel({ scripts, onChange }: Props) {
  const allScripts = flattenScripts(scripts);
  const [selectedId, setSelectedId] = useState<string | null>(allScripts[0]?.id ?? null);
  const selected = allScripts.find(script => script.id === selectedId) ?? allScripts[0] ?? null;
  const diagnostics = useMemo(() => checkCharacterScripts(scripts), [scripts]);
  const selectedDiagnostics = selected ? checkTavernHelperScript(selected) : [];
  const updateSelected = (updater: (script: TavernHelperScript) => TavernHelperScript) => {
    if (!selected) return;
    onChange(scripts.map(item => item.type === 'folder'
      ? { ...item, scripts: item.scripts.map(script => script.id === selected.id ? updater(script) : script) }
      : item.id === selected.id ? updater(item) : item));
  };
  const addScript = () => {
    const next = emptyTavernHelperScript(`角色脚本 ${allScripts.length + 1}`);
    onChange([...scripts, next]);
    setSelectedId(next.id);
  };
  const addFolder = () => {
    const folder: TavernHelperScriptTree = { type: 'folder', enabled: true, name: '新脚本文件夹', id: `folder-${crypto.randomUUID()}`, icon: 'folder', color: '#8c9eff', scripts: [] };
    onChange([...scripts, folder]);
  };
  const duplicate = () => {
    if (!selected) return;
    const copy: TavernHelperScript = { ...structuredClone(selected), id: `script-${crypto.randomUUID()}`, name: `${selected.name} 副本` };
    onChange([...scripts, copy]);
    setSelectedId(copy.id);
  };
  const remove = () => {
    if (!selected) return;
    const nextScripts = scripts.reduce<TavernHelperScriptTree[]>((result, item) => {
      if (item.type === 'folder') result.push({ ...item, scripts: item.scripts.filter(script => script.id !== selected.id) });
      else if (item.id !== selected.id) result.push(item);
      return result;
    }, []);
    onChange(nextScripts);
    setSelectedId(allScripts.find(script => script.id !== selected.id)?.id ?? null);
  };
  return <div className="tavern-script-workbench">
    <div className="script-workbench-intro"><div><span className="eyebrow">TAVERN HELPER / CHARACTER SCRIPTS</span><h3>酒馆助手脚本</h3><p>脚本会写入当前角色卡的 <code>data.extensions.tavern_helper.scripts</code>，导出后由酒馆助手在 iframe 环境中运行。</p></div><div className="script-check-summary"><span className={diagnostics.some(item => item.severity === 'error') ? 'bad' : diagnostics.some(item => item.severity === 'warning') ? 'warn' : 'good'}>{diagnostics.some(item => item.severity === 'error') ? '需要修复' : diagnostics.some(item => item.severity === 'warning' ? true : false) ? '需要确认' : '结构正常'}</span><small>{allScripts.length} 个脚本 · {diagnostics.length} 条核对结果</small></div></div>
    <div className="script-workbench-grid">
      <aside className="script-tree-panel"><div className="script-tree-heading"><span>脚本库</span><div><button type="button" className="icon-button" title="新建文件夹" aria-label="新建文件夹" onClick={addFolder}><FolderOpen size={14}/></button><button type="button" className="icon-button add" title="新建脚本" aria-label="新建脚本" onClick={addScript}><Plus size={15}/></button></div></div>{scripts.map(item => item.type === 'folder' ? <div className="script-tree-folder" key={item.id}><div className="script-tree-folder-title"><FolderOpen size={13}/><span>{item.name}</span><small>{item.scripts.length}</small></div>{item.scripts.map(script => <button type="button" className={`script-tree-item ${selected?.id === script.id ? 'active' : ''}`} key={script.id} onClick={() => setSelectedId(script.id)}><span className={`script-enabled-dot ${script.enabled ? 'on' : ''}`}/><span>{script.name}</span></button>)}</div> : <button type="button" className={`script-tree-item ${selected?.id === item.id ? 'active' : ''}`} key={item.id} onClick={() => setSelectedId(item.id)}><span className={`script-enabled-dot ${item.enabled ? 'on' : ''}`}/><span>{item.name}</span></button>)}{!scripts.length && <div className="script-tree-empty">还没有角色脚本<br/><button type="button" className="button subtle" onClick={addScript}><Plus size={13}/> 新建第一个脚本</button></div>}</aside>
      <section className="script-editor-panel">{selected ? <><div className="script-editor-toolbar"><div><span className="field-key">SCRIPT ID · {selected.id}</span><h4><Code2 size={16}/> {selected.name}</h4></div><div className="script-toolbar-actions"><label className="script-enabled-toggle"><input type="checkbox" checked={selected.enabled} onChange={event => updateSelected(script => ({ ...script, enabled: event.target.checked }))}/><span>启用</span></label><button type="button" className="icon-button" title="复制脚本" aria-label="复制脚本" onClick={duplicate}><Copy size={14}/></button><button type="button" className="icon-button remove-opening" title="删除脚本" aria-label="删除脚本" onClick={remove}><Trash2 size={14}/></button></div></div><div className="script-editor-fields"><label>脚本名称<input value={selected.name} onChange={event => updateSelected(script => ({ ...script, name: event.target.value }))}/></label><label>作者说明 / info<textarea rows={2} value={selected.info} onChange={event => updateSelected(script => ({ ...script, info: event.target.value }))}/></label><label className="script-content-field"><span><b>脚本内容</b><small>按酒馆助手脚本语法编写；这里不执行用户代码，仅做静态核对。</small></span><textarea spellCheck={false} value={selected.content} onChange={event => updateSelected(script => ({ ...script, content: event.target.value }))}/></label><div className="script-button-config"><div className="field-group-title"><strong>脚本按钮</strong><span>给用户一个可以点击的操作入口；不需要交互时可以不启用。</span></div><p className="script-button-help">这是一个可选的交互区：先在下面添加按钮并勾选“显示”，再在脚本中监听同名按钮。用户点击后，酒馆助手会触发对应事件；按钮名称必须完全一致（包括空格和大小写）。例如：<code>eventOn(getButtonEvent('开始游戏'), () =&gt; {'{}'});</code>。脚本也可以用 <code>replaceScriptButtons</code> 或 <code>updateScriptButtonsWith</code> 动态增删按钮。只想让脚本自动运行时，请保持关闭。</p><label className="script-enabled-toggle"><input type="checkbox" checked={selected.button.enabled} onChange={event => updateSelected(script => ({ ...script, button: { ...script.button, enabled: event.target.checked } }))}/><span>在酒馆中显示按钮</span></label>{selected.button.buttons.map((button, index) => <div className="script-button-row" key={`${button.name}-${index}`}><input value={button.name} onChange={event => updateSelected(script => ({ ...script, button: { ...script.button, buttons: script.button.buttons.map((item, buttonIndex) => buttonIndex === index ? { ...item, name: event.target.value } : item) } }))}/><label><input type="checkbox" checked={button.visible} onChange={event => updateSelected(script => ({ ...script, button: { ...script.button, buttons: script.button.buttons.map((item, buttonIndex) => buttonIndex === index ? { ...item, visible: event.target.checked } : item) } }))}/> 显示</label><button type="button" className="icon-button" aria-label={`删除按钮 ${button.name}`} onClick={() => updateSelected(script => ({ ...script, button: { ...script.button, buttons: script.button.buttons.filter((_, buttonIndex) => buttonIndex !== index) } }))}><X size={13}/></button></div>)}<button type="button" className="button subtle" onClick={() => updateSelected(script => ({ ...script, button: { ...script.button, buttons: [...script.button.buttons, { name: '新按钮', visible: true }] } }))}><Plus size={13}/> 添加按钮</button></div></div><div className="script-check-panel"><div className="script-check-heading"><div><span className="eyebrow">COMPATIBILITY CHECK</span><h4>运行前核对</h4></div><span className="field-key">官方 ScriptTree + iframe API</span></div><DiagnosticList diagnostics={selectedDiagnostics}/><p className="script-check-note"><ShieldCheck size={13}/> 静态核对不能替代真实酒馆运行；它会检查结构、JavaScript 语法、按钮绑定和常见环境风险。</p></div></> : <div className="script-empty-editor"><FileCode2 size={28}/><h4>选择或新建一个脚本</h4><p>角色卡脚本会和角色卡一起导出。</p><button type="button" className="button primary script-create-button" onClick={addScript}><span className="script-create-button-icon" aria-hidden="true"><Plus size={16}/></span><span>新建脚本</span></button></div>}</section>
    </div>
  </div>;
}
