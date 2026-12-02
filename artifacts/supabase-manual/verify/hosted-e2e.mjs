const URL='https://uyallpcykygkdcezpgym.supabase.co';
const KEY=process.env.BEUN_PUBLISHABLE;
const stamp=Date.now();
const log=(m)=>console.log(m);
async function login(e,p){const r=await fetch(`${URL}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({email:e,password:p})});const b=await r.json().catch(()=>({}));return {status:r.status,token:b.access_token,userId:b.user?.id};}
const H=(t)=>({apikey:KEY,Authorization:`Bearer ${t}`,'Content-Type':'application/json'});
async function rest(t,path,init={}){const r=await fetch(`${URL}/rest/v1/${path}`,{...init,headers:{...H(t),...(init.headers||{})}});const txt=await r.text();let body=null;try{body=txt?JSON.parse(txt):null}catch{body=txt.slice(0,200)}return {status:r.status,body};}
const rpc=(t,fn,args)=>rest(t,`rpc/${fn}`,{method:'POST',body:JSON.stringify(args)});

const admin=await login('admin@admin.com','123456');
const student=await login('test@test.com','123456');
log(`logins admin=${admin.status} student=${student.status}`);
if(!admin.token||!student.token) process.exit(1);

const prof=await rest(admin.token,'profiles?select=id,role&role=eq.admin');
log(`admin_role_rows=${prof.status} ${JSON.stringify(prof.body?.length)}`);
const st=await rest(admin.token,'rpc/api_studio_students',{method:'POST',body:'{}'});
log(`studio_students=${st.status} count=${Array.isArray(st.body)?st.body.length:JSON.stringify(st.body).slice(0,80)}`);

const catId=`cat-qsmoke-${stamp}`, courseId=`course-qsmoke-${stamp}`, modId=`mod-qsmoke-${stamp}`, lessonId=`lesson-qsmoke-${stamp}`, blockId=`blk-qsmoke-${stamp}`;
const ins=(t,rows)=>rest(admin.token,t,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(rows)});
log(`cat=${(await ins('categories',[{id:catId,slug:`qsmoke-${stamp}`,name:'QSmoke'}])).status}`);
log(`course=${(await ins('courses',[{id:courseId,slug:`qsmoke-${stamp}`,category_id:catId,title:'QSmoke Kursu',description:'Otomatik hosted doğrulama kursu (geçici).',difficulty:'beginner',language:'tr',estimated_minutes:10,published:false}])).status}`);
log(`module=${(await ins('course_modules',[{id:modId,course_id:courseId,name:'QSmoke Modül',position:1}])).status}`);
log(`lesson=${(await ins('lessons',[{id:lessonId,module_id:modId,title:'QSmoke Ders',type:'reading',estimated_minutes:5,position:1,preview:true}])).status}`);
log(`block=${(await ins('lesson_blocks',[{id:blockId,lesson_id:lessonId,type:'markdown',position:1,payload_json:{text:'Hosted smoke içerik.'}}])).status}`);
const pub=await rpc(admin.token,'api_publish_course',{p_course:courseId});
log(`publish=${pub.status} ${JSON.stringify(pub.body).slice(0,120)}`);

const guest=await rest(KEY,`v_course_catalog?select=id,title&id=eq.${courseId}`);
log(`guest_catalog_rows=${guest.status}/${Array.isArray(guest.body)?guest.body.length:'n/a'}`);
const studentCat=await rest(student.token,`v_course_catalog?select=id,title&id=eq.${courseId}`);
log(`student_catalog_rows=${studentCat.status}/${Array.isArray(studentCat.body)?studentCat.body.length:'n/a'}`);

const en=await rpc(student.token,'enroll_course_self',{p_course:courseId});
log(`enroll_shared=${en.status} ${JSON.stringify(en.body).slice(0,120)}`);
const mine=await rest(student.token,`enrollments?select=id,course_id&course_id=eq.${courseId}`);
log(`my_enrollment_rows=${mine.status}/${Array.isArray(mine.body)?mine.body.length:'n/a'}`);
const comp1=await rpc(student.token,'api_course_completion',{p_course:courseId});
log(`completion_before=${comp1.status} ${JSON.stringify(comp1.body).slice(0,200)}`);

const done=await rpc(student.token,'complete_lesson_self',{p_lesson:lessonId});
log(`lesson_complete=${done.status} ${JSON.stringify(done.body).slice(0,120)}`);
const lp=await rest(student.token,`lesson_progress?select=lesson_id,status&lesson_id=eq.${lessonId}`);
log(`lesson_progress_rows=${lp.status}/${Array.isArray(lp.body)?lp.body.length:'n/a'} ${JSON.stringify(lp.body).slice(0,100)}`);
const comp2=await rpc(student.token,'api_course_completion',{p_course:courseId});
log(`completion_after=${comp2.status} ${JSON.stringify(comp2.body).slice(0,200)}`);

const practice=await rpc(student.token,'api_practice_start',{p_quiz:'quiz-missing',p_source_attempt:'00000000-0000-0000-0000-000000000000',p_client_attempt:`p-${stamp}`});
log(`practice_precondition=${practice.status} ${JSON.stringify(practice.body).slice(0,110)}`);
const finalIntro=await rpc(student.token,'api_final_intro',{p_course:courseId});
log(`final_intro=${finalIntro.status} ${JSON.stringify(finalIntro.body).slice(0,110)}`);

// Cleanup: test rows only (created this run). Course cascade removes module/lesson/block/enrollment/progress.
const delCourse=await rest(admin.token,`courses?id=eq.${courseId}`,{method:'DELETE'});
const delCat=await rest(admin.token,`categories?id=eq.${catId}`,{method:'DELETE'});
log(`cleanup=${delCourse.status}/${delCat.status}`);
const gone=await rest(admin.token,`courses?select=id&id=eq.${courseId}`);
log(`cleanup_verify_rows=${gone.status}/${Array.isArray(gone.body)?gone.body.length:'n/a'}`);
process.exit(0);
