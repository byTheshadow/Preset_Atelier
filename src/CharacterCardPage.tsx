import { useState } from 'react';
import { ArrowLeft, Check, ChevronRight, FileDown, FileUp, Link2, Plus, Sparkles, WandSparkles } from 'lucide-react';

type Greeting = { id: string; title: string; tags: string; content: string; active: boolean };

const initialGreetings: Greeting[] = [
  { id: 'intro', title: '介绍页 / 选择开场', tags: '导航 · 目录', active: true, content: '<KAI>\n【版头】\n角色名：澄音\n标签：#都市 #雨夜 #慢热\n\n【开场】\n01：雨夜便利店\n02：旧车站的重逢\n03：天台上的秘密\n</KAI>' },
  { id: 'greeting-1', title: '雨夜便利店', tags: '都市 · 初遇', active: true, content: '*雨声落在便利店的玻璃门上。澄音抬起眼，看见你站在门外。*\n\n“这么晚了，你还没有回去吗？”' },
  { id: 'greeting-2', title: '旧车站的重逢', tags: '回忆 · 久别', active: true, content: '*末班车缓缓驶离站台。她把伞向你这边倾了倾，像是这些年从未真正离开。*\n\n“我就知道，你会来这里。”' },
  { id: 'greeting-3', title: '天台上的秘密', tags: '夜晚 · 剧情', active: true, content: '*城市的灯火在脚下铺开。澄音靠着栏杆，手里捏着一张已经泛黄的照片。*\n\n“在你问之前，我想先告诉你一件事。”' },
];

export default function CharacterCardPage() {
  const [greetings, setGreetings] = useState(initialGreetings);
  const [selected, setSelected] = useState('intro');
  const [notice, setNotice] = useState('');
  const current = greetings.find(item => item.id === selected) ?? greetings[0];
  const alternateCount = greetings.filter(item => item.id !== 'intro').length;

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

  return <div className="app-shell card-page-shell">
    <div className="glow glow-a"/><div className="glow glow-b"/><div className="grain"/>
    <header className="topbar card-topbar">
      <div className="brand"><button className="brand-mark back-mark" onClick={() => { window.location.hash = ''; }} aria-label="返回预设编辑器"><ArrowLeft size={18}/></button><div><div className="brand-name">CARD ATELIER <span>✳</span></div><div className="brand-sub">角色卡工坊 <i>·</i> 独立编辑工作区</div></div></div>
      <div className="top-actions"><span className="workspace-badge"><span className="status-orb"/> 草稿自动保存</span><button className="button subtle" onClick={() => notify('角色卡导入入口已准备好')}><FileUp size={16}/> 导入角色卡</button><button className="button primary" onClick={() => notify('联动包导出预览已生成')}><FileDown size={16}/> 导出联动包</button></div>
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
          <label className="field-wide">角色名<input value="澄音" readOnly/></label>
          <label>创建者<input value="青屿" readOnly/></label><label>版本<input value="1.0" readOnly/></label>
          <label className="field-wide">标签<div className="tag-input"><span>#都市</span><span>#雨夜</span><span>#慢热</span></div></label>
          <label className="field-wide">角色描述<textarea readOnly value={'澄音总是在雨夜出现。她安静、敏锐，记得你说过的每一句话，却总把真正想说的留到最后。'}/></label>
          <label className="field-half">性格<textarea readOnly value={'克制、温柔、观察力敏锐。熟悉之后会流露出一点笨拙的依赖。'}/></label>
          <label className="field-half">场景<textarea readOnly value={'城市边缘的旧街区。你们在一场雨里重新相遇。'}/></label>
        </div>
        <div className="card-editor-footer"><span><span className="save-dot"/> 所有字段会保留未知扩展数据</span><span>V2 CHARACTER CARD</span></div>
      </section>

      <aside className="panel greeting-panel">
        <div className="greeting-heading"><div><span className="eyebrow">OPENING ROUTER</span><h2>开场白 <span className="count">{alternateCount}</span></h2></div><button className="icon-button add" onClick={addGreeting} title="新增开场白"><Plus size={18}/></button></div>
        <p className="muted">第一条是介绍页，其余内容会写入 <code>alternate_greetings</code>。</p>
        <div className="greeting-list">{greetings.map((greeting, index) => <button key={greeting.id} className={`greeting-row ${selected === greeting.id ? 'selected' : ''}`} onClick={() => setSelected(greeting.id)}><span className="greeting-index">{String(index).padStart(2, '0')}</span><span className="greeting-copy"><strong>{greeting.title}</strong><small>{greeting.tags}</small></span><ChevronRight size={15}/></button>)}</div>
        <div className="router-card"><div className="router-card-head"><span className="eyebrow">LIVE LINK PREVIEW</span><Link2 size={15}/></div><div className="router-preview"><div className="router-title">选择你的开场</div><div className="router-buttons">{greetings.slice(1).map((greeting, index) => <button key={greeting.id} data-swipe={index + 1} onClick={() => { setSelected(greeting.id); notify(`预览切换到 Swipe ${index + 1}`); }}>{String(index + 1).padStart(2, '0')} · {greeting.title}</button>)}</div></div><small className="router-note"><WandSparkles size={12}/> 将生成正则脚本 + 酒馆助手角色脚本</small></div>
        <div className="selected-greeting"><span className="eyebrow">CURRENT OPENING</span><strong>{current.title}</strong><p>{current.content.slice(0, 92)}{current.content.length > 92 ? '…' : ''}</p><button className="text-action" onClick={() => notify('编辑器将在下一阶段开放')}>打开正文编辑 <ChevronRight size={14}/></button></div>
      </aside>
    </main>
    {notice && <div className="toast"><Check size={15}/>{notice}</div>}
  </div>;
}
