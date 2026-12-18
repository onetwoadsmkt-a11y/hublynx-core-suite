export function parseMessage(payload:any,now=Date.now()) {
  const d=payload?.data, k=d?.key, m=d?.message;
  if(!["messages.upsert","send.message"].includes(payload?.event) || typeof k?.fromMe!=="boolean" || !k.id || !m) return null;
  const jid=k.remoteJid;
  if(typeof jid!=="string" || !/^\d{8,15}@s\.whatsapp\.net$|^\d+@lid$/.test(jid)) return null;
  const address=jid.endsWith("@lid") ? k.remoteJidAlt ?? k.senderPn : jid;
  if(typeof address!=="string" || !/^\d{8,15}@s\.whatsapp\.net$/.test(address)) return null;
  const msg=m.ephemeralMessage?.message ?? m;
  const body=msg.conversation || msg.extendedTextMessage?.text ||
    (msg.imageMessage?"[Imagem] "+(msg.imageMessage.caption||""):msg.audioMessage?"[Áudio]":
    msg.videoMessage?"[Vídeo] "+(msg.videoMessage.caption||""):msg.documentMessage?"[Documento] "+(msg.documentMessage.fileName||""):
    msg.stickerMessage?"[Figurinha]":msg.locationMessage?"[Localização]":msg.contactMessage?"[Contato]":"");
  const time=Number(d.messageTimestamp)*1000;
  if(!body || typeof body!=="string" || !(time>0 && time<=now+60000)) return null;
  return {phone:address.split("@")[0],external_id:String(k.id),sender_name:!k.fromMe && typeof d.pushName==="string"?d.pushName.trim().slice(0,100)||null:null,
    outgoing:k.fromMe,body:body.slice(0,16000),sent_at:new Date(time).toISOString()};
}
export type Schedule = { enabled:boolean; starts_at:string|null; ends_at:string|null; message:string };
export function incoming(payload:any, schedule:Schedule, now=Date.now()) {
  const d=payload?.data, key=d?.key;
  if (payload?.event!=="messages.upsert" || key?.fromMe!==false || !d?.message || d.message.protocolMessage || d.message.reactionMessage || d.message.senderKeyDistributionMessage) return null;
  const jid=key.remoteJid;
  if(typeof jid!=="string" || !/^\d{8,15}@s\.whatsapp\.net$|^\d+@lid$/.test(jid)) return null;
  const address=jid.endsWith("@lid") ? key.remoteJidAlt ?? key.senderPn : jid;
  if(typeof address!=="string" || !/^\d{8,15}@s\.whatsapp\.net$/.test(address)) return null;
  const sent=Number(d.messageTimestamp)*1000;
  if(!schedule.enabled || !schedule.message.trim() || !(sent>=Date.parse(schedule.starts_at??"") && sent<=now+60000 && now-sent<300000 && now>=Date.parse(schedule.starts_at??"") && now<Date.parse(schedule.ends_at??""))) return null;
  return address.split("@")[0];
}
