import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { accounts, startFixture } from './isolation/harness.js';
import { periodStart } from '../server/rewards.js';

async function setup(t) {
  const fixture = await startFixture({ seeded: true, config: { rewardsEnabled: true } });
  t.after(() => fixture.stop());
  const call = (path, method = 'GET', json, account = 0) =>
    fixture.request(method, '/api/' + path, { token: accounts[account]?.token, json });
  const rate = (operationId = randomUUID(), card = 120, rating = 1, direction = 'pl_en') =>
    call('decks/12/lesson/' + card + '/rate', 'POST', { operationId, rating, review_direction: direction, xp: 99999 });
  return { ...fixture, call, rate };
}

test('ocena i potwierdzenie są prywatne, ponowienie przez północ zwraca ten sam wynik', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-29T21:59:30Z') });
  const { db, rate, call } = await setup(t);
  const id = randomUUID();
  const first = await rate(id);
  assert.equal(first.status, 200);
  assert.deepEqual(first.body.reward, { xp: 5, badges: ['first'], pending: false });
  t.mock.timers.tick(60000);
  assert.deepEqual((await rate(id)).body, first.body);
  assert.equal((await rate(id, 120, 2)).status, 409);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM review_log WHERE card_id = 120')).n, 1);
  const path = 'rewards/receipts/' + id;
  assert.deepEqual((await call(path)).body, first.body);
  assert.equal((await call(path, 'GET', undefined, 1)).status, 404);
  assert.equal((await call(path, 'GET', undefined, 2)).status, 401);
  assert.equal((await rate()).body.reward.xp, 5);
  assert.equal((await rate()).body.reward.xp, 0);
  assert.equal((await rate(randomUUID(), 120, 3, 'en_pl')).body.reward.xp, 5);
  assert.equal((await rate(randomUUID(), 120, 2, 'en_pl')).body.reward.xp, 0);
  assert.equal((await call('rewards')).body.xp, 15);
  assert.equal((await call('rewards', 'GET', undefined, 1)).body.xp, 0);
});

test('limit 100 XP, odznaki raz na konto, import nie odtwarza XP', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-04-25T10:00:00Z') });
  const { db, rate, call } = await setup(t);
  for (let i=0; i<21; i++) {
    await db.run("INSERT INTO cards(id,deck_id,front,back,position,created_at,updated_at) VALUES (?,12,?,'test',?,'','')", 400+i, 'abc'+i, i+1);
  }
  for (let day=0; day<3; day++) {
    for (let i=0; i<21; i++) {
      const result = await rate(randomUUID(), 400+i);
      assert.equal(result.body.reward?.xp, i<20 ? 5 : 0);
    }
    t.mock.timers.tick(86400000);
  }
  const rewards = (await call('rewards')).body;
  assert.equal(rewards.xp, 300);
  assert.equal(rewards.level, 4);
  assert.deepEqual(rewards.badges.sort(), ['fifty','first','three']);
  assert.equal((await rate()).body.reward.xp, 5);
  await db.run('DELETE FROM cards WHERE id=120');
  await db.run("INSERT INTO cards(id,deck_id,front,back,position,created_at,updated_at) VALUES (310,12,'synthetic front 12','synthetic back 12',0,'','')");
  assert.equal((await rate(randomUUID(), 310)).body.reward.xp, 0);
});

test('awaria nagrody nie cofa oceny, ponowne rozliczenie jest bezpieczne', async t => {
  const { db, rate, call } = await setup(t);
  await db.run("CREATE TRIGGER broken BEFORE INSERT ON xp_events BEGIN SELECT RAISE(ABORT, 'fixture'); END");
  const result = await rate();
  assert.equal(result.status, 200);
  assert.equal(result.body.reward.pending, true);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM review_log WHERE card_id = 120')).n, 1);
  await db.run('DROP TRIGGER broken');
  for (let i=0;i<2;i++) assert.equal((await call('rewards')).body.xp, 5);
});

test('ranking tylko po zgodzie, bez identyfikatorów i danych konta, rezygnacja nie usuwa XP', async t => {
  const { call, rate } = await setup(t);
  const rank = 'rewards/ranking?period=week';
  const profile = 'rewards/profile';
  assert.equal((await call(rank,'GET',undefined,2)).status, 401);
  assert.equal((await call(rank)).body.participants.length, 0);
  assert.equal((await call(profile,'PUT',{name:'a@example.org',avatar:'boat'})).status,422);
  assert.equal((await call(profile,'PUT',{name:'Ala',avatar:'invalid'})).status,422);
  for (const [i,name] of ['Ala','Ola'].entries()) {
    assert.equal((await call(profile,'PUT',{name,avatar:'boat',xp:5000},i)).status,200);
  }
  assert.deepEqual((await call(rank)).body.participants.map(p=>p.rank),[1,1]);
  await rate();
  assert.deepEqual((await call(rank)).body.participants, [
    { name:'Ala', avatar:'boat', mine:true, level:1, xp:5, rank:1 },
    { name:'Ola', avatar:'boat', mine:false, level:1, xp:0, rank:2 },
  ]);
  assert.equal((await call(profile,'DELETE',{})).status,204);
  assert.equal((await call(rank)).body.participants.length,1);
  assert.equal((await call('rewards')).body.xp,5);
});

test('początek tygodnia i miesiąca według czasu warszawskiego', () => {
  assert.equal(periodStart('week',new Date('2026-03-29T22:00:00Z')), '2026-03-30');
  assert.equal(periodStart('week',new Date('2026-03-29T21:59:59Z')), '2026-03-23');
  assert.equal(periodStart('month',new Date('2026-03-31T22:00:00Z')), '2026-04-01');
  assert.equal(periodStart('month',new Date('2026-12-31T23:00:00Z')), '2027-01-01');
});

