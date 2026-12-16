import { useState,useEffect } from 'react';
import { Link,useParams,useLocation } from 'react-router';
import { animals,slots,catalog,byId,rarity,equip } from '../../../shared/collection.js';
import { api } from '../lib/api.js';
import { useFetch,useDocumentTitle } from '../lib/hooks.js';
import { usePreferences } from '../lib/preferences.jsx';
import { Button } from './ui.jsx';
import { Riko } from './Riko.jsx';
import './collection.css';

const base='/art/collection/';
const path='/statistics/profile';
const art=(b,kind='badge')=>base+kind+b.art+'.webp';
// Front-view rig. Eyes, shoulders, grip and head width in percent of each square.
const rig={lynx:[51,20,36,71,67,37],fox:[50,23,36,69,67,40],wolf:[48,21,35,69,67,41],
 panda:[51,21,36,71,65,43],owl:[50,19,36,75,71,44],otter:[48,13,31,71,65,37]};
export function Avatar({profile:p,size=64}) {
 if(!rig[p.animal]) return <img alt="" width={size} src={'/art/'+(p.avatar||'paw')+'.webp'}/>;
 const [x,y,neck,hand,paw,w]=rig[p.animal];
 const anchors={head:[x,y-6,w*1.04,30],crown:[x,y-6,w*.79,25],face:[x,y,w*.76,17],
 neck:[x,neck+6,w*.64,23],body:[x,neck+17,w*.94,35],back:[x-14,neck+15,39,39],
 hand:[hand+3,paw-5,24,26],glow:[x-29,29,30,35]};
 return <span className="cr-avatar" style={{width:size}} role="img" aria-label={[animals[p.animal],...p.items.map(id=>byId.get(id)?.item)].join(', ')}>
  <img loading="lazy" src={base+'animal'+Object.keys(animals).indexOf(p.animal)+'.webp'} alt=""/>
  {p.items.map(id=>{
    const b=byId.get(id);
    if(!b)return null;
    const [cx,cy,width,height]=id==='echo'?[x,y-3,w*1.2,w]:anchors[b.slot];
    const top=['crown','head'].includes(b.slot);
    return <img key={id} loading="lazy" src={art(b,'gear')} alt="" style={{left:cx+'%',top:cy+'%',width:width+'%',height:height+'%',transform:top?'translate(-50%,-88%)':'translate(-50%,-50%)',zIndex:['back','glow','body','neck','face','head','crown','hand'].indexOf(b.slot)+1}}/>;
  })}
 </span>;
}
export function Featured({id}) {
 const b=byId.get(id);
 const [open,set]=useState(false);
 if(!b)return null;
 return <button className="cr-feature" aria-expanded={open} aria-label={b.name} onBlur={()=>set(false)} onClick={()=>set(!open)}>
  <img src={art(b)} width="36" alt=""/><span hidden={!open}>{b.name} · {rarity[b.tier]}<br/>{b.description}</span>
 </button>;
}
export function Identity({person:p}) {
 const label=<>{p.name}{p.mine?' · Ty':''}</>;
 return <span className="cr-name">{p.mine||p.handle?<Link to={p.mine?path:path+'/'+p.handle}>{label}</Link>:label}<Featured id={p.featured}/></span>;
}
const sections={profile:'Profil',gallery:'Odznaki',gear:'Garderoba',edit:'Prywatność i nazwa'};
const checks={ranking:'Biorę udział w rankingu',visible:'Otwieranie profilu z rankingu',showXP:'Łączne XP',showDays:'Liczba dni nauki',showReviews:'Liczba ocen'};
export function Profile(){
 const {handle}=useParams();
 const {hash}=useLocation();
 const {data,error,reload,setData}=useFetch(handle?'/rewards/people/'+handle:'/rewards/collection');
 useDocumentTitle('Profil odkrywcy');
 if(error)return <p>Profil niedostępny. <Button onClick={reload}>Ponów</Button> <Link to="/statistics/ranking">Ranking</Link></p>;
 if(!data)return <p role="status">Wczytywanie profilu…</p>;
 return <Studio key={(handle||'own')+hash} data={data} setData={setData} own={!handle} tab={!handle&&Object.hasOwn(sections,hash.slice(1))?hash.slice(1):'profile'}/>;
}
function Studio({data:d,setData,own,tab}){
 const [p,set]=useState(d.profile);
 useEffect(()=>{window.scrollTo(0,0);},[tab]);
 const [filter,choose]=useState('');
 const [tier,grade]=useState('');
 const [message,tell]=useState('');
 const [busy,lock]=useState(false);
 const owned=new Map(d.badges.map(b=>[b.code,b]));
 const count=owned.size;
 const gear=tab==='gear';
 const patch=change=>{set({...p,...change});tell('');};
 async function save(next=p){
  lock(true);
  try{
   const profile=await api('/rewards/collection',{method:'PUT',body:next});
   setData({...d,profile});set(profile);tell('Zapisano zmiany.');
  }catch(e){tell(e.fields?.profile||e.message);}
  finally{lock(false);}
 }
 return <div className="cr">
 <nav><Link to="/statistics/ranking">← Ranking</Link>{own&&Object.entries(sections).map(([id,title])=><Link aria-current={tab===id?'page':undefined} key={id} to={path+'#'+id}>{title}</Link>)}</nav>
 <div className="cr-layout">
 <aside>
  <div className="cr-scene"><Avatar profile={p} size={244}/></div>
  {own&&!gear&&<Link className="cta" to={path+'#gear'}>Zarządzaj postacią</Link>}
  <h1>{p.name} <Featured id={p.featured}/></h1>
  <p>Poziom {d.stats.level}{d.xp!=null?' · '+d.xp+' XP':''}</p>
  <p>{count} z {catalog.length} odznak · {Math.round(count/catalog.length*100)}%</p>
  <progress aria-label="Kolekcja" value={count} max={catalog.length}/>
  {own&&(gear||tab==='edit')&&<><Button disabled={busy} variant="primary" onClick={()=>save()}>Zapisz zmiany</Button><Button onClick={()=>patch(d.profile)}>Cofnij</Button></>}
  <p role="status">{message}</p>
 </aside>
 <section>
 {tab==='edit'?<div className="cr-settings"><h2>Jak widzą Cię inni</h2>
  <label>Pseudonim<input maxLength={24} value={p.name} onChange={e=>patch({name:e.target.value})}/></label>
  <p>W rankingu zalogowani widzą pseudonim, wygląd, odznakę przy nazwie, poziom i XP za wybrany okres. Otwarty profil pokazuje też kolekcję i trofea.</p>
  {Object.entries(checks).map(([key,title])=><label key={key}><input type="checkbox" checked={p[key]} disabled={key!=='ranking'&&(!p.ranking||(key!=='visible'&&!p.visible))} onChange={e=>patch({[key]:e.target.checked})}/>{title}</label>)}
 </div>:<>
 {tab==='profile'&&<>
  <h2>{own?'Moja wyprawa':'Wyprawa · '+p.name}</h2>
  <div className="cr-numbers">{d.stats.days!=null&&<span>Dni nauki <b>{d.stats.days}</b></span>}{d.stats.reviews!=null&&<span>Oceny kierunków <b>{d.stats.reviews}</b></span>}</div>
  <h2>Trofea</h2>
  {!d.trophies.length&&<p>Tu pojawią się nagrody za zakończone klasyfikacje.</p>}
  <div className="cr-grid">{d.trophies.map(t=><article key={t.period+t.start}><img alt="" loading="lazy" src={art(byId.get(t.period==='month'?'royal':['summit','silver','bronze'][t.place-1]))}/><b>{t.place}. miejsce</b>{t.period==='week'?'Tydzień od ':'Miesiąc od '}{t.start}</article>)}</div>
 </>}
 {gear&&<><h2>Wybierz zwierzę</h2><div className="cr-animals">{Object.entries(animals).map(([animal,title])=><button key={animal} aria-pressed={p.animal===animal} onClick={()=>patch({animal})}><Avatar profile={{animal,items:[]}} size={76}/>{title}</button>)}</div></>}
 <h2>{gear?'Twój ekwipunek':tab==='gallery'?'Galeria osiągnięć':'Zdobyte odznaki'}</h2>
 {own&&tab!=='profile'&&<div className="cr-filters">
 <select aria-label="Kategoria" value={filter} onChange={e=>choose(e.target.value)}><option value="">Wszystkie kategorie</option>{[...new Set(catalog.map(b=>gear?slots[b.slot]:b.category))].map(x=><option key={x}>{x}</option>)}</select>
 <select aria-label="Rzadkość" value={tier} onChange={e=>grade(e.target.value)}><option value="">Każda rzadkość</option>{rarity.map(x=><option key={x}>{x}</option>)}</select>
 </div>}
 {gear&&!count&&<Link to="#gallery">Zdobądź pierwszą odznakę, żeby otworzyć ekwipunek.</Link>}
 <div className="cr-grid">{catalog.filter(b=>(tab==='gallery'||owned.has(b.id))&&(!filter||filter===(gear?slots[b.slot]:b.category))&&(!tier||tier===rarity[b.tier])).map(b=>{
  const got=owned.get(b.id),worn=p.items.includes(b.id),featured=p.featured===b.id;
  const n=got?b.target:Math.min(b.target,d.stats[b.metric]||0);
  return <article key={b.id} data-tier={b.tier} className={got?'':'locked'}>
   <img alt="" loading="lazy" src={art(b,gear?'gear':'badge')}/>
   <small>{rarity[b.tier]}</small><b>{gear?b.item:b.name}</b>
   <span>{gear?b.detail:b.description}</span>
   {own&&<>{!got?<><progress value={n} max={b.target}/><small>{n} / {b.target} · Zablokowana</small></>:<small>Zdobyto {got.day}</small>}
   {!gear&&tab==='gallery'&&<span><img loading="lazy" width="44" src={art(b,'gear')} alt=""/>{b.item}</span>}
   {got&&(gear?<Button onClick={()=>patch({items:worn?p.items.filter(i=>i!==b.id):equip(p.items,b)})}>{worn?'Zdejmij':'Przymierz'}</Button>:<>
    <Button disabled={busy} onClick={()=>save({...p,featured:featured?null:b.id})}>{featured?'Zdejmij odznakę':'Pokaż przy nazwie'}</Button>
    <Link to="#gear">Garderoba →</Link></>)}</>}
  </article>;
 })}</div>
 </>}
 </section></div></div>;
}

