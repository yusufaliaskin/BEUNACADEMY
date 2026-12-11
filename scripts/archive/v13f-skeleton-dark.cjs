const path=require('node:path');
const {chromium}=require('C:/Users/yusuf/Desktop/BEUN Academy Web/node_modules/playwright');
const WEB='http://localhost:18082';
const OUT=path.join(__dirname,'..','..','artifacts','frontend-visual-review','v13f');
async function boot(p){const i=p.locator('[data-testid="brand-intro"]');await i.waitFor({state:'visible',timeout:3000}).catch(()=>{});await i.waitFor({state:'detached',timeout:10000}).catch(()=>{});}
(async()=>{
 const b=await chromium.launch({headless:true});
 const c=await b.newContext({viewport:{width:390,height:844},colorScheme:'dark'});
 await c.addInitScript(()=>localStorage.setItem('beun.theme.preference.v1','dark'));
 const p=await c.newPage();
 await p.goto(WEB+'/login',{waitUntil:'domcontentloaded'}); await boot(p);
 const i=p.locator('input'); await i.nth(0).fill(process.env.BEUN_QA_STUDENT_EMAIL); await i.nth(1).fill(process.env.BEUN_QA_STUDENT_PASSWORD);
 await p.getByRole('button',{name:/sign in|giriş yap/i}).first().click(); await p.waitForURL(/\/home/,{timeout:60000}); await boot(p); await p.waitForTimeout(2500);
 const fresh=await c.newPage();
 await fresh.route('**/rest/v1/**',async r=>{if(r.request().method()==='GET')await new Promise(x=>setTimeout(x,7000));await r.continue().catch(()=>{});});
 await fresh.goto(WEB+'/home',{waitUntil:'domcontentloaded'}); await boot(fresh);
 await fresh.locator('[data-testid="home-loading-skeleton"]').waitFor({state:'visible',timeout:15000}); await fresh.waitForTimeout(900);
 await fresh.screenshot({path:path.join(OUT,'home-skeleton-dark.png')});
 console.log('dark skeleton captured'); await c.close(); await b.close();
})().catch(e=>{console.error('FATAL',String(e.message||e).split('\n')[0]);process.exit(1);});
