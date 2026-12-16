import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
const root=process.argv[2];
import {pathToFileURL} from 'node:url';
import {createClient} from '@libsql/client';
import {connectLibsqlClient} from '../server/db.js';
import {catalog} from '../shared/collection.js';
import {collect,finalize} from '../server/collection.js';
 const open=()=>createClient({url:pathToFileURL(join(root,'local.db')).href});
 let client=open();
 await client.executeMultiple(await readFile(new URL('../sql/schema-v2.sql',import.meta.url),'utf8'));
 let db=await connectLibsqlClient(client);
 for(let i=1;i<=3;i++){
  await db.run('INSERT INTO users VALUES(?,?,?,?,?)',i,'test'+i,'a'+i,'a'+i,'');
  await db.run("INSERT INTO participation VALUES(?,'2025-01-01',NULL)",i);
 }
 await client.executeMultiple(`
 WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<5)
 INSERT INTO decks(id,user_id,name,created_at,updated_at) SELECT i,1,'test','','' FROM n;
 WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<100)
 INSERT INTO cards(id,deck_id,front,back,position,created_at,updated_at) SELECT i,1,'a','b',i,'','' FROM n;
 WITH RECURSIVE n(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM n WHERE i<100)
 INSERT INTO practice_answers SELECT 1,i,'2025-05-01',i,CASE WHEN i<=50 THEN 'type' ELSE 'listen' END,1,i FROM n;
 WITH RECURSIVE n(i) AS (VALUES(0) UNION ALL SELECT i+1 FROM n WHERE i<999)
 INSERT INTO review_receipts SELECT 1,i,1,i,'pl_en',1,'{}',date('2025-01-01','+'||(i/20)||' days'),i,1,0 FROM n;
 INSERT INTO xp_events SELECT user_id,operation,day,card_id,direction,fingerprint FROM review_receipts;
 `);
 const score=async(u,day,n)=>{
  for(let k=0;k<n;k++){
   await db.run("INSERT INTO review_receipts VALUES(?,?,1,?,'pl_en',1,'{}',?,'x',1,0)",u,day+k,k,day);
   await db.run("INSERT INTO xp_events VALUES(?,?,?,?, 'pl_en','x')",u,day+k,day,k);
  }
 };
 await score(2,'2025-01-01',1);
 await score(1,'2025-03-03',1);await score(2,'2025-03-03',2);
 await score(1,'2025-03-10',1);await score(2,'2025-03-10',2);await score(3,'2025-03-10',2);
 await db.run("UPDATE review_receipts SET pending=1 WHERE day='2025-03-03'");
 await db.transaction(tx=>finalize(tx,'2025-03-12'));
 assert.equal((await db.get("SELECT count(*) n FROM trophies WHERE period='week'")).n,2);
 await db.run("UPDATE review_receipts SET pending=0");
 for(let i=0;i<2;i++)await db.transaction(tx=>finalize(tx,'2025-04-01'));
 const d=await collect(db,1,'2025-04-01');
 assert.equal(d.xp,5010);
 assert.equal(d.trophies.length,4);
 assert.equal(new Set(catalog.map(b=>b.item)).size,33);
 assert.deepEqual(d.badges.map(b=>b.code).sort(),catalog.map(b=>b.id).sort());
 await db.run('DELETE FROM cards');
 client.close();client=open();db=await connectLibsqlClient(client);
 assert.equal((await collect(db,1,'2025-04-02')).badges.length,33);

client.close();
