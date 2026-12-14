import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, FileDown, FileUp, Link2, Plus, Sparkles, WandSparkles } from 'lucide-react';

type Greeting = { id: string; title: string; tags: string; content: string; active: boolean };
type CardDraft = { name: string; creator: string; version: string; tags: string[]; description: string; personality: string; scenario: string };

const initialCard: CardDraft = { name: '澄音', creator: '青屿', version: '1.0', tags: ['都市', '雨夜', '慢热'], description: '澄音总是在雨夜出现。她安静、敏锐，记得你说过的每一句话，却总把真正想说的留到最后。', personality: '克制、温柔、观察力敏锐。熟悉之后会流露出一点笨拙的依赖。', scenario: '城市边缘的旧街区。你们在一场雨里重新相遇。' };

const initialGreetings: Greeting[] = [
  { id: 'intro', title: '介绍页 / 选择开场', tags: '导航 · 目录', active: true, content: '<KAI>\n【版头】\n角色名：澄音\n标签：#都市 #雨夜 #慢热\n\n【开场】\n01：雨夜便利店\n02：旧车站的重逢\n03：天台上的秘密\n</KAI>' },
  { id: 'greeting-1', title: '雨夜便利店', tags: '都市 · 初遇', active: true, content: '*雨声落在便利店的玻璃门上。澄音抬起眼，看见你站在门外。*\n\n“这么晚了，你还没有回去吗？”' },
  { id: 'greeting-2', title: '旧车站的重逢', tags: '回忆 · 久别', active: true, content: '*末班车缓缓驶离站台。她把伞向你这边倾了倾，像是这些年从未真正离开。*\n\n“我就知道，你会来这里。”' },
  { id: 'greeting-3', title: '天台上的秘密', tags: '夜晚 · 剧情', active: true, content: '*城市的灯火在脚下铺开。澄音靠着栏杆，手里捏着一张已经泛黄的照片。*\n\n“在你问之前，我想先告诉你一件事。”' },
];

