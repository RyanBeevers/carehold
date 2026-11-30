type Env={DB:D1Database;HOMEBASE_INTEGRATION_STAGING?:string;STAGING_ENROLLMENT_TOKEN?:string;STAGING_ENROLLMENT_EXPIRES_AT?:string};
const closed=()=>Response.json({error:'Account setup unavailable'},{status:403,headers:{'cache-control':'no-store'}});
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
export function stagingSetupEnabled(env:Env,origin:string|undefined,now=Date.now()){
 return env.HOMEBASE_INTEGRATION_STAGING==='true'&&typeof origin==='string'&&/^https:\/\/homebase-care-staging[.]wavelength-woodworks-loop-api[.]workers[.]dev$/.test(origin)&&
 typeof env.STAGING_ENROLLMENT_TOKEN==='string'&&/^[a-f0-9]{64}$/.test(env.STAGING_ENROLLMENT_TOKEN)&&
 typeof env.STAGING_ENROLLMENT_EXPIRES_AT==='string'&&/^\d{13}$/.test(env.STAGING_ENROLLMENT_EXPIRES_AT)&&
 Number(env.STAGING_ENROLLMENT_EXPIRES_AT)>now;
}
async function sameToken(a:string,b:string){
 if(!/^[a-f0-9]{64}$/.test(a))return false;
 const digest=async(v:string)=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));
 const [x,y]=await Promise.all([digest(a),digest(b)]);
 let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]!^y[i]!;
 return diff===0;
}
export async function stagingEnrollment(request:Request,env:Env,origin:string|undefined,signup:(r:Request)=>Promise<Response>,now=Date.now()){
 if(typeof origin!=='string'||!stagingSetupEnabled(env,origin,now)||new URL(request.url).origin!==origin)return closed();
 if(request.method!=='POST'||request.headers.get('origin')!==origin||!request.headers.get('content-type')?.startsWith('application/json'))return closed();
 if(!await sameToken(request.headers.get('x-homebase-setup')??'',env.STAGING_ENROLLMENT_TOKEN!))return closed();
 let body:Record<string,unknown>;
 try{const raw=await request.text();if(raw.length>4096)return closed();body=JSON.parse(raw);if(!body||typeof body!=='object'||Array.isArray(body))return closed();}catch{return closed();}
 const name=typeof body.name==='string'?body.name.trim():'',email=typeof body.email==='string'?body.email.trim().toLowerCase():'',password=body.password;
 if(!name||name.length>80||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||typeof password!=='string'||password.length<12||password.length>128)return json({error:'Enter a name, valid email and password of 12–128 characters.'},400);
 // Atomic reservation before calling the internal-only signup handler. A failed signup
 // consumes the attempt too; never automatically reopen registration after an ambiguous failure.
 const reserved=await env.DB.prepare('INSERT INTO homebase_staging_enrollment(id,claimed_at) SELECT 1,? WHERE NOT EXISTS(SELECT 1 FROM "user") ON CONFLICT(id) DO NOTHING').bind(now).run();
 if(reserved.meta.changes!==1)return closed();
 const result=await signup(new Request(origin+'/api/auth/sign-up/email',{method:'POST',headers:{'content-type':'application/json',origin:origin},body:JSON.stringify({name,email,password})}));
 if(!result.ok)return json({error:'Setup stopped. Contact the staging administrator before retrying.'},409);
 return json({ok:true},201);
}
