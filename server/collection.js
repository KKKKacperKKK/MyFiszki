import { randomUUID } from 'node:crypto';
import { catalog, animals, byId, mount } from '../shared/collection.js';
import { normalizeAnswer } from '../client/src/lib/practice.js';
import { validationError, notFound } from './errors.js';
import { validateDisplayName } from './display-name.js';

const defaults = { animal:'lynx', items:[], featured:null, visible:false, showDays:false, showReviews:false, showXP:false };
const reject = () => { throw validationError({profile:'Sprawdź nazwę, odznakę i dostępność wyposażenia.'}); };
const week = "date(day,'-6 days','weekday 1')";
const month = "date(day,'start of month')";

// Rank only after every receipt for this period has been settled.
// Membership is evaluated on the last Warsaw calendar day, including historical exits.
export async function finalize(tx, today) {
 for (const [period,start,next,limit] of [['week',week,'+7 days',3],['month',month,'+1 month',1]]) {
   const closed = await tx.all(`SELECT DISTINCT ${start} AS first FROM xp_events
    WHERE date(${start},?) <= ? AND NOT EXISTS
    (SELECT 1 FROM finals f WHERE f.period=? AND f.start=${start})`,next,today,period);
   for(const {first} of closed) {
     const end=(await tx.get('SELECT date(?,?) AS end',first,next)).end;
     if(await tx.get('SELECT 1 FROM review_receipts WHERE pending=1 AND day>=? AND day<? LIMIT 1',first,end)) continue;
     const inserted=await tx.run('INSERT OR IGNORE INTO finals VALUES(?,?)',period,first);
     if(!inserted.changes) continue;
     await tx.run(`INSERT INTO trophies
       SELECT user_id,?,?,place,points FROM (
         SELECT user_id,COUNT(*)*5 AS points,RANK() OVER(ORDER BY COUNT(*) DESC) AS place,COUNT(*) OVER() AS players
         FROM xp_events e WHERE day>=? AND day<? AND EXISTS (
           SELECT 1 FROM participation m WHERE m.user_id=e.user_id AND joined<? AND (departed IS NULL OR departed>=?)
         ) GROUP BY user_id
       ) WHERE players>=2 AND place<=?`,period,first,first,end,end,end,limit);
   }
 }
}

