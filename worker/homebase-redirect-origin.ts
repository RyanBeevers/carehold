export type RedirectOrigins={home:string;source:string;secure:boolean};
function exactHttps(value:string|undefined):value is string{
 if(!value)return false;
 try{const u=new URL(value);return u.protocol==='https:'&&u.origin===value&&!u.username&&!u.password&&u.hostname!=='localhost'&&!u.hostname.endsWith('.localhost')&&!u.hostname.endsWith('.invalid');}catch{return false;}
}
export function connectionOrigins(fixture:string|undefined,actual:string,source:string,home:string|undefined):RedirectOrigins|null{
 if(fixture==='true')return source==='http://localhost:8793'&&[source,'http://127.0.0.1:8793'].includes(actual)?{source,home:'http://localhost:5173',secure:false}:null;
 if(!exactHttps(source)||!exactHttps(home)||actual!==source||source===home)return null;
 return {source,home,secure:true};
}
export function connectionReturn(home:string,requestId:string){return home+'/connections#care='+encodeURIComponent(requestId);}