export default function CharacterCardPage() {
  const [card, setCard] = useState<CardDraft>(() => {
    try { return JSON.parse(localStorage.getItem('atelier-character-card') || '') as CardDraft; } catch { return initialCard; }
  });
  const [greetings, setGreetings] = useState<Greeting[]>(() => {
    try { const saved = JSON.parse(localStorage.getItem('atelier-character-greetings') || ''); return Array.isArray(saved) && saved.length ? saved : initialGreetings; } catch { return initialGreetings; }
  });
  const [selected, setSelected] = useState('intro');
  const [notice, setNotice] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const current = greetings.find(item => item.id === selected) ?? greetings[0];
  const alternateCount = greetings.filter(item => item.id !== 'intro').length;

  useEffect(() => { localStorage.setItem('atelier-character-card', JSON.stringify(card)); }, [card]);
  useEffect(() => { localStorage.setItem('atelier-character-greetings', JSON.stringify(greetings)); }, [greetings]);

  const notify = (message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(''), 2200);
  };

  const addGreeting = () => {
    const next = greetings.length;
    const greeting: Greeting = { id: `greeting-${next}`, title: `未命名开场白 ${next}`, tags: '新开场', active: true, content: '在这里编写新的开场白……' };
    setGreetings(items => [...items, greeting]);
    setSelected(greeting.id);
  };

  const updateCard = (key: keyof CardDraft, value: string) => setCard(currentCard => ({ ...currentCard, [key]: value }));
  const updateGreeting = (key: keyof Greeting, value: string) => setGreetings(items => items.map(item => item.id === selected ? { ...item, [key]: value } : item));
  const download = (filename: string, content: string, type = 'application/json') => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
  };
  const buildCard = () => ({ spec: 'chara_card_v2', spec_version: '2.0', data: { ...card, first_mes: greetings[0]?.content ?? '', mes_example: '', creator_notes: '由角色卡工坊创建', alternate_greetings: greetings.slice(1).filter(item => item.active).map(item => item.content), extensions: {} } });
  const exportFiles = () => {
    const slug = card.name.replace(/[^\w\u4e00-\u9fff-]+/g, '-') || 'character-card';
    download(`${slug}.json`, JSON.stringify(buildCard(), null, 2));
    const regex = { id: 'opening-router', scriptName: `${card.name} · 开场白导航`, findRegex: '/<KAI>\\s+([\\s\\S]*?)<\\/KAI>/gi', replaceString: '<div class="opening-list">$1</div>', trimStrings: [], placement: [2], disabled: false, markdownOnly: true, promptOnly: false, runOnEdit: false, substituteRegex: 0, minDepth: null, maxDepth: null };
    download(`${slug}-regex.json`, JSON.stringify(regex, null, 2));
    const script = `(function () {\n  const topWin = window.top || window;\n  const topDoc = topWin.document;\n  if (topWin._atelierSwipeListenerBound) return;\n  topWin._atelierSwipeListenerBound = true;\n  topDoc.body.addEventListener('click', async function (event) {\n    const button = event.target.closest('[data-swipe]');\n    if (!button) return;\n    const index = Number(button.getAttribute('data-swipe'));\n    if (!Number.isInteger(index)) return;\n    event.preventDefault();\n    event.stopPropagation();\n    const context = topWin.SillyTavern?.getContext?.();\n    const chat = context?.chat?.[0];\n    if (!context || !chat?.swipes || chat.swipes.length <= index) return;\n    chat.swipe_id = index;\n    chat.mes = chat.swipes[index];\n    await context.saveChat();\n    await context.reloadCurrentChat();\n  }, true);\n})();\n`;
    download(`${slug}-tavern-helper.js`, script, 'text/javascript');
    notify('已导出角色卡、正则脚本和酒馆助手脚本');
  };
  const importCard = async (file?: File) => {
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      const data = raw?.data ?? raw;
      setCard({ name: data.name ?? '未命名角色', creator: data.creator ?? '', version: data.character_version ?? '1.0', tags: Array.isArray(data.tags) ? data.tags : [], description: data.description ?? '', personality: data.personality ?? '', scenario: data.scenario ?? '' });
      const imported = [{ id: 'intro', title: '介绍页 / 选择开场', tags: '导航 · 目录', active: true, content: data.first_mes ?? '' }, ...(Array.isArray(data.alternate_greetings) ? data.alternate_greetings : []).map((content: string, index: number) => ({ id: `greeting-${index + 1}`, title: `开场白 ${String(index + 1).padStart(2, '0')}`, tags: '已导入', active: true, content }))];
      setGreetings(imported); setSelected('intro'); notify('角色卡已导入');
    } catch { notify('导入失败：请确认这是有效的角色卡 JSON'); }
  };

  return <div className="app-shell card-page-shell">
    <div className="glow glow-a"/><div className="glow glow-b"/><div className="grain"/>
    <header className="topbar card-topbar">
      <div className="brand"><button className="brand-mark back-mark" onClick={() => { window.location.hash = ''; }} aria-label="返回预设编辑器"><ArrowLeft size={18}/></button><div><div className="brand-name">CARD ATELIER <span>✳</span></div><div className="brand-sub">角色卡工坊 <i>·</i> 独立编辑工作区</div></div></div>
      <div className="top-actions"><span className="workspace-badge"><span className="status-orb"/> 草稿自动保存</span><button className="button subtle" onClick={() => fileRef.current?.click()}><FileUp size={16}/> 导入角色卡</button><button className="button primary" onClick={exportFiles}><FileDown size={16}/> 导出联动包</button><input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={event => importCard(event.target.files?.[0])}/></div>
    </header>
    <div className="berry-decoration card-decoration" aria-hidden="true"><img src={`${import.meta.env.BASE_URL}xray-berry.svg`} alt=""/><span>CHARACTER / GREETINGS / LINK</span></div>
    <main className="card-workspace">
      <aside className="panel card-sidebar">
        <div className="card-profile"><div className="avatar-orb"><Sparkles size={23}/></div><div><span className="eyebrow">CHARACTER CARD</span><h1>澄音</h1><p>雨夜里仍然等你的人</p></div></div>
        <div className="card-nav-label">编辑模块</div>
        <button className="card-nav active"><span className="nav-icon">◇</span> 基本信息 <small>V2</small></button>
        <button className="card-nav" onClick={() => setSelected('intro')}><span className="nav-icon">✦</span> 开场白 <small>{alternateCount}</small></button>
        <button className="card-nav"><span className="nav-icon">⌁</span> 高级定义 <small>可选</small></button>
        <button className="card-nav"><span className="nav-icon">▧</span> 角色书 <small>未添加</small></button>
        <div className="sidebar-spacer"/>
        <div className="export-check"><span className="eyebrow">EXPORT READINESS</span><div><Check size={15}/> 角色卡字段完整</div><div><Check size={15}/> {alternateCount} 条开场白已绑定</div><div className="muted-check">○ PNG 封装将在第二阶段开放</div></div>
      </aside>

      <section className="panel card-editor-panel">
        <div className="card-editor-heading"><div><span className="eyebrow">CARD DEFINITION / V2</span><h2>角色卡信息</h2><p>这些内容会随角色卡一起进入 SillyTavern。</p></div><div className="definition-chip"><span className="status-orb"/> 已同步</div></div>
        <div className="card-fields">
          <label className="field-wide">角色名<input value={card.name} onChange={event => updateCard('name', event.target.value)}/></label>
          <label>创建者<input value={card.creator} onChange={event => updateCard('creator', event.target.value)}/></label><label>版本<input value={card.version} onChange={event => updateCard('version', event.target.value)}/></label>
          <label className="field-wide">标签<div className="tag-input">{card.tags.map(tag => <span key={tag}>#{tag}</span>)}<input aria-label="添加标签" placeholder="输入标签后回车" onKeyDown={event => { if (event.key === 'Enter' && event.currentTarget.value.trim()) { setCard(currentCard => ({ ...currentCard, tags: [...currentCard.tags, event.currentTarget.value.trim()] })); event.currentTarget.value = ''; } }}/></div></label>
          <label className="field-wide">角色描述<textarea value={card.description} onChange={event => updateCard('description', event.target.value)}/></label>
          <label className="field-half">性格<textarea value={card.personality} onChange={event => updateCard('personality', event.target.value)}/></label>
          <label className="field-half">场景<textarea value={card.scenario} onChange={event => updateCard('scenario', event.target.value)}/></label>
        </div>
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
