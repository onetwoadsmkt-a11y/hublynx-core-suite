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