async function totals(tx,user,trophies) {
 const stats=await tx.get(`SELECT
 (SELECT count(*) FROM decks WHERE user_id=?) decks,
 (SELECT count(*) FROM cards c JOIN decks d ON c.deck_id=d.id WHERE d.user_id=?) cards,
 (SELECT count(*) FROM review_receipts WHERE user_id=? AND pending=0) reviews,
 (SELECT count(DISTINCT day) FROM review_receipts WHERE user_id=? AND pending=0) days,
 count(*) paid, count(*)/5 packs, 1+count(*)/20 level FROM xp_events WHERE user_id=?`,...Array(5).fill(user));
 const days=await tx.all('SELECT day,count(*) n FROM xp_events WHERE user_id=? GROUP BY day ORDER BY day',user);
 let run=0,last;
 Object.assign(stats,{streak:0,return:0,goals:0});
 for(const {day,n} of days) {
   const gap=(Date.parse(day)-last)/86400000;
   run=gap===1?run+1:1;
   stats.streak=Math.max(run,stats.streak);
   if(gap>=8) stats.return=1;
   if(n>=10) stats.goals++;
   last=Date.parse(day);
 }
 Object.assign(stats,await tx.get(`SELECT count(*) FILTER(WHERE mode='type') type,
 count(*) FILTER(WHERE mode='listen') listen,coalesce(max(combo),0) combo
 FROM practice_answers WHERE user_id=? AND correct=1`,user));
 for(const t of trophies) stats[t.period+t.place]=1;
 return stats;
}
async function account(tx,user) {
 const stored=await tx.get('SELECT settings FROM explorers WHERE user_id=?',user);
 const rank=await tx.get('SELECT display_name AS name FROM ranking_profiles WHERE user_id=?',user);
 const p=stored?JSON.parse(stored.settings):{};
 return {...defaults,...p,name:rank?.name??p.name??'Odkrywca',ranking:!!rank};
}
export async function collect(tx,user,today) {
 const trophies=await tx.all('SELECT period,start,place,points FROM trophies WHERE user_id=? ORDER BY start DESC',user);
 const stats=await totals(tx,user,trophies);
 const owned=await tx.all('SELECT code FROM earned_badges WHERE user_id=?',user);
 for(const b of catalog) {
   if(!(stats[b.metric]>=b.target)||owned.some(o=>o.code===b.id)) continue;
   await tx.run('INSERT OR IGNORE INTO earned_badges VALUES(?,?,?)',user,b.id,randomUUID());
 }
 await tx.run(`INSERT OR IGNORE INTO discoveries(user_id,code,day)
 SELECT b.user_id,b.code,coalesce(r.day,?) FROM earned_badges b LEFT JOIN review_receipts r
 ON b.operation=r.operation AND b.user_id=r.user_id WHERE b.user_id=?`,today,user);
 const badges=await tx.all('SELECT code,day,seen FROM discoveries WHERE user_id=? ORDER BY rowid',user);
 return {profile:await account(tx,user),stats,xp:stats.paid*5,trophies,badges};
}
async function save(tx,user,p,today) {
 const name=validateDisplayName(p.name);
 if(!Object.hasOwn(animals,p.animal)||
 typeof p.animal!=='string'||!Array.isArray(p.items)||p.items.length>7||
 ['ranking','visible','showDays','showReviews','showXP'].some(k=>typeof p[k]!=='boolean')) reject();
 const owned=new Set((await tx.all('SELECT code FROM earned_badges WHERE user_id=?',user)).map(b=>b.code));
 const allowed=id=>byId.has(id)&&owned.has(id);
 if((p.featured!==null&&!allowed(p.featured))||!p.items.every(allowed)||
 new Set(p.items.map(id=>mount(byId.get(id).slot))).size!==p.items.length) reject();
 const {animal,items,featured,visible,showDays,showReviews,showXP}=p;
 const settings={name,animal,items,featured,visible,showDays,showReviews,showXP};
 await tx.run('INSERT INTO explorers VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET settings=excluded.settings',user,randomUUID(),JSON.stringify(settings));
 await membership(tx,user,p.ranking,today);
 if(p.ranking) await tx.run(`INSERT INTO ranking_profiles VALUES(?,?,'paw') ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name`,user,name);
 else await tx.run('DELETE FROM ranking_profiles WHERE user_id=?',user);
 return {...settings,ranking:p.ranking};
}
export async function membership(tx,user,join,today) {
 if(join) await tx.run('INSERT INTO participation SELECT ?,?,NULL WHERE NOT EXISTS (SELECT 1 FROM participation WHERE user_id=? AND departed IS NULL)',user,today,user);
 else await tx.run('UPDATE participation SET departed=? WHERE user_id=? AND departed IS NULL',today,user);
}
export function collectionRoutes(router,db,dayOf,settle) {
 router.get('/collection',async(req,res)=>{
   const user=req.user.id;
   await settle(db,user);
   res.json(await db.transaction(async tx=>{
     const day=dayOf(new Date());
     await finalize(tx,day);
     return collect(tx,user,day);
   }));
 });
 router.put('/collection',async(req,res)=>res.json(await db.transaction(tx=>save(tx,req.user.id,req.body??{},dayOf(new Date())))));
 router.post('/seen',async(req,res)=>{
   await db.run('UPDATE discoveries SET seen=1 WHERE user_id=? AND code=?',req.user.id,String(req.body.code));
   res.sendStatus(204);
 });
 router.get('/people/:handle',async(req,res)=>{
   const row=await db.get(`SELECT p.display_name name,x.settings,
   (SELECT count(*)*5 FROM xp_events WHERE user_id=x.user_id) xp,
   (SELECT count(*) FROM review_receipts WHERE user_id=x.user_id AND pending=0) reviews,
   (SELECT count(DISTINCT day) FROM review_receipts WHERE user_id=x.user_id AND pending=0) days,
   (SELECT json_group_array(code) FROM earned_badges WHERE user_id=x.user_id) badges,
   (SELECT json_group_array(json_object('period',period,'start',start,'place',place)) FROM trophies WHERE user_id=x.user_id) trophies
   FROM explorers x JOIN ranking_profiles p ON p.user_id=x.user_id WHERE x.handle=?`,req.params.handle);
   if(!row) throw notFound();
   const p=JSON.parse(row.settings);
   if(!p.visible) throw notFound();
   res.json({profile:{name:row.name,animal:p.animal,items:p.items,featured:p.featured},
     xp:p.showXP?row.xp:undefined,stats:{level:1+Math.floor(row.xp/100),days:p.showDays?row.days:undefined,reviews:p.showReviews?row.reviews:undefined},
     badges:JSON.parse(row.badges).map(code=>({code})),trophies:JSON.parse(row.trophies)});
 });
 router.post('/prompt',async(req,res)=>{
   const {card,mode,reverse}=req.body??{};
   if(!Number.isSafeInteger(card)||!['type','listen'].includes(mode)||typeof reverse!=='boolean') reject();
   const operation=randomUUID();
   const added=await db.run(`INSERT INTO practice_prompts
    SELECT d.user_id,c.id,?,?,?,c.updated_at,? FROM cards c JOIN decks d ON d.id=c.deck_id
    WHERE c.id=? AND d.user_id=?
    ON CONFLICT(user_id,card_id,mode) DO UPDATE SET reverse=excluded.reverse,operation=excluded.operation,
    version=excluded.version,expires=excluded.expires`,
    mode,Number(reverse),operation,Date.now()+1800000,card,req.user.id);
   if(!added.changes)throw notFound();
   res.json({operation});
 });
 router.post('/practice',async(req,res)=>{
   const {card,mode,reverse,answer,operation}=req.body??{};
   if(!Number.isSafeInteger(card)||!['type','listen'].includes(mode)||typeof reverse!=='boolean'||typeof answer!=='string'||answer.length>5000||
     typeof operation!=='string'||!/^[a-f0-9-]{36}$/i.test(operation)) reject();
   const user=req.user.id;
   res.json(await db.transaction(async tx=>{
     const day=dayOf(new Date());
     const row=await tx.get('SELECT front,back,front_lang,back_lang,cards.updated_at FROM cards JOIN decks ON decks.id=cards.deck_id WHERE cards.id=? AND decks.user_id=?',card,user);
     if(!row) throw notFound();
     const prior=await tx.get('SELECT correct,combo FROM practice_answers WHERE user_id=? AND operation=?',user,operation);
     if(prior) return prior;
     const prompt=await tx.run(`DELETE FROM practice_prompts WHERE user_id=? AND card_id=?
       AND mode=? AND reverse=? AND operation=? AND version=? AND expires>=?`,
       user,card,mode,Number(reverse),operation,row.updated_at,Date.now());
     if(!prompt.changes) reject();
     const side=reverse?'front':'back';
     const lang=row[side+'_lang']==='auto'?'pl':row[side+'_lang'];
     const correct=Number(!!answer.trim()&&normalizeAnswer(answer,lang)===normalizeAnswer(row[side],lang));
     const last=await tx.get('SELECT combo FROM practice_answers WHERE user_id=? ORDER BY rowid DESC LIMIT 1',user);
     const combo=correct?(last?.combo??0)+1:0;
     const result=await tx.run('INSERT OR IGNORE INTO practice_answers VALUES(?,?,?,?,?,?,?)',user,operation,day,card,mode,correct,combo);
     return {correct,combo:result.changes?combo:0};
   }));
 });
}
