import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {dialogue} from '../client/src/lib/dialogue.js';
import {validateDisplayName} from '../server/display-name.js';

test('pseudonim odrzuca wulgaryzmy i zachowuje poprawne nazwy', () => {
  for (const name of ['KURWA', 'k-u_r w a', 'KURW4', 'GÓWNO', 'MalySkurwysyn', 'shit_29']) {
    assert.throws(() => validateDisplayName(name), {
      status: 422, message: 'Pseudonim zawiera wulgaryzm. Wybierz inną nazwę.',
    });
  }
  for (const name of ['Łukasz', 'Kurator_7', 'Kurek', 'Sowa-29', 'LaScunthorpe']) {
    assert.equal(validateDisplayName(' ' + name + ' '), name);
  }
});

test('Riko limits speech, avoids repeats and does not infer a combo from study',()=>{
 const line=dialogue(()=>0);
 assert.equal(line('study',0),'');
 const first=line('combo',1);
 assert.ok(first);
 assert.equal(line('combo',3000),'');
 assert.notEqual(line('combo',10000),first);
});
test('33 permanent awards, complete and pending periods, ties, persistence',async t=>{
 const root=await mkdtemp(join(tmpdir(),'myfiszki-collection-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 // libSQL may retain Windows file handles until its process exits.
 const child=spawnSync(process.execPath,[fileURLToPath(new URL('./collection-fixture.mjs',import.meta.url)),root],{encoding:'utf8',timeout:15000});
 assert.equal(child.status,0,child.stderr);
});
