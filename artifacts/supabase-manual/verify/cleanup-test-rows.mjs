const URL='https://uyallpcykygkdcezpgym.supabase.co';
const KEY=process.env.BEUN_PUBLISHABLE;
async function login(e,p){const r=await fetch(`${URL}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify({email:e,password:p})});return (await r.json()).access_token;}
const t=await login('admin@admin.com','123456');
const r=await fetch(`${URL}/rest/v1/content_reports?message=eq.Deep%20E2E%20raporu.`,{method:'DELETE',headers:{apikey:KEY,Authorization:`Bearer ${t}`}});
console.log('cleanup_reports',r.status);
