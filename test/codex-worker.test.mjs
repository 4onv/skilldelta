import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createCodexWorker } from '../src/codex-worker.mjs';
import { checkCodexWorker } from '../src/codex-health.mjs';
import { diagnose } from '../src/onboarding.mjs';
import { generate } from '../src/provider.mjs';
import { command } from '../src/execute.mjs';

async function fixture(t,{timeoutMs=10000,key,onCommand}={}) {
  const directory=await mkdtemp(path.join(tmpdir(),'skilldelta-fake-codex-'));
  const executable=path.join(directory,'fake-codex.mjs');
  await writeFile(executable, String.raw`
    import assert from 'node:assert/strict';
    import {readFileSync,writeFileSync,existsSync} from 'node:fs';
    const args=process.argv.slice(2);
    if(args[0]==='--version'){console.log('codex-cli 0.167.2');process.exit(0);}
    assert.equal(args[0],'exec');
    assert.ok(args.includes('--ephemeral'));
    assert.ok(args.includes('--ignore-user-config'));
    assert.equal(args[args.indexOf('--sandbox')+1],'read-only');
    assert.equal(args[args.indexOf('--model')+1],'fake-model');
    assert.equal(args.at(-1),'-');
    const schema=JSON.parse(readFileSync(args[args.indexOf('--output-schema')+1],'utf8'));
    assert.deepEqual(schema.properties.files.required,['solution.mjs']);
    const prompt=readFileSync(0,'utf8');
    assert.ok(prompt.startsWith('SYSTEM\n'));
    assert.ok(!prompt.includes('HIDDEN_VERIFIER_SENTINEL'));
    assert.ok(!prompt.includes('EXTRA_PRIVATE_FIELD'));
    assert.equal(readFileSync('solution.mjs','utf8'),'// starter');
    assert.equal(existsSync('__skilldelta.test.mjs'),false);
    if(prompt.includes('HANG_FOR_TEST')) await new Promise(()=>setInterval(()=>{},1000));
    if(prompt.includes('FAIL_FOR_TEST')){console.error('PRIVATE_NATIVE_LOG');process.exit(7);}
    const answer=prompt.includes('SKILL_ONLY')?42:0;
    const file=args[args.indexOf('--output-last-message')+1];
    writeFileSync(file,JSON.stringify({files:{'solution.mjs':'export const answer='+answer+';'}}));
    console.log('PRIVATE_NATIVE_LOG');
  `);
  const worker=await createCodexWorker({model:'fake-model',executable,key,timeoutMs,
    commandFn: (program,args,options) => {
      if (args[1] === 'exec') onCommand?.(options.cwd);
      return command(program,args,options);
    }});
  await new Promise(resolve=>worker.server.listen(0,'127.0.0.1',resolve));
  const endpoint='http://127.0.0.1:'+worker.server.address().port+'/evaluate';
  t.after(async()=>{
    await worker.close();
    await rm(directory,{recursive:true,force:true,maxRetries:4,retryDelay:100});
  });
  const task={id:'answer',prompt:'Export answer.',editableFiles:['solution.mjs'],starter:{'solution.mjs':'// starter'},
    testSource:'HIDDEN_VERIFIER_SENTINEL',extra:'EXTRA_PRIVATE_FIELD'};
  const request={adapter:'skilldelta-http-v1',endpoint,model:worker.label,task,timeoutMs:10000,maxOutputTokens:100};
  return {worker,endpoint,request};
}

test('Codex worker runs a real subprocess through the HTTP v1 adapter with fresh public inputs',async t=>{
  const {request,worker}=await fixture(t);
  assert.equal(worker.label,'codex/0.167.2/fake-model');
  const baseline=await generate(request);
  const skill=await generate({...request,skillText:'SKILL_ONLY'});
  assert.equal(baseline.files['solution.mjs'],'export const answer=0;');
  assert.equal(skill.files['solution.mjs'],'export const answer=42;');
  assert.equal(skill.inputTokens,null);
  assert.equal(skill.outputTokens,null);
  assert.doesNotMatch(JSON.stringify(skill),/PRIVATE_NATIVE_LOG/);
});

