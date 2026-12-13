import {summarizeCare, type CareBridgeDb} from './homebase';
const valid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const identity=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(x);
const hex=(b:Uint8Array)=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const hash=async(s:string)=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))));
const equal=(a:string,b:string)=>{if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const err=(error:string,status:number)=>json({error},status);
const eligible="EXISTS(SELECT 1 FROM household_members m JOIN household_member_classes c ON c.household_id=m.household_id AND c.user_id=m.user_id WHERE m.household_id=l.household_id AND m.user_id=l.user_id AND c.classification='adult') AND EXISTS(SELECT 1 FROM passkey p WHERE p.userId=l.user_id) AND NOT EXISTS(SELECT 1 FROM household_member_classes c WHERE c.user_id=l.user_id AND c.classification IN ('child','teen'))";
const enrolled="EXISTS(SELECT 1 FROM session s WHERE s.id=l.enrollment_session_id AND s.userId=l.user_id AND (CASE WHEN typeof(s.expiresAt) IN ('integer','real') THEN s.expiresAt ELSE CAST(strftime('%s',s.expiresAt) AS INTEGER)*1000 END)>?)";
type Session={userId:string;sessionId:string};
type Today=Parameters<typeof summarizeCare>[0];
// Narrow, separate server bridge. No source sessions or care content are
// exported. Redeemed grants only permit a summary; no schedule, writes or words.
export async function carePinBridge(req:Request,db:CareBridgeDb,secret:string|undefined,origin:string,session:()=>Promise<Session|null>,readToday:(h:string,u:string)=>Promise<Today>,at=Date.now()){
 const started=Date.now(),action=new URL(req.url).pathname.slice('/api/homebase/pin-'.length);
 if(req.method!=='POST')return err('Method not allowed',405);
 if(!valid(secret))return err('Integration disabled',503);
 const local=action==='authorize'||action==='revoke';
 let actor:Session|null=null;
 if(local){
  if(new URL(req.url).origin!==origin||req.headers.get('origin')!==origin||req.headers.get('x-carehold-request')!=='1')return err('Untrusted origin',403);
  actor=await session().catch(()=>null);if(!actor)return err('Sign in to Carehold',401);
 }else if(!equal(req.headers.get('Authorization')||'','Bearer '+secret))return err('Unauthorized',401);
 let b:Record<string,unknown>;try{const raw=await req.text();if(raw.length>4096)return err('Request too large',413);const v:unknown=JSON.parse(raw);if(!v||typeof v!=='object'||Array.isArray(v))throw Error();b=v as Record<string,unknown>;}catch{return err('Invalid request',400);}
 if(actor&&action==='authorize'){
  if(!identity(b.householdId)||!valid(b.challenge)||b.confirmPinOnly!==true)return err('Explicit persistent PIN-only consent required',400);
  const id=random(),code=random();
  // Require a live passkey-enabled adult source session at enrollment.
  const saved=await db.prepare(`INSERT INTO homebase_pin_links(id,household_id,user_id,enrollment_session_id,challenge_hash,code_hash,enrollment_expires_at,created_at) SELECT ?,l.household_id,l.user_id,l.enrollment_session_id,?,?,?,? FROM (SELECT ? AS household_id,? AS user_id,? AS enrollment_session_id) l WHERE ${eligible} AND ${enrolled} RETURNING id`).bind(id,await hash(b.challenge),await hash(code),at+600000,at,b.householdId,actor.userId,actor.sessionId,at).first();
  return saved?json({code,expiresAt:at+600000,pinOnly:true},201):err('Adult membership and current passkey session required',403);
 }
 if(actor&&action==='revoke'){
  if(!identity(b.householdId))return err('Invalid care circle',400);
  await db.prepare('UPDATE homebase_pin_links SET revoked_at=? WHERE household_id=? AND user_id=? AND revoked_at IS NULL').bind(at,b.householdId,actor.userId).run();
  return json({ok:true});
 }
 if(action==='redeem'){
  if(!valid(b.challenge)||!valid(b.code))return err('Invalid proof',400);
  const row=await db.prepare(`UPDATE homebase_pin_links AS l SET redeemed_at=?,enrollment_session_id=NULL WHERE challenge_hash=? AND code_hash=? AND enrollment_expires_at>? AND redeemed_at IS NULL AND revoked_at IS NULL AND ${eligible} AND ${enrolled} RETURNING id,household_id AS householdId,user_id AS userId`).bind(at,await hash(b.challenge),await hash(b.code),at,at).first<{id:string;householdId:string;userId:string}>();
  return row?json({...row,pinOnly:true}):err('Proof unavailable',404);
 }
 if(action!=='summary'&&action!=='introspect')return err('Not found',404);
 if(!valid(b.linkId)||!identity(b.householdId)||!identity(b.userId))return err('Invalid link',400);
 const linkId=b.linkId,h=b.householdId,u=b.userId;
 const allowed=()=>db.prepare(`SELECT l.id FROM homebase_pin_links l WHERE l.id=? AND l.household_id=? AND l.user_id=? AND l.redeemed_at IS NOT NULL AND l.revoked_at IS NULL AND ${eligible}`).bind(linkId,h,u).first();
 if(!await allowed())return action==='introspect'?json({version:1,authorized:false}):err('Link revoked or unavailable',404);
 if(action==='introspect')return json({version:1,authorized:true,scope:'read_only'});
 const today=await readToday(h,u);
 if(!await allowed())return err('Link revoked or unavailable',404);
 const checkedAt=at+Math.max(0,Date.now()-started);
 return json({...summarizeCare(today,checkedAt),pinOnly:true});
}