test('równoległe próby tej samej oceny zostawiają jedną historię i jeden przyrost', async t => {
  const { db, rate, call } = await setup(t);
  const operation = randomUUID();
  const replies = await Promise.all([rate(operation), rate(operation)]);
  assert.deepEqual(replies.map(r => r.status), [200,200]);
  const result = await call('rewards/receipts/' + operation);
  assert.equal(result.body.reward.xp, 5);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM review_log WHERE card_id = 120')).n, 1);
  assert.equal((await call('rewards')).body.xp, 5);
});

test('różne operacje z dwóch urządzeń nie powielają XP i wcześniejsza ocena nie daje nagrody', async t => {
  const { db, rate, call } = await setup(t);
  const responses = await Promise.all([rate(), rate()]);
  assert(responses.some(res => res.status === 200));
  assert.equal((await call('rewards')).body.xp, 5);
  await db.run("INSERT INTO learning_progress VALUES (1,120,'en_pl',3,3,'2099-12-01T00:00:00.000Z','2026-03-01T00:00:00.000Z')");
  const early = await rate(randomUUID(),120,2,'en_pl');
  assert.equal(early.status,200);
  assert.equal(early.body.reward.xp,0);
  assert.equal((await call('rewards')).body.xp,5);
});

test('ranking rozdziela okresy, nie pozwala obcemu kontu zmienić profilu', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-05-31T21:59:30Z') });
  const { call, rate } = await setup(t);
  const profile = 'rewards/profile';
  assert.equal((await call(profile,'PUT',{name:'Kot',avatar:'star'},2)).status,401);
  assert.equal((await call(profile,'PUT',{name:'Kot',avatar:'star'})).status,200);
  assert.equal((await call(profile,'DELETE',{user_id:1},1)).status,204);
  await rate();
  t.mock.timers.tick(60000);
  await rate();
  for (const [period,xp] of [['week',5],['month',5],['all',10]]) {
    const { body } = await call('rewards/ranking?period='+period);
    assert.equal(body.participants.length,1);
    assert.equal(body.participants[0].xp,xp);
  }
  assert.equal((await call('rewards/ranking?period=bad')).status,422);
});


test('identyczne istniejące fiszki mają oddzielne kierunki, stary klient aktualizuje ranking', async t => {
  const { db, call, rate } = await setup(t);
  await call('rewards/profile', 'PUT', { name: 'Sowa', avatar: 'boat' });
  await db.run("INSERT INTO cards(id,deck_id,front,back,position,created_at,updated_at) VALUES (310,12,'synthetic front 12','synthetic back 12',1,'','')");
  const legacy = await call('decks/12/lesson/120/rate', 'POST', { rating: 1, review_direction: 'pl_en' });
  assert.equal(legacy.status, 200);
  assert(!('reward' in legacy.body));
  assert.equal((await call('rewards/ranking?period=all')).body.participants[0].xp, 5);
  assert.equal((await rate(randomUUID(), 310)).body.reward.xp, 5);
  assert.equal((await call('rewards')).body.xp, 10);
});

test('potwierdzone oceny przed terminem liczą dni nauki bez XP', async t => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-03-29T13:00:00Z') });
  const { db, call, rate } = await setup(t);
  for (const badges of [['first'], [], ['three'], []]) {
    await db.run("INSERT OR REPLACE INTO learning_progress VALUES (1,120,'pl_en',3,3,'2099-12-01T00:00:00.000Z','2026-03-01T00:00:00.000Z')");
    const result = await rate();
    assert.deepEqual(result.body.reward, { pending: false, xp: 0, badges });
    t.mock.timers.tick(86400000);
  }
  assert.equal((await call('rewards')).body.xp, 0);
});

test('ćwiczenie jest jednorazowe, sprawdzane na serwerze i niezależne od Leitnera',async t=>{
 const {call,db}=await setup(t);
 const prompt={card:120,mode:'type',reverse:false};
 assert.equal((await call('rewards/prompt','POST',prompt,1)).status,404);
 const {operation}=(await call('rewards/prompt','POST',prompt)).body;
 const {back}=await db.get('SELECT back FROM cards WHERE id=120');
 const body={...prompt,operation,answer:back,xp:5000};
 assert.equal((await call('rewards/practice','POST',{...body,mode:'listen'})).status,422);
 for(let i=0;i<2;i++)assert.deepEqual((await call('rewards/practice','POST',body)).body,{correct:1,combo:1});
 const {stats,xp}= (await call('rewards/collection')).body;
 assert.equal(stats.type,1);
 assert.equal(stats.reviews,0);
 assert.equal(xp,0);
});
test('profil wymaga zgody, wyposażenie wymaga zdobytej odznaki',async t=>{
 const {call,rate}=await setup(t);
 await rate();
 const path='rewards/collection';
 const {profile}= (await call(path)).body;
 const data={...profile,ranking:true,visible:true,items:['first'],featured:'first'};
 for(const patch of [{items:['royal']},{featured:'royal'},{items:['first','first']}]){
   assert.equal((await call(path,'PUT',{...data,...patch})).status,422);
 }
 assert.equal((await call(path,'PUT',data)).status,200);
 const {handle}=(await call('rewards/ranking?period=week')).body.participants.find(p=>p.mine);
 const read=()=>call('rewards/people/'+handle,'GET',undefined,1);
 const publicView=(await read()).body;
 assert.deepEqual(Object.keys(publicView.stats),['level']);
 assert.equal(publicView.xp,undefined);
 assert.equal(publicView.profile.featured,'first');
 await call(path,'PUT',{...data,visible:false});
 assert.equal((await read()).status,404);
});