test('worker rejects the wrong model, invalid paths, cross-origin requests and missing authentication',async t=>{
  const {request,endpoint}=await fixture(t,{key:'TEST_KEY'});
  await assert.rejects(generate(request),/HTTP 401/);
  await assert.rejects(generate({...request,key:'TEST_KEY',model:'wrong'}),/HTTP 400/);
  await assert.rejects(generate({...request,key:'TEST_KEY',task:{...request.task,editableFiles:['../escape.mjs']}}),/HTTP 400/);
  const response=await fetch(endpoint,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer TEST_KEY',origin:'https://example.invalid'},body:'{}'});
  assert.equal(response.status,415);
  const passed=await generate({...request,key:'TEST_KEY'});
  assert.equal(passed.files['solution.mjs'],'export const answer=0;');
});

test('doctor probes the Codex worker through loopback without starting an attempt',async t=>{
  let calls=0;
  const key='SYNTHETIC_WORKER_KEY';
  const {endpoint,worker}=await fixture(t,{key,onCommand:()=>calls++});
  const options={endpoint,model:worker.label,adapter:'skilldelta-http-v1',timeoutMs:150000};
  const commandFn=async()=>({code:1,output:''});
  const doctor=async(overrides={},env={SKILLDELTA_API_KEY:key},probeWorker=true)=>{
    const result=await diagnose({options:{...options,...overrides},env,commandFn,probeWorker});
    assert.doesNotMatch(JSON.stringify(result),/SYNTHETIC_WORKER_KEY/);
    return result.checks.filter(check=>check.name.startsWith('worker'));
  };
  assert.deepEqual(await doctor({}, {}, false),[]);
  assert.equal((await doctor())[0].status,'pass');
  assert.match((await doctor({},{}))[0].message,/rejected authentication/);
  assert.match((await doctor({model:'wrong'}))[0].message,/Model label differs/);
  assert.deepEqual((await doctor({timeoutMs:10000})).map(check=>[check.name,check.status]),
    [['worker','pass'],['worker-timeout','warn']]);
  assert.equal((await doctor({adapter:'chat-completions'}))[0].status,'fail');
  const crossOrigin=await fetch(endpoint,{headers:{authorization:'Bearer '+key,origin:'https://example.invalid'}});
  assert.equal(crossOrigin.status,403);
  assert.equal(calls,0);
});

test('worker probe rejects nonlocal URLs and does not follow redirects',async t=>{
  const seen=[];
  const server=createServer((request,response)=>{
    seen.push([request.method,request.url]);
    response.writeHead(307,{location:'/other'}).end('SYNTHETIC_PRIVATE_DETAILS');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const records=[];
  const add=(name,status,message)=>records.push({name,status,message});
  const endpoint='http://127.0.0.1:'+server.address().port+'/evaluate';
  await checkCodexWorker('https://example.invalid/evaluate','test-key','model',120000,add);
  await checkCodexWorker(endpoint+'?other=1','test-key','model',120000,add);
  assert.deepEqual(seen,[]);
  await checkCodexWorker(endpoint,'test-key','model',120000,add);
  assert.deepEqual(seen,[['GET','/evaluate']]);
  assert.ok(records.every(record=>record.status==='fail'));
  assert.doesNotMatch(JSON.stringify(records),/SYNTHETIC_PRIVATE_DETAILS|test-key/);
});

test('doctor CLI accepts --probe-worker and reads a matching worker label',async t=>{
  const {endpoint,worker}=await fixture(t);
  const bin=fileURLToPath(new URL('../bin/skilldelta.mjs',import.meta.url));
  const result=await command(process.execPath,[bin,'doctor','--json','--probe-worker',
    '--adapter','skilldelta-http-v1','--endpoint',endpoint,'--model',worker.label,'--timeout-ms','150000'],
  {timeoutMs:20000});
  assert.equal(result.code,2); // No project suite or skill was configured.
  assert.equal(JSON.parse(result.output).checks.find(check=>check.name==='worker').status,'pass');
});

test('native errors and worker timeouts return fixed HTTP errors without leaking native logs',async t=>{
  const {request}=await fixture(t,{timeoutMs:1000});
  for(const prompt of ['FAIL_FOR_TEST','HANG_FOR_TEST']){
    await assert.rejects(generate({...request,task:{...request.task,prompt}}),error=>{
      assert.match(error.message,/HTTP 502/);
      assert.doesNotMatch(error.message,/PRIVATE_NATIVE_LOG/);
      return true;
    });
  }
});

test('worker startup checks the CLI version without issuing an exec request',async()=>{
  const seen=[];
  const {label,server}=await createCodexWorker({model:'fake-model',executable:'codex',
    commandFn:async(executable,args)=>{seen.push({executable,args});return {code:0,output:'codex-cli 0.167.2'};}});
  assert.equal(label,'codex/0.167.2/fake-model');
  assert.deepEqual(seen,[{executable:'codex',args:['--version']}]);
  assert.equal(server.listening,false);
  await assert.rejects(createCodexWorker({model:'fake-model',commandFn:async()=>({code:0,output:'codex-cli 0.166.0'})}),/0.167.2/);
});

test('a disconnected evaluation cancels its subprocess and releases the worker for the next attempt', {timeout:30000}, async t=>{
  const started=Promise.withResolvers();
  const {request}=await fixture(t,{onCommand:started.resolve,timeoutMs:120000});
  const controller=new AbortController();
  const cancelled=assert.rejects(generate({
    ...request,task:{...request.task,prompt:'HANG_FOR_TEST'},signal:controller.signal,
  }),/abort/i);
  await started.promise;
  const probe=[];
  await checkCodexWorker(request.endpoint,undefined,request.model,150000,
    (name,status)=>probe.push([name,status]));
  assert.deepEqual(probe,[['worker','warn']]);
  controller.abort();
  await cancelled;
  let recovered=false;
  const deadline=Date.now()+10000;
  while(Date.now()<deadline){
    try {
      const result=await generate(request);
      assert.equal(result.files['solution.mjs'],'export const answer=0;');
      recovered=true;
      break;
    } catch(error){
      if(!/HTTP 409/u.test(error.message)) throw error;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
  }
  assert.equal(recovered,true,'The worker stayed busy after cancellation.');
});

test('subprocess stdin preserves large prompts without command-line arguments or startup hooks',async()=>{
  const input='input '.repeat(20000);
  const result=await command(process.execPath,['--input-type=module','-e',
    "import {readFileSync} from 'node:fs'; console.log(readFileSync(0,'utf8').length);"],{
      input,timeoutMs:10000,env:{...process.env,NODE_OPTIONS:'--require=missing-hook',NODE_TEST_CONTEXT:'child-v8'},
    });
  assert.equal(result.code,0,result.output);
  assert.equal(result.output.trim(),String(input.length));
});

test('closing the worker cancels an active subprocess and waits for workspace cleanup', {timeout:15000}, async t => {
  const started = Promise.withResolvers();
  const { worker, request } = await fixture(t, {timeoutMs:120000, onCommand:started.resolve});
  const interrupted = assert.rejects(generate({
    ...request, task:{...request.task,prompt:'HANG_FOR_TEST'},
  }));
  const workspace = await started.promise;
  await access(workspace);
  const closing = worker.close();
  assert.equal(worker.close(), closing);
  await closing;
  await interrupted;
  await assert.rejects(access(workspace), {code:'ENOENT'});
  assert.equal(worker.server.listening, false);
});