export function Celebrations(){
 const {rewards}=usePreferences();
 const {pathname}=useLocation();
 const [queue,set]=useState([]);
 const [shown]=useState(()=>new Set());
 const [message,tell]=useState('');
 useEffect(()=>{
  if(!rewards)return;
  let active=true,timer;
  const check=()=>api('/rewards/collection').then(d=>{
   if(active)set(list=>[...list,...d.badges.filter(b=>!b.seen&&!shown.has(b.code)&&byId.has(b.code)&&!list.includes(b.code)).map(b=>b.code)]);
  }).catch(()=>{});
  function later(){clearTimeout(timer);timer=setTimeout(check,350);}
  later();window.addEventListener('discover',later);
  return ()=>{active=false;clearTimeout(timer);window.removeEventListener('discover',later);};
 },[pathname,rewards]);
 const b=byId.get(queue[0]);
 useEffect(()=>{
  if(!b||!rewards)return;
  shown.add(b.id);
  api('/rewards/seen',{method:'POST',body:{code:b.id}}).catch(()=>{});
  const timer=setTimeout(()=>set(q=>q.slice(1)),8500);
  tell('');
  return ()=>clearTimeout(timer);
 },[b,rewards]);
 if(!b||!rewards)return null;
 async function wear(){
  try{
   const {profile}=await api('/rewards/collection');
   await api('/rewards/collection',{method:'PUT',body:{...profile,items:equip(profile.items,b)}});
   tell('Założono!');
  }catch{tell('Spróbuj w garderobie.');}
 }
 return <aside key={b.id} className="cr-toast" data-tier={b.tier}>
  <Riko action={b.id==='summit'?'winner':b.category==='Ranking'?'podium':'badge'}/>
  <div role="status"><small>{rarity[b.tier]} odznaka</small><br/><b>{b.name}</b><br/>{b.item}</div>
  <img src={art(b)} alt=""/><img src={art(b,'gear')} alt=""/>
  <button aria-label="Zamknij nagrodę" onClick={()=>set(q=>q.slice(1))}>×</button>
  <Button onClick={wear}>{message||'Załóż'}</Button><Link to={path+'#gear'}>Garderoba</Link>
 </aside>;
}
