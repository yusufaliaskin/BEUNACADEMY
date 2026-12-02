const URL='https://uyallpcykygkdcezpgym.supabase.co';
const KEY=process.env.BEUN_PUBLISHABLE;
const S=Date.now();
const log=(...a)=>console.log(...a);
async function login(e,p){const r=await fetch(`${URL}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({email:e,password:p})});const b=await r.json().catch(()=>({}));return{token:b.access_token,userId:b.user?.id};}
const H=t=>({apikey:KEY,Authorization:`Bearer ${t}`,'Content-Type':'application/json'});
async function rest(t,path,init={}){const r=await fetch(`${URL}/rest/v1/${path}`,{...init,headers:{...H(t),...(init.headers||{})}});const x=await r.text();let b=null;try{b=x?JSON.parse(x):null}catch{b=x.slice(0,150)}return{status:r.status,body:b};}
const rpc=(t,fn,args)=>rest(t,`rpc/${fn}`,{method:'POST',body:JSON.stringify(args)});
const ins=(t,table,rows)=>rest(t,table,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(rows)});
const del=(t,table,q)=>rest(t,`${table}?${q}`,{method:'DELETE'});

const admin=await login('admin@admin.com','123456');
const stu=await login('test@test.com','123456');
log('logins',Boolean(admin.token),Boolean(stu.token));

const cat=`cat-mn${S}`, course=`course-mn${S}`, mod=`mod-mn${S}`, les=`lesson-mn${S}`;
log('setup',(await ins(admin.token,'categories',[{id:cat,slug:`mn${S}`,name:'MN'}])).status,
 (await ins(admin.token,'courses',[{id:course,slug:`mn${S}`,category_id:cat,title:'MN Kurs',description:'Materyal/bildirim dogrulama kursu (gecici).',published:false}])).status,
 (await ins(admin.token,'course_modules',[{id:mod,course_id:course,name:'M',position:1}])).status,
 (await ins(admin.token,'lessons',[{id:les,module_id:mod,title:'L',type:'reading',position:1,preview:false}])).status);
log('blocks',(await ins(admin.token,'lesson_blocks',[
 {id:`blk-md-${S}`,lesson_id:les,type:'markdown',position:1,payload_json:{text:'Materyal testi'}},
 {id:`blk-res-${S}`,lesson_id:les,type:'resource',position:2,payload_json:{title:'Kaynak',url:'https://example.org/kaynak',description:'Test materyali'}},
 {id:`blk-yt-${S}`,lesson_id:les,type:'youtube',position:3,payload_json:{url:'https://www.youtube.com/watch?v=dQw4w9WgXcQ'}},
])).status);
log('publish',(await rpc(admin.token,'api_publish_course',{p_course:course})).status);
log('enroll',(await rpc(stu.token,'enroll_course_self',{p_course:course})).status);

const blocks=await rest(stu.token,`lesson_blocks?select=id,type,payload_json&lesson_id=eq.${les}&order=position.asc`);
log('student_blocks',blocks.status,Array.isArray(blocks.body)?blocks.body.map((b)=>b.type).join(','):'n/a');
const anonBlocks=await rest(KEY,`lesson_blocks?select=id&lesson_id=eq.${les}`);
log('anon_blocks',anonBlocks.status,Array.isArray(anonBlocks.body)?anonBlocks.body.length:JSON.stringify(anonBlocks.body).slice(0,60));

// Notifications: all + targeted; foreign targeted must be invisible
const notifAll=`11111111-0000-0000-0000-${String(S).slice(-12)}`;
const notifStu=`22222222-0000-0000-0000-${String(S).slice(-12)}`;
const notifAdmin=`33333333-0000-0000-0000-${String(S).slice(-12)}`;
log('notifInsert',(await ins(admin.token,'notifications',[
 {id:notifAll,audience:'all',type:'system',title:'Duyuru herkes',body:'x'},
 {id:notifStu,audience:'user',user_id:stu.userId,type:'system',title:'Ogrenciye ozel',body:'y'},
 {id:notifAdmin,audience:'user',user_id:admin.userId,type:'system',title:'Admin ozel',body:'z'},
])).status);
const vis=await rest(stu.token,'notifications?select=id,title,audience&order=created_at.desc&limit=10');
const titles=(Array.isArray(vis.body)?vis.body:[]).map((n)=>n.title);
log('student_notifications',vis.status,'count',titles.length,'hasAll',titles.includes('Duyuru herkes'),'hasOwn',titles.includes('Ogrenciye ozel'),'hasForeign',titles.includes('Admin ozel'));
log('markRead',(await ins(stu.token,'notification_reads',[{profile_id:stu.userId,notification_id:notifStu}])).status);
const reads=await rest(stu.token,`notification_reads?select=notification_id&notification_id=eq.${notifStu}`);
log('readRows',reads.status,Array.isArray(reads.body)?reads.body.length:'n/a');

// Announcements
const ann=await ins(admin.token,'announcements',[{title:'Duyuru testi',body:'Duyuru icerigi'}]);
log('announcementInsert',ann.status);
const annRead=await rest(stu.token,'announcements?select=id,title&limit=5');
log('student_announcements',annRead.status,Array.isArray(annRead.body)?annRead.body.length:'n/a');

// cleanup (test rows only)
log('cleanupAnn',(await del(admin.token,'announcements',`title=eq.Duyuru testi`)).status);
log('cleanupNotif',(await del(admin.token,'notifications',`id=in.(${notifAll},${notifStu},${notifAdmin})`)).status);
log('cleanupCourse',(await del(admin.token,'courses',`id=eq.${course}`)).status);
log('cleanupCat',(await del(admin.token,'categories',`id=eq.${cat}`)).status);
process.exit(0);
