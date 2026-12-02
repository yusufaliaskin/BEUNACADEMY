const URL='https://uyallpcykygkdcezpgym.supabase.co';
const KEY=process.env.BEUN_PUBLISHABLE;
async function login(e,p){const r=await fetch(`${URL}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({email:e,password:p})});const b=await r.json().catch(()=>({}));return {status:r.status,token:b.access_token};}
const health=await fetch(`${URL}/auth/v1/health`,{headers:{apikey:KEY}});
const admin=await login('admin@admin.com','123456');
const H={apikey:KEY,Authorization:`Bearer ${admin.token}`};
console.log(`auth_health=${health.status} admin_login=${admin.status} admin_token=${Boolean(admin.token)}`);
const tables=['profiles','user_settings','categories','courses','course_modules','lessons','lesson_blocks','lesson_assets','quizzes','questions','answer_options','enrollments','lesson_progress','course_progress','quiz_attempts','quiz_answers','quiz_receipts','course_revisions','publication_receipts','audit_logs','notifications','notification_reads','announcements','course_bookmarks','learning_activity','course_finals','final_questions','final_answer_options','final_attempts','final_answers','practice_attempts','practice_answers','mini_projects','mini_project_progress','learning_paths','learning_path_courses','content_reports','media_assets','operation_idempotency'];
for(const t of tables){
  const r=await fetch(`${URL}/rest/v1/${t}?select=*&limit=1`,{headers:{...H,Prefer:'count=exact'}});
  const count=r.headers.get('content-range')?.split('/')?.[1] ?? '?';
  console.log(`${String(r.status).padEnd(3)} ${t.padEnd(22)} rows~${count}`);
}
const bucket=await fetch(`${URL}/storage/v1/bucket`,{headers:H});
console.log('storage_buckets',bucket.status,await bucket.text());
