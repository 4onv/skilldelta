import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../src/config.mjs';
import { fingerprint, compareFingerprints } from '../src/fingerprint.mjs';

const root = fileURLToPath(new URL('../',import.meta.url));
const a = { id:'a', prompt:'A', starter:{}, editableFiles:[] };
const b = { ...a, id:'b', prompt:'B' };
const make = (tasks, text='private', options={}) => fingerprint({tasks},{text},options);
const saved = make([a,b]);

test('order and verifier changes do not affect outbound requests',()=>{
  assert.deepEqual(make([{ ...b, testSource:'changed' },a]),saved);
  assert.equal(compareFingerprints(saved,saved).match,true);
});

test('isolate skill-only changes, task edits and membership',()=>{
  const x = compareFingerprints(saved,make([b,{...a,id:'c'}],'new'));
  assert.deepEqual(x.added,['c']);
  assert.deepEqual(x.removed,['a']);
  assert.deepEqual(x.changed,[{id:'b',conditions:['skill']}]);
  const y = compareFingerprints(saved,make([a,{...b,prompt:'new'}]));
  assert.deepEqual(y.changed,[{id:'b',conditions:['baseline','skill']}]);
});

test('an explicit model named like the placeholder is distinct and token limits matter',()=>{
  const x=compareFingerprints(saved,make([a,b],'private',{model:'preview-only'}));
  assert.equal(x.match,false);
  assert.deepEqual(x.metadata,['modelPlaceholder']);
  assert.equal(compareFingerprints(saved,make([a,b],'private',{maxOutputTokens:64})).changed.length,2);
});

test('both adapters hash the preview bodies without printing sensitive content',()=>{
  for(const adapter of ['chat-completions','skilldelta-http-v1']){
    const result=invoke('fingerprint','--adapter',adapter);
    assert.equal(result.status,0,result.stderr);
    assert.doesNotMatch(result.stdout,/PRIVATE|sumPower|solution\.mjs|Additional skill|testFile/);
    const p=JSON.parse(invoke('preview','--task','power-sum','--adapter',adapter).stdout);
    const row=JSON.parse(result.stdout).tasks.find(t=>t.id==='power-sum');
    for(const k of ['baseline','skill'])assert.equal(row[k],sha256(JSON.stringify(p[k])));
  }
});

function invoke(...args){
  return spawnSync(process.execPath,['bin/skilldelta.mjs',...args,'--suite','examples/meter-data/suite.json',
    '--skill','examples/meter-data/SKILL.md','--model','PRIVATE_MODEL'],
    {cwd:root,encoding:'utf8',env:{...process.env,SKILLDELTA_API_KEY:'PRIVATE_KEY'}});
}
test('CLI handles saved files, drift and malformed manifests without leaking the file',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'fingerprint-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const path=join(dir,'snapshot.json');
  const result=invoke('fingerprint');
  await writeFile(path,'\uFEFF'+result.stdout);
  assert.equal(invoke('fingerprint',path).status,0);
  const change=invoke('fingerprint',path,'--max-output-tokens','256');
  assert.equal(change.status,1);
  assert.equal(JSON.parse(change.stdout).changed.length,2);
  const obj=JSON.parse(result.stdout);
  for(const bad of ['PRIVATE_TEXT',JSON.stringify({...obj,tasks:[obj.tasks[0],obj.tasks[0]]}),
    JSON.stringify({...obj,extra:'PRIVATE_TEXT'})]){
    await writeFile(path,bad);
    const r=invoke('fingerprint',path);
    assert.equal(r.status,2);
    assert.equal(r.stdout,'');
    assert.doesNotMatch(r.stderr,/PRIVATE/);
  }
  assert.equal(invoke('fingerprint','--task','power-sum').status,2);
});
