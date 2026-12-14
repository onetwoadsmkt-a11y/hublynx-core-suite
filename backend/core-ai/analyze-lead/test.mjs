import fs from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import assert from "node:assert/strict";
let handler,ctx,stored=[],calls=0,valid=true,fail=false;
const lead_id='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const rows={leads:{name:'Exemplo Testador',stage_id:1,lead_score:42,metadata:{respostas:{ff:"sim",email:"privado@test.com",phone:"11999999999",prazo:"6 meses"},dedicacao:"integral",experiencia:"lojista"}},pipeline_stages:{pipeline_id:'43a68719-131b-46aa-8e9a-2cd6d0633379',name:'Teste'},core_ai_knowledge:['icp','commercial','instructions','campaigns','forms','documents'].map(category=>({category,title:category,content:"experiência lojista no setor"})),lead_answer_labels:[{field_key:'ff',label:'Investimento',options:{sim:'Disponível'}}],lead_notes:[{body:"Exemplo Testador disse pelo WhatsApp: R$ 100 mil, sócio. 11999999999"}],lead_tasks:[{title:'Retorno amanhã'}],lead_events:[{kind:'stage_changed',description:'agendamento'}],lead_form_submissions:[{answers:{motivo:"expansão"}}],form_submissions:[{id:'1'}],form_answers:[{form_questions:{question:"Prazo?"},answer:"junho"}],core_ai_lead_history:stored};
const db={auth:{getUser:()=>({data:{user:valid?{id:'u'}:null}})},from(table){
const filters={};let op='';
const query=new Proxy({}, {get(_,key){
if(key==='then')return resolve=>{
if(['lead_notes','lead_tasks','lead_events','lead_form_submissions','core_ai_lead_history'].includes(table)){assert.equal(filters.lead_id,lead_id);assert.ok(filters.organization_id)}
if(table==='leads')assert.equal(filters.id,lead_id);
resolve({data:op==='range'?[]:rows[table],error:fail&&table==='lead_notes'})};
return (...args)=>{if(key==='eq')filters[args[0]]=args[1];
if(key==='range')op='range';
if(['insert','update','delete'].includes(key)){assert.equal(table,'core_ai_lead_history');if(key==='insert'){stored.push({...args[0],created_at:new Date()});return {error:null}}}
return query}
}});return query}};
const Deno={serve:f=>handler=f,env:{get:()=>'mock'}};
const fetch=async(url,opts)=>{if(!opts.body)return Response.json({models:[{name:"models/gemini-flash-lite",supportedGenerationMethods:["generateContent"]}]});calls++;ctx=JSON.parse(JSON.parse(opts.body).contents[0].parts[0].text);return Response.json({candidates:[{content:{parts:[{text:"Diagnóstico "+calls}]}}]})};
const code=stripTypeScriptTypes(fs.readFileSync("index.ts","utf8").split('\n').slice(1).join('\n'));
new Function('Deno','createClient','fetch',code)(Deno,()=>db,fetch);
const run=question=>handler(new Request("http://localhost/",{method:'POST',body:JSON.stringify({lead_id,question})}));
valid=false;assert.equal((await run()).status,401);valid=true;
let pid=rows.pipeline_stages.pipeline_id;rows.pipeline_stages.pipeline_id='other';assert.equal((await run()).status,403);rows.pipeline_stages.pipeline_id=pid;
let first=await run();assert.equal(first.status,200);assert.equal(stored.length,1);
const body=JSON.stringify(ctx);
for(let v of ['Disponível','lojista','integral','WhatsApp','Retorno amanhã','agendamento','expansão','junho','6 meses'])assert(body.includes(v),v);
for(let v of ['11999999999','privado@test','Testador'])assert(!body.includes(v));
assert.equal(Object.values(ctx.base).filter(v=>v.length).length,6);
rows.lead_notes[0].body="Novo retorno de R$ 200 mil";await run();assert(ctx.dados.notas[0].body.includes('200 mil'));assert.equal(stored.length,2);
let result=await (await run('histórico de análises')).json();assert(result.analysis.includes('Diagnóstico 1'));assert.equal(calls,2);
fail=true;let chat=await (await run('e agora?')).json();assert(chat.analysis.includes('indisponíveis'));assert.equal(stored.length,2);assert.equal(ctx.dados.ficha.score,42);
rows.core_ai_knowledge=[];assert.equal((await run()).status,503);
console.log('PASS: access, pipeline, CRM, forms, labels, notes, contact masking, knowledge, refresh, history, partial errors, chat, scoring, unavailable ICP');
