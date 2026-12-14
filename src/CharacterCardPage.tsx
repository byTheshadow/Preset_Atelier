import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, FileDown, FileUp, Link2, Plus, Sparkles, WandSparkles } from 'lucide-react';
import { cardForExport, draftFromCard, normalizeCharacterCard, restoreWorkspace, starterWorkspace, type CharacterDraft, type CharacterWorkspace, type GreetingEditorData } from './character-card';

type CharacterTextField = 'name' | 'description' | 'personality' | 'scenario' | 'first_mes' | 'mes_example' | 'creator_notes' | 'system_prompt' | 'post_history_instructions' | 'creator' | 'character_version';

export default function CharacterCardPage() {
  const [workspace, setWorkspace] = useState<CharacterWorkspace>(() => {
    try {
      const restored = restoreWorkspace(JSON.parse(localStorage.getItem('atelier-character-workspace') || ''));
      if (restored) return restored;
    } catch { /* fall through to the starter workspace */ }
    return starterWorkspace();
  });
  const [selected, setSelected] = useState('intro');
  const [section, setSection] = useState<'basic' | 'advanced'>('basic');
  const [notice, setNotice] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const activeDraft = workspace.characters.find(character => character.id === workspace.activeId) ?? workspace.characters[0];
  const card = activeDraft.card;
  const greetings = activeDraft.greetings;
  const current = greetings.find(item => item.id === selected) ?? greetings[0];
  const alternateCount = greetings.filter(item => item.id !== 'intro').length;

  useEffect(() => { localStorage.setItem('atelier-character-workspace', JSON.stringify(workspace)); }, [workspace]);

  const notify = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 2200);
  };

  const addGreeting = () => {
    const next = greetings.length;
    const greeting: GreetingEditorData = { id: `greeting-${next}`, title: `未命名开场白 ${next}`, tags: '新开场', active: true, content: '在这里编写新的开场白……' };
    updateDraft(draft => ({ ...draft, greetings: [...draft.greetings, greeting] }));
    setSelected(greeting.id);
  };

  const updateDraft = (updater: (draft: CharacterDraft) => CharacterDraft) => setWorkspace(currentWorkspace => ({ ...currentWorkspace, characters: currentWorkspace.characters.map(draft => draft.id === activeDraft.id ? updater(draft) : draft) }));
  const updateCard = (key: CharacterTextField, value: string) => updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, [key]: value } } }));
  const updateGreeting = (key: keyof GreetingEditorData, value: string) => updateDraft(draft => ({ ...draft, greetings: draft.greetings.map(item => item.id === selected ? { ...item, [key]: value } : item) }));
  const createCharacter = () => {
    const next = draftFromCard(normalizeCharacterCard({ spec: 'chara_card_v2', spec_version: '2.0', data: { name: '未命名角色', description: '', personality: '', scenario: '', first_mes: '', mes_example: '', creator_notes: '', system_prompt: '', post_history_instructions: '', alternate_greetings: [], tags: [], creator: '', character_version: '1.0', extensions: {} } }));
    setWorkspace(currentWorkspace => ({ activeId: next.id, characters: [...currentWorkspace.characters, next] }));
    setSelected('intro');
  };
  const deleteCharacter = () => {
    if (workspace.characters.length <= 1) { notify('至少保留一个角色草稿'); return; }
    if (!window.confirm(`确定删除「${card.data.name}」吗？`)) return;
    const remaining = workspace.characters.filter(character => character.id !== activeDraft.id);
    setWorkspace({ activeId: remaining[0].id, characters: remaining });
    setSelected('intro');
  };
  const download = (filename: string, content: string, type = 'application/json') => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
  };
  const buildCard = () => cardForExport(activeDraft);
  const exportFiles = () => {
    const slug = card.data.name.replace(/[^\w\u4e00-\u9fff-]+/g, '-') || 'character-card';
    download(`${slug}.json`, JSON.stringify(buildCard(), null, 2));
    const openingButtons = greetings.slice(1).filter(greeting => greeting.active).map((greeting, index) => `<button class="open-btn" data-swipe="${index + 1}">${String(index + 1).padStart(2, '0')}. ${greeting.title.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char)}</button>`).join('');
    const regex = { id: 'opening-router', scriptName: `${card.data.name} · 开场白导航`, findRegex: '/<KAI>\\s+([\\s\\S]*?)<\\/KAI>/gi', replaceString: `<div class="opening-intro">$1</div><div class="opening-list">${openingButtons}</div>`, trimStrings: [], placement: [2], disabled: false, markdownOnly: true, promptOnly: false, runOnEdit: false, substituteRegex: 0, minDepth: null, maxDepth: null };
    download(`${slug}-regex.json`, JSON.stringify(regex, null, 2));
  const script = `(function () {\n  const topWin = window.top || window;\n  const topDoc = topWin.document;\n  if (topWin._atelierSwipeListenerBound || !topDoc.body) return;\n  topWin._atelierSwipeListenerBound = true;\n  topDoc.body.addEventListener('click', async function (event) {\n    const target = event.target;\n    if (!(target instanceof topWin.Element)) return;\n    const button = target.closest('[data-swipe]');\n    if (!button) return;\n    const index = Number(button.getAttribute('data-swipe'));\n    if (!Number.isInteger(index) || index < 1) return;\n    event.preventDefault();\n    event.stopPropagation();\n    const context = topWin.SillyTavern?.getContext?.();\n    const chat = context?.chat?.[0];\n    if (!context || !chat?.swipes || chat.swipes.length <= index) {\n      topWin.toastr?.warning('对应开场白 swipe 不存在，请确认首条消息已包含该开场白。', '跳转失败');\n      return;\n    }\n    try {\n      chat.swipe_id = index;\n      chat.mes = chat.swipes[index];\n      await context.saveChat();\n      await context.reloadCurrentChat();\n    } catch (error) {\n      console.error('[开场白跳转] 切换失败', error);\n      topWin.toastr?.error('保存或重新加载聊天失败。', '跳转失败');\n    }\n  }, true);\n})();\n`;
    download(`${slug}-tavern-helper.js`, script, 'text/javascript');
    notify('已导出角色卡、正则脚本和酒馆助手脚本');
  };
  const importCard = async (file?: File) => {
    if (!file) return;
    try {
      const imported = draftFromCard(normalizeCharacterCard(JSON.parse(await file.text())));
      setWorkspace(currentWorkspace => ({ activeId: imported.id, characters: [...currentWorkspace.characters, imported] }));
      setSelected('intro'); notify(`已导入角色「${imported.card.data.name}」`);
    } catch { notify('导入失败：请确认这是有效的角色卡 JSON'); }
  };

  return <div className="app-shell card-page-shell">
    <div className="glow glow-a"/><div className="glow glow-b"/><div className="grain"/>
    <header className="topbar card-topbar">
      <div className="brand"><button className="brand-mark back-mark" onClick={() => { window.location.hash = ''; }} aria-label="返回预设编辑器"><ArrowLeft size={18}/></button><div><div className="brand-name">CARD ATELIER <span>✳</span></div><div className="brand-sub">角色卡工坊 <i>·</i> {card.data.name}</div></div></div>
      <div className="top-actions"><span className="workspace-badge"><span className="status-orb"/> 草稿自动保存</span><button className="button subtle" onClick={() => fileRef.current?.click()}><FileUp size={16}/> 导入角色卡</button><button className="button primary" onClick={exportFiles}><FileDown size={16}/> 导出联动包</button><input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={event => importCard(event.target.files?.[0])}/></div>
    </header>
    <div className="berry-decoration card-decoration" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}xray-berry.svg`} alt=""/><span>CHARACTER / GREETINGS / LINK</span></div>
    <main className="card-workspace">
      <aside className="panel card-sidebar">
        <div className="card-profile"><div className="avatar-orb"><Sparkles size={23}/></div><div><span className="eyebrow">CHARACTER CARD</span><h1>{card.data.name}</h1><p>{card.data.scenario || '还没有填写场景'}</p></div></div>
        <div className="card-nav-label character-library-label"><span>角色草稿</span><button className="icon-button add" onClick={createCharacter} title="新建角色"><Plus size={16}/></button></div>
        <div className="character-list">{workspace.characters.map(character => <button key={character.id} className={`character-row ${character.id === activeDraft.id ? 'active' : ''}`} onClick={() => { setWorkspace(currentWorkspace => ({ ...currentWorkspace, activeId: character.id })); setSelected('intro'); }}><span className="character-dot"/><span>{character.card.data.name || '未命名角色'}</span><small>{character.greetings.length - 1} 开场</small></button>)}</div>
        <div className="card-nav-label">编辑模块</div>
        <button className={`card-nav ${section === 'basic' ? 'active' : ''}`} onClick={() => setSection('basic')}><span className="nav-icon">◇</span> 基本信息 <small>V2</small></button>
        <button className="card-nav" onClick={() => { setSection('basic'); setSelected('intro'); }}><span className="nav-icon">✦</span> 开场白 <small>{alternateCount}</small></button>
        <button className={`card-nav ${section === 'advanced' ? 'active' : ''}`} title="角色级提示词覆盖、示例对话与作者备注" onClick={() => setSection('advanced')}><span className="nav-icon">⌁</span> 高级定义 <small>ⓘ</small></button>
        <button className="card-nav"><span className="nav-icon">▧</span> 角色书 <small>{card.data.character_book?.entries.length ?? 0}</small></button>
        <button className="card-nav delete-character" onClick={deleteCharacter}><span className="nav-icon">×</span> 删除当前角色</button>
        <div className="sidebar-spacer"/>
        <div className="export-check"><span className="eyebrow">EXPORT READINESS</span><div><Check size={15}/> 角色卡字段完整</div><div><Check size={15}/> {alternateCount} 条开场白已绑定</div><div className="muted-check">○ PNG 封装将在第二阶段开放</div></div>
      </aside>

      <section className="panel card-editor-panel">
        <div className="card-editor-heading"><div><span className="eyebrow">CARD DEFINITION / V2</span><h2>{section === 'basic' ? '角色卡信息' : '高级定义'}</h2><p>{section === 'basic' ? '这些内容会随角色卡一起进入 SillyTavern。' : '悬停字段名称可查看用途。提示词覆盖是否生效也取决于 SillyTavern 的偏好设置。'}</p></div><div className="definition-chip"><span className="status-orb"/> 已同步</div></div>
        {section === 'basic' ? <div className="card-fields">
          <label className="field-wide">角色名<input value={card.data.name} onChange={event => updateCard('name', event.target.value)}/></label>
          <label>创建者<input value={card.data.creator} onChange={event => updateCard('creator', event.target.value)}/></label><label>角色版本<input value={card.data.character_version} onChange={event => updateCard('character_version', event.target.value)}/></label>
          <label className="field-wide">标签<div className="tag-input">{card.data.tags.map(tag => <span key={tag}>#{tag}</span>)}<input aria-label="添加标签" placeholder="输入标签后回车" onKeyDown={event => { if (event.key === 'Enter' && event.currentTarget.value.trim()) { updateDraft(draft => ({ ...draft, card: { ...draft.card, data: { ...draft.card.data, tags: [...draft.card.data.tags, event.currentTarget.value.trim()] } } })); event.currentTarget.value = ''; } }}/></div></label>
          <label className="field-wide">角色描述<textarea value={card.data.description} onChange={event => updateCard('description', event.target.value)}/></label>
          <label className="field-half">性格<textarea value={card.data.personality} onChange={event => updateCard('personality', event.target.value)}/></label>
          <label className="field-half">场景<textarea value={card.data.scenario} onChange={event => updateCard('scenario', event.target.value)}/></label>
        </div> : <div className="card-fields advanced-fields">
          <div className="field-group-title field-wide"><strong>提示词覆盖</strong><span>只有在酒馆启用对应角色偏好时生效；{'{{original}}'} 可保留全局提示词。</span></div>
          <label className="field-wide" title="SillyTavern 字段：system_prompt。角色级主提示词覆盖。">主提示词 <span className="field-key">system_prompt</span><textarea value={card.data.system_prompt} onChange={event => updateCard('system_prompt', event.target.value)} placeholder="留空时使用酒馆全局主提示词。可插入 {{original}}。"/></label>
          <label className="field-wide" title="SillyTavern 字段：post_history_instructions。角色级历史后指令覆盖。">历史后指令 <span className="field-key">post_history_instructions</span><textarea value={card.data.post_history_instructions} onChange={event => updateCard('post_history_instructions', event.target.value)} placeholder="留空时使用酒馆全局后置指令。可插入 {{original}}。"/></label>
          <div className="field-group-title field-wide"><strong>作者信息</strong><span>供使用者查看，不作为角色提示词。</span></div>
          <label className="field-wide" title="SillyTavern 字段：creator_notes。面向角色卡使用者的备注，支持 Markdown / HTML。">创建者备注 <span className="field-key">creator_notes</span><textarea value={card.data.creator_notes} onChange={event => updateCard('creator_notes', event.target.value)} placeholder="写给下载或使用这张卡的人。"/></label>
          <label className="field-wide" title="SillyTavern 字段：mes_example。角色说话方式示例。">示例对话 <span className="field-key">mes_example</span><textarea value={card.data.mes_example} onChange={event => updateCard('mes_example', event.target.value)} placeholder="使用 <START> 分隔示例对话。"/></label>
        </div>}
        <div className="card-editor-footer"><span><span className="save-dot"/> 所有字段会保留未知扩展数据</span><span>V2 CHARACTER CARD</span></div>
      </section>

      <aside className="panel greeting-panel">
        <div className="greeting-heading"><div><span className="eyebrow">OPENING ROUTER</span><h2>开场白 <span className="count">{alternateCount}</span></h2></div><button className="icon-button add" onClick={addGreeting} title="新增开场白"><Plus size={18}/></button></div>
        <p className="muted">第一条是介绍页，其余内容会写入 <code>alternate_greetings</code>。</p>
        <div className="greeting-list">{greetings.map((greeting, index) => <button key={greeting.id} className={`greeting-row ${selected === greeting.id ? 'selected' : ''}`} onClick={() => setSelected(greeting.id)}><span className="greeting-index">{String(index).padStart(2, '0')}</span><span className="greeting-copy"><strong>{greeting.title}</strong><small>{greeting.tags}</small></span><ChevronRight size={15}/></button>)}</div>
        <div className="router-card"><div className="router-card-head"><span className="eyebrow">LIVE LINK PREVIEW</span><Link2 size={15}/></div><div className="router-preview"><div className="router-title">选择你的开场</div><div className="router-buttons">{greetings.slice(1).map((greeting, index) => <button key={greeting.id} data-swipe={index + 1} onClick={() => { setSelected(greeting.id); notify(`预览切换到 Swipe ${index + 1}`); }}>{String(index + 1).padStart(2, '0')} · {greeting.title}</button>)}</div></div><small className="router-note"><WandSparkles size={12}/> 将生成正则脚本 + 酒馆助手角色脚本</small></div>
        <div className="selected-greeting"><span className="eyebrow">CURRENT OPENING</span><input className="greeting-title-input" value={current.title} onChange={event => updateGreeting('title', event.target.value)}/><textarea className="greeting-content-input" value={current.content} onChange={event => updateGreeting('content', event.target.value)}/><button className="text-action" onClick={() => notify('开场白已自动保存')}><Check size={14}/> 保存状态正常</button></div>
      </aside>
    </main>
    {notice && <div className="toast"><Check size={15}/>{notice}</div>}
  </div>;
}
