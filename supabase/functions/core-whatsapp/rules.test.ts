import { test } from "node:test";
import assert from "node:assert/strict";
import { incoming, parseMessage } from "./rules.ts";
const now=Date.parse("2026-12-18T03:00:00Z");
const schedule={enabled:true,message:"Férias",starts_at:new Date(now).toISOString(),ends_at:new Date(now+600000).toISOString()};
const jid="5511999999999@s.whatsapp.net";
const data={key:{fromMe:false,remoteJid:jid},message:{conversation:"Olá"},messageTimestamp:now/1000};
const event={event:"messages.upsert",data};
test("aceita conversa direta e LID com telefone confirmado",()=>{
  assert.equal(incoming(event,schedule,now),"5511999999999");
  assert.equal(incoming({...event,data:{...data,key:{fromMe:false,remoteJid:"123@lid",remoteJidAlt:jid}}},schedule,now),"5511999999999");
});
test("ignora grupos, status, mensagens próprias e reações",()=>{
  for(const key of [{fromMe:true,remoteJid:jid},...["123@g.us","status@broadcast","123@lid"].map(remoteJid=>({fromMe:false,remoteJid}))])
    assert.equal(incoming({...event,data:{...data,key}},schedule,now),null);
  assert.equal(incoming({...event,data:{...data,message:{reactionMessage:{}}}},schedule,now),null);
});
test("respeita pausa, início, expiração e atraso",()=>{
  assert.equal(incoming(event,{...schedule,enabled:false},now),null);
  assert.equal(incoming(event,schedule,now-1),null);
  assert.equal(incoming(event,schedule,now+300000),null);
  assert.equal(incoming({...event,data:{...data,messageTimestamp:now/1000+600}},schedule,now+600000),null);
});
test("histórico independente do aviso, com identificação para eliminar repetições",()=>{
  const d={...data,key:{...data.key,id:"abc"},pushName:"Teste"};
  assert.equal(parseMessage({...event,data:d},now)?.body,"Olá");
  assert.equal(parseMessage({...event,data:d},now)?.external_id,"abc");
  assert.equal(parseMessage({...event,data:{...d,key:{...d.key,remoteJid:"123@g.us"}}},now),null);
  assert.equal(parseMessage({...event,data:{...d,key:{...d.key,fromMe:true}}},now)?.outgoing,true);
  assert.equal(parseMessage({...event,data:{...d,message:{audioMessage:{}}}},now)?.body,"[Áudio]");
});