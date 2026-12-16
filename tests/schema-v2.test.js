import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createClient} from '@libsql/client';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const schema = read('../sql/schema-v2.sql');
const migration = read('../sql/migration-v1-to-v2.sql');
const baseline = read('./isolation/schema.sql').split('-- Zdarzenia')[0];
const open = () => createClient({url: 'file::memory:'});
const rows = async (db, sql) => (await db.execute(sql)).rows;
const snapshot = db => Promise.all(['users','decks','cards','review_log','learning_progress','study_settings']
  .map(name => rows(db, 'SELECT * FROM '+name+' ORDER BY rowid')));

test('libSQL: dwa przebiegi obu skryptów, identyczne DDL i zachowany postęp', async t => {
  const fresh = open(), old = open();
  t.after(() => { fresh.close(); old.close(); });
  await old.executeMultiple(baseline + `
    INSERT INTO users VALUES(1,'id','A','a','2025-01-01');
    INSERT INTO decks VALUES(2,1,'Dom','opis','pl','en','a','b');
    INSERT INTO cards VALUES(3,2,'kot','cat','kot.jpg',NULL,'front',1,'a','b');
    INSERT INTO review_log VALUES(4,1,3,'pl_en',5,'2025-02-01');
    INSERT INTO learning_progress VALUES(1,3,'pl_en',5,6,'2025-03-01T10:00:00Z','b');
    INSERT INTO learning_progress VALUES(1,3,'en_pl',1,NULL,NULL,'b');
    INSERT INTO study_settings VALUES(1,0,10,20,30,40,50);`);
  const before = await snapshot(old);
  const ddl = "SELECT name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name";
  for(let i=0;i<2;i++){
    await fresh.executeMultiple(schema);
    await old.executeMultiple(migration);
    assert.deepEqual(await rows(old,ddl),await rows(fresh,ddl));
    assert.deepEqual(await snapshot(old),before);
    for(const db of [fresh,old]){
      assert.equal((await rows(db,'PRAGMA integrity_check'))[0][0],'ok');
      assert.equal((await rows(db,'PRAGMA foreign_key_check')).length,0);
      await assert.rejects(db.execute("INSERT INTO explorers VALUES(99,'missing','{}')"),/FOREIGN KEY/);
    }
    if(!i) await old.execute("INSERT INTO explorers VALUES(1,'handle','{}')");
  }
  assert.equal((await rows(old,'SELECT handle FROM explorers'))[0][0],'handle');
  await assert.rejects(old.execute("INSERT INTO practice_answers VALUES(1,'x','d',3,'type',2,0)"),/CHECK/);
});

test('odrzuca niezgodną wersję 1.0', async t => {
  const db = open();
  t.after(()=>db.close());
  await db.execute('CREATE TABLE users(id INTEGER PRIMARY KEY)');
  await assert.rejects(db.executeMultiple(migration),/identity_id/);
});
