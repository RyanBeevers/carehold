import {connectionOrigins,connectionReturn} from './homebase-redirect-origin';
import type {CareEnv} from './types';
import {makeAuth} from './auth';
const cookie='carehold-homebase-handoff';
const json=(body:unknown,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'}});
const err=(error:string,status:number)=>json({error},status);
const id=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const hex=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const label=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=160;
const hash=async(v:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v))),b=>b.toString(16).padStart(2,'0')).join('');
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
const equal=(a:string,b:string)=>{if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a.charCodeAt(i)^b.charCodeAt(i);return d===0;};
const sessionExpiry="(CASE WHEN typeof(s.expiresAt) IN ('integer','real') THEN s.expiresAt ELSE CAST(strftime('%s',s.expiresAt) AS INTEGER)*1000 END)>?";
const adult="c.classification='adult' AND EXISTS(SELECT 1 FROM passkey p WHERE p.userId=s.userId) AND NOT EXISTS(SELECT 1 FROM household_member_classes c2 WHERE c2.user_id=s.userId AND c2.classification IN ('child','teen'))";
function handoff(req:Request){const entries=(req.headers.get('cookie')??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(cookie+'='));const proof=entries.length===1?entries[0]!.slice(cookie.length+1):'';return hex(proof)?proof:null;}
export async function careRedirect(req:Request,env:CareEnv,now=Date.now()){
 const url=new URL(req.url),db=env.DB,action=url.pathname.slice('/api/homebase/redirect-'.length);
 const origins=connectionOrigins(env.HOMEBASE_LOCAL_FIXTURE,url.origin,env.APP_ORIGIN,env.HOMEBASE_REDIRECT_ORIGIN);
 if(!origins||!hex(env.HOMEBASE_BRIDGE_SECRET))return err('Redirect pilot not enabled',404);
 if(req.method!=='POST')return err('Method not allowed',405);
 if(action==='enter'){
  if(url.origin!==origins.source||req.headers.get('origin')!==origins.home)return err('Untrusted connection origin',403);
  if(!req.headers.get('content-type')?.startsWith('application/x-www-form-urlencoded'))return err('Invalid handoff',400);
  const raw=await req.text();if(raw.length>512)return err('Invalid handoff',400);
  const p=new URLSearchParams(raw),requestId=p.get('requestId');if(!id(requestId)||p.getAll('requestId').length!==1)return err('Invalid request',400);
  const proof=random(),claim=await db.prepare('UPDATE homebase_redirect_requests SET browser_hash=? WHERE id=? AND browser_hash IS NULL AND approved_link_id IS NULL AND expires_at>?').bind(await hash(proof),requestId,now).run();
  return claim.meta.changes===1?new Response(null,{status:303,headers:{Location:origins.source+'/settings#homebase='+requestId,'Set-Cookie':cookie+'='+proof+'; HttpOnly; SameSite=Strict; Path=/api/homebase/; Max-Age=600'+(origins.secure?'; Secure':''),'Cache-Control':'no-store','Referrer-Policy':'no-referrer'}}):err('Request unavailable',409);
 }
 let b:Record<string,unknown>;try{const raw=await req.text();if(raw.length>4096)return err('Request too large',413);const v:unknown=JSON.parse(raw);if(!v||typeof v!=='object'||Array.isArray(v))throw Error();b=v as Record<string,unknown>;}catch{return err('Invalid request',400);}
 if(!id(b.requestId))return err('Invalid request',400);const requestId=b.requestId;
 if(action==='details'||action==='approve'){
  if(url.origin!==origins.source||req.headers.get('origin')!==origins.source||req.headers.get('x-carehold-request')!=='1')return err('Untrusted origin',403);
  const proof=handoff(req),session=await makeAuth(env).api.getSession({headers:req.headers});
  if(!proof||!session?.user.id||!session.session.id||!id(b.householdId))return err('Open your adult care circle and start from Homebase',403);
  const browserHash=await hash(proof),subject=session.user.id,sessionId=session.session.id;
  const eligible=await db.prepare(`SELECT a.name AS account,h.name AS household FROM session s JOIN "user" a ON a.id=s.userId JOIN household_members m ON m.user_id=s.userId JOIN households h ON h.id=m.household_id JOIN household_member_classes c ON c.household_id=m.household_id AND c.user_id=m.user_id WHERE s.id=? AND s.userId=? AND m.household_id=? AND ${sessionExpiry} AND ${adult}`).bind(sessionId,subject,b.householdId,now).first<{account:string;household:string}>();
  if(!eligible)return err('Adult membership and current passkey-enabled session required',403);
  if(action==='details'){
   const row=await db.prepare('SELECT home_account AS account,home_household AS household,expires_at AS expiresAt FROM homebase_redirect_requests WHERE id=? AND browser_hash=? AND approved_link_id IS NULL AND expires_at>?').bind(requestId,browserHash,now).first<{account:string;household:string;expiresAt:number}>();
   return row?json({...row,sourceAccount:eligible.account,sourceHousehold:eligible.household,accountId:subject,scope:'read_only',returnUrl:connectionReturn(origins.home,requestId)}):err('Request unavailable',409);
  }
  if(b.confirm!==true||b.scope!=='read_only'||b.accountId!==subject)return err('Explicit temporary read-only consent required',400);
  const link=random(),codeHash=await hash(random()),expiresAt=now+600000;
  const results=await db.batch([
   db.prepare(`INSERT INTO homebase_care_links(id,household_id,user_id,session_id,challenge_hash,code_hash,expires_at) SELECT ?,m.household_id,s.userId,s.id,r.verifier_hash,?,? FROM homebase_redirect_requests r JOIN session s ON s.id=? AND s.userId=? JOIN household_members m ON m.user_id=s.userId AND m.household_id=? JOIN household_member_classes c ON c.household_id=m.household_id AND c.user_id=m.user_id WHERE r.id=? AND r.browser_hash=? AND r.approved_link_id IS NULL AND r.expires_at>? AND ${sessionExpiry} AND ${adult}`).bind(link,codeHash,expiresAt,sessionId,subject,b.householdId,requestId,browserHash,now,now),
   db.prepare('UPDATE homebase_redirect_requests SET approved_link_id=? WHERE id=? AND browser_hash=? AND approved_link_id IS NULL AND EXISTS(SELECT 1 FROM homebase_care_links WHERE id=?)').bind(link,requestId,browserHash,link)
  ]);
  return results[1]?.meta.changes===1?json({ok:true,expiresAt,returnUrl:connectionReturn(origins.home,requestId)}):err('Consent unavailable or membership changed',409);
 }
 if(!equal(req.headers.get('authorization')??'','Bearer '+env.HOMEBASE_BRIDGE_SECRET))return err('Unauthorized',401);
 if(action==='prepare'){
  if(!hex(b.verifierHash)||!label(b.account)||!label(b.household))return err('Invalid request',400);
  await db.batch([db.prepare('DELETE FROM homebase_redirect_requests WHERE expires_at<=?').bind(now),db.prepare('INSERT INTO homebase_redirect_requests(id,verifier_hash,home_account,home_household,expires_at) VALUES(?,?,?,?,?)').bind(requestId,b.verifierHash,b.account,b.household,now+600000)]);
  return json({ok:true},201);
 }
 if(!hex(b.verifier))return err('Invalid server proof',400);const verifierHash=await hash(b.verifier);
 if(action==='review'){
  const row=await db.prepare(`SELECT a.name AS account,h.name AS household,l.expires_at AS expiresAt FROM homebase_redirect_requests r JOIN homebase_care_links l ON l.id=r.approved_link_id JOIN session s ON s.id=l.session_id AND s.userId=l.user_id JOIN "user" a ON a.id=s.userId JOIN households h ON h.id=l.household_id JOIN household_members m ON m.household_id=h.id AND m.user_id=s.userId JOIN household_member_classes c ON c.household_id=m.household_id AND c.user_id=m.user_id WHERE r.id=? AND r.verifier_hash=? AND r.expires_at>? AND l.expires_at>? AND ${sessionExpiry} AND l.redeemed_at IS NULL AND l.revoked_at IS NULL AND ${adult}`).bind(requestId,verifierHash,now,now,now).first<{account:string;household:string;expiresAt:number}>();
  return row?json({account:row.account.slice(0,160),household:row.household.slice(0,160),scope:'read_only',expiresAt:row.expiresAt}):err('Temporary consent unavailable',409);
 }
 if(action==='redeem'){
  if(b.scope!=='read_only'||typeof b.expiresAt!=='number'||!Number.isSafeInteger(b.expiresAt)||b.expiresAt<=now)return err('Invalid or expired consent',400);
  const row=await db.prepare(`UPDATE homebase_care_links SET redeemed_at=? WHERE id=(SELECT r.approved_link_id FROM homebase_redirect_requests r JOIN session s ON s.id=homebase_care_links.session_id AND s.userId=homebase_care_links.user_id JOIN household_members m ON m.household_id=homebase_care_links.household_id AND m.user_id=s.userId JOIN household_member_classes c ON c.household_id=m.household_id AND c.user_id=m.user_id WHERE r.id=? AND r.verifier_hash=? AND r.expires_at>? AND ${sessionExpiry} AND ${adult}) AND challenge_hash=? AND expires_at=? AND expires_at>? AND redeemed_at IS NULL AND revoked_at IS NULL RETURNING id,household_id AS householdId,user_id AS userId,expires_at AS expiresAt`).bind(now,requestId,verifierHash,now,now,verifierHash,b.expiresAt,now).first<{id:string;householdId:string;userId:string;expiresAt:number}>();
  return row?json(row):err('Consent expired, revoked or already used',409);
 }
 return err('Not found',404);
}
