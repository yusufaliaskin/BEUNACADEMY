const URL='https://uyallpcykygkdcezpgym.supabase.co';
const KEY=process.env.BEUN_PUBLISHABLE;
const log=(...a)=>console.log(...a);
async function login(e,p){const r=await fetch(`${URL}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({email:e,password:p})});const b=await r.json();return{token:b.access_token,userId:b.user?.id};}
const H=t=>({apikey:KEY,Authorization:`Bearer ${t}`,'Content-Type':'application/json'});
async function rest(t,path,init={}){const r=await fetch(`${URL}/rest/v1/${path}`,{...init,headers:{...H(t),...(init.headers||{})}});const x=await r.text();let b=null;try{b=x?JSON.parse(x):null}catch{b=x.slice(0,150)}return{status:r.status,body:b};}
const ins=(t,table,rows)=>rest(t,table,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(rows)});
const admin=await login('admin@admin.com','123456');
const stu=await login('test@test.com','123456');
const created=await ins(admin.token,'notifications',[
 {audience:'all',user_id:null,type:'system',title:'E2E herkes',body:'x'},
 {audience:'user',user_id:stu.userId,type:'system',title:'E2E ogrenci',body:'y'},
 {audience:'user',user_id:admin.userId,type:'system',title:'E2E admin',body:'z'},
]);
log('insert',created.status,Array.isArray(created.body)?created.body.length:JSON.stringify(created.body).slice(0,120));
log('insertBody',JSON.stringify(created.body).slice(0,300));
const createdRows=Array.isArray(created.body)?created.body:[];
const ids=createdRows.map((n)=>n.id);
const vis=await rest(stu.token,`notifications?select=id,title&id=in.(${ids.join(',')})`);
const titles=(Array.isArray(vis.body)?vis.body:[]).map((n)=>n.title);
log('visibility',vis.status,'count',titles.length,'all',titles.includes('E2E herkes'),'own',titles.includes('E2E ogrenci'),'foreign',titles.includes('E2E admin'));
const ownId=createdRows.find((n)=>n.title==='E2E ogrenci')?.id;
const read=await ins(stu.token,'notification_reads',[{profile_id:stu.userId,notification_id:ownId}]);
log('markRead',read.status);
const reads=await rest(stu.token,`notification_reads?select=notification_id&notification_id=eq.${ownId}`);
log('readRows',reads.status,Array.isArray(reads.body)?reads.body.length:'n/a');
const cleanup=ids.length?await rest(admin.token,`notifications?id=in.(${ids.join(',')})`,{method:'DELETE'}):{status:'skip'};
log('cleanup',cleanup.status);
process.exit(0);
