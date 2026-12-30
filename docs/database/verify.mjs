import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

// 设计评审专用。只允许在进程内的空白数据库验证，不读取应用数据。
const db = new DatabaseSync(':memory:');
db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
const exec = (sql) => db.exec(sql);
const scalar = (sql) => Object.values(db.prepare(sql).get())[0];
const reject = (sql, expected = /constraint failed/) => assert.throws(() => exec(sql), expected);

assert.equal(scalar('PRAGMA foreign_keys'), 1);
assert.equal(scalar('PRAGMA user_version'), 1);
exec(`
  INSERT INTO assets VALUES ('book','a/book.txt','text/plain',100,'h1',1),('clip','a/clip.wav','audio/wav',120,'h2',2),
    ('mix','a/master.wav','audio/wav',120,'h3',3);
  INSERT INTO voices(id,origin,name,created_at) VALUES ('v','system','音色甲',1);
  INSERT INTO voice_versions(id,voice_id,origin,revision,provider,scope_key,model,speaker_id,state,accepted_at,created_at)
    VALUES ('v1','v','system',1,'demo','local','demo','s1','ready',1,1),
           ('v2','v','system',2,'demo','local','demo','s2','ready',2,2);
  INSERT INTO dramas(id,title,cover_preset,created_at,edited_at)
    VALUES ('a','同名作品','door',1,1), ('b','同名作品','letter',1,1);
  INSERT INTO characters(id,drama_id,name,voice_version_id,created_at)
    VALUES ('ca','a','林远','v1',1), ('cb','b','林远','v1',1), ('cc','a','周伯','v1',1);
`);
reject("INSERT INTO characters(id,drama_id,name,created_at) VALUES('x','a','未选声',1)");
reject("INSERT INTO characters(id,drama_id,name,voice_version_id,created_at) VALUES('x','a','林远','v2',1)");
reject("UPDATE dramas SET cover_id='book' WHERE id='a'");
reject("DELETE FROM voice_versions WHERE id='v1'");
exec(`
  INSERT INTO manuscripts(drama_id,file_id,file_name,format,original_text,imported_at)
    VALUES ('a','book','原稿.txt','txt','夜访\n林远来了。\n夜访\n周伯来了。',1);
  INSERT INTO chapters VALUES ('a',0,'夜访'),('a',9,'夜访');
  BEGIN IMMEDIATE;
  INSERT INTO episodes(id,drama_id,number,created_at) VALUES ('e1','a',1,1);
  INSERT INTO episode_sources VALUES ('e1',1,'paste',NULL,'手动添加',1);
  COMMIT;
  BEGIN IMMEDIATE;
  INSERT INTO episodes(id,drama_id,number,chapter_start,created_at) VALUES ('e2','a',2,0,2),('e3','a',3,9,2);
  INSERT INTO episode_sources VALUES ('e2',1,'chapter',NULL,'林远来了。',2), ('e3',1,'chapter',NULL,'周伯来了。',2);
  UPDATE manuscripts SET confirmed_at=2 WHERE drama_id='a';
  COMMIT;
`);
reject("INSERT INTO episodes(id,drama_id,number,chapter_start,created_at) VALUES ('e4','a',4,0,3)", /UNIQUE/);
exec("BEGIN; INSERT INTO episodes(id,drama_id,number,created_at) VALUES ('e4','a',4,3)");
reject('COMMIT', /FOREIGN KEY/);
exec('ROLLBACK');
assert.equal(scalar('SELECT count(*) FROM episodes'), 3);

exec(`
  INSERT INTO scripts VALUES ('e3',1,1,3);
  INSERT INTO script_lines VALUES ('a','e3',1,1,0,5,'character','cc',NULL,1);
  UPDATE episodes SET script_rev=1,stage='review' WHERE id='e3';
`);
reject("UPDATE script_lines SET character_id='cb' WHERE episode_id='e3'", /FOREIGN KEY/);
reject("UPDATE episodes SET stage='done' WHERE id='e3'");
exec(`
  INSERT INTO plans VALUES ('p','e3',1,'[{"characterId":"cc","voiceVersionId":"v1"}]',3,'approved',4);
  INSERT INTO segments VALUES ('p',1,1,1,'hash-a','{}');
  UPDATE episodes SET stage='produce',plan_id='p' WHERE id='e3';
  INSERT INTO tasks(id,operation_id,kind,drama_id,episode_id,plan_id,input_version,input_json,status,created_at,updated_at)
    VALUES ('t','op','record','a','e3','p','approved','{}','running',4,4);
`);
const submit = (id, op, drama, episode) =>
  db
    .prepare(
      `
  INSERT INTO tasks(id,operation_id,kind,drama_id,episode_id,input_version,input_json,status,created_at,updated_at)
  VALUES (?,?,'prepare',?,?,'1','{}','queued',5,5)
`
    )
    .run(id, op, drama, episode);
