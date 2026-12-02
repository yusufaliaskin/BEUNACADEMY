const URL='https://uyallpcykygkdcezpgym.supabase.co';
const KEY=process.env.BEUN_PUBLISHABLE;
async function login(e,p){const r=await fetch(`${URL}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({email:e,password:p})});const b=await r.json();return b.access_token;}
const s=await login('test@test.com','123456');
const a=await login('admin@admin.com','123456');
const call=async(t,fn,body)=>{const r=await fetch(`${URL}/rest/v1/rpc/${fn}`,{method:'POST',headers:{apikey:KEY,Authorization:`Bearer ${t}`,'Content-Type':'application/json'},body:JSON.stringify(body)});return `${r.status} ${(await r.text()).slice(0,140)}`;};
console.log('enroll_course_self(missing):', await call(s,'enroll_course_self',{p_course:'course-does-not-exist'}));
console.log('complete_lesson_self(missing):', await call(s,'complete_lesson_self',{p_lesson:'lesson-does-not-exist'}));
console.log('student_studio(denied):', await call(s,'api_studio_students',{}));
console.log('admin_studio:', await call(a,'api_studio_students',{}));
console.log('admin_completion(any):', await call(a,'api_course_completion',{p_course:'course-does-not-exist'}));
