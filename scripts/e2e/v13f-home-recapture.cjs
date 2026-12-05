#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PW_PATH || 'playwright');
const WEB = 'http://localhost:18082';
const OUT = path.join(__dirname, '..', '..', 'artifacts', 'frontend-visual-review', 'v13f');
const KEY = 'beun.theme.preference.v1';
const MASK = `(() => { const go = () => { const s=document.createElement('style'); s.textContent='[data-testid="profile-email"]{filter:blur(8px)!important}'; document.head?.appendChild(s); }; document.readyState==='loading'?document.addEventListener('DOMContentLoaded',go,{once:true}):go(); })();`;
async function boot(page){const i=page.locator('[data-testid="brand-intro"]');await i.waitFor({state:'visible',timeout:3000}).catch(()=>{});await i.waitFor({state:'detached',timeout:10000}).catch(()=>{});}
async function main(){
 const email=process.env.BEUN_QA_STUDENT_EMAIL, password=process.env.BEUN_QA_STUDENT_PASSWORD;
 const browser=await chromium.launch({headless:true});
 try{
  const ctx=await browser.newContext({viewport:{width:390,height:844},colorScheme:'light'});
  await ctx.addInitScript({content:MASK});
  await ctx.addInitScript(({key})=>localStorage.setItem(key,'light'),{key:KEY});
  const page=await ctx.newPage();
  await page.goto(`${WEB}/login`,{waitUntil:'domcontentloaded'}); await boot(page);
  const inputs=page.locator('input'); await inputs.nth(0).fill(email); await inputs.nth(1).fill(password);
  await page.getByRole('button',{name:/sign in|giriş yap/i}).first().click(); await page.waitForURL(/\/home/,{timeout:60000}); await boot(page);
  for(const theme of ['light','dark']){
   await page.goto(`${WEB}/settings/appearance`,{waitUntil:'domcontentloaded'}); await boot(page); await page.waitForTimeout(1500);
   await page.getByRole('tab',{name:theme==='light'?'Açık':'Koyu',exact:true}).first().click({timeout:15000}); await page.waitForTimeout(900);
   await page.goto(`${WEB}/home`,{waitUntil:'domcontentloaded'}); await boot(page); await page.waitForTimeout(3000);
   await page.screenshot({path:path.join(OUT,`home-${theme}.png`),mask:[page.locator('[data-testid="profile-email"]')]});
   console.log('home',theme);
   const fresh=await ctx.newPage();
   await fresh.route('**/rest/v1/**',async r=>{if(r.request().method()==='GET')await new Promise(x=>setTimeout(x,6000));await r.continue().catch(()=>{});});
   await fresh.goto(`${WEB}/home`,{waitUntil:'domcontentloaded'}); await boot(fresh);
   await fresh.locator('[data-testid="home-loading-skeleton"]').waitFor({state:'visible',timeout:15000}); await fresh.waitForTimeout(700);
   await fresh.screenshot({path:path.join(OUT,`home-skeleton-${theme}.png`)});
   console.log('skeleton',theme); await fresh.close();
  }
  await page.goto(`${WEB}/settings/appearance`,{waitUntil:'domcontentloaded'}); await boot(page); await page.waitForTimeout(1500);
  await page.getByRole('tab',{name:'Sistem',exact:true}).first().click().catch(()=>{}); await ctx.close();
 } finally { await browser.close(); }
}
main().catch(e=>{console.error('FATAL',String(e.message||e).split('\n')[0]);process.exit(1);});