assert.throws(() => submit('t2', 'other', 'a', 'e3'), /UNIQUE/);
assert.throws(() => submit('t2', 'op', 'a', 'e1'), /UNIQUE/);
assert.throws(() => submit('t2', 'other', 'b', 'e1'), /FOREIGN KEY/);
submit('t2', 'other', 'a', 'e1');

exec(`
  INSERT INTO task_steps(task_id,step_no,phase,lane,state) VALUES ('t',1,'generate','speech','running');
  INSERT INTO attempts(id,task_id,step_no,attempt_no,plan_id,segment_no,charge_key,state,created_at,updated_at)
    VALUES ('try1','t',1,1,'p',1,'charge-a','unknown',5,5);
`);
const retry = `INSERT INTO attempts(id,task_id,step_no,attempt_no,plan_id,segment_no,charge_key,state,created_at,updated_at)
    VALUES ('try2','t',1,2,'p',1,'charge-a','sending',6,6)`;
reject(retry, /UNIQUE/);
exec('BEGIN IMMEDIATE');
exec("UPDATE attempts SET retry_confirmed_at=6 WHERE id='try1'");
exec(retry);
exec('COMMIT');
exec(`
  UPDATE attempts SET state='succeeded',asset_id='clip',usage_ms=1000,updated_at=7 WHERE id='try2';
  INSERT INTO masters VALUES ('m','e3','p','mix',1000,7);
`);
reject("INSERT INTO master_parts VALUES ('m',1,'try1',0)", /invalid master part/);
exec(`
  INSERT INTO master_parts VALUES ('m',1,'try2',0);
  UPDATE episodes SET stage='done',master_id='m' WHERE id='e3';
  UPDATE task_steps SET state='done' WHERE task_id='t';
  UPDATE tasks SET status='done',hidden_at=8,updated_at=8 WHERE id='t';
`);
assert.equal(scalar("SELECT number FROM episodes WHERE stage='done'"), 3);
assert.equal(scalar("SELECT count(*) FROM episodes WHERE stage='done'"), 1);
assert.equal(scalar("SELECT count(*) FROM attempts WHERE task_id='t'"), 2);
exec(`
  BEGIN;
  UPDATE characters SET voice_version_id='v2' WHERE id='cc';
  UPDATE episodes SET stage='review',plan_id=NULL,master_id=NULL WHERE id='e3';
  COMMIT;
`);
assert.equal(scalar("SELECT json_extract(cast_json,'$[0].voiceVersionId') FROM plans WHERE id='p'"), 'v1');
assert.equal(scalar("SELECT count(*) FROM masters WHERE episode_id='e3'"), 1);
assert.equal(scalar("SELECT voice_version_id FROM characters WHERE id='cb'"), 'v1');

// 换声后旧录音仍可追溯，只有同集且输入完全匹配的版本才可以复用。
exec(`
  INSERT INTO plans VALUES ('p2','e3',1,'[{"characterId":"cc","voiceVersionId":"v2"}]',9,'approved2',10);
  INSERT INTO segments VALUES ('p2',1,1,1,'hash-b','{}');
  INSERT INTO masters VALUES ('m2','e3','p2','mix',1000,11);
  INSERT INTO plans VALUES ('p3','e3',1,'[{"characterId":"cc","voiceVersionId":"v1"}]',12,'approved3',13);
  INSERT INTO segments VALUES ('p3',1,1,1,'hash-a','{}');
  INSERT INTO masters VALUES ('m3','e3','p3','mix',1000,14);
`);
reject("INSERT INTO master_parts VALUES ('m2',1,'try2',0)", /invalid master part/);
exec("INSERT INTO master_parts VALUES ('m3',1,'try2',0)");
reject("UPDATE master_parts SET start_ms=100 WHERE master_id='m'", /immutable master part/);
reject("UPDATE episodes SET stage='done',plan_id='p2',master_id='m' WHERE id='e3'", /FOREIGN KEY/);
assert.equal(scalar("SELECT count(*) FROM master_parts WHERE attempt_id='try2'"), 2);

// 导出固定成片版本，同目标互斥，不影响本集新版的制作。
exec(`
  INSERT INTO tasks(id,operation_id,kind,drama_id,episode_id,master_id,target_key,input_version,input_json,status,created_at,updated_at)
    VALUES ('out','export-1','export','a','e3','m','output-a','m','{}','running',15,15);
`);
submit('t3', 'next', 'a', 'e3');
reject(
  `INSERT INTO tasks(id,operation_id,kind,drama_id,episode_id,master_id,target_key,input_version,input_json,status,created_at,updated_at)
  VALUES ('out2','export-2','export','a','e3','m3','output-a','m3','{}','queued',16,16)`,
  /UNIQUE/
);
assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
assert.equal(scalar('PRAGMA integrity_check'), 'ok');
console.log('PASS', process.versions.electron ?? 'Node', process.versions.node, scalar('SELECT sqlite_version()'));
db.close();
