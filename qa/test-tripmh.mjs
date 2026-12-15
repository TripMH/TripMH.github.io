import assert from 'node:assert/strict';
import {readFile, mkdir} from 'node:fs/promises';
import http from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium, devices} from 'playwright-core';
import {initializeTestEnvironment,assertSucceeds,assertFails} from '@firebase/rules-unit-testing';
import {collection,doc,getDoc,getDocs,setDoc,serverTimestamp,deleteDoc} from 'firebase/firestore';

const root = fileURLToPath(new URL('../',import.meta.url));
const artifact = process.env.PIXELS_DIR || '/tmp/tripmh-pixels';
await mkdir(artifact,{recursive:true});
const projectId='demo-tripmh';
const authUrl='http://127.0.0.1:19099';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:18080','Run via the demo emulators');
const env=await initializeTestEnvironment({projectId,firestore:{host:'127.0.0.1',port:18080,rules:await readFile(root+'firestore.rules','utf8')}});
const aws=env.authenticatedContext('rule-alice').firestore();
const bws=env.authenticatedContext('rule-bob').firestore();
const admin=env.authenticatedContext('rule-admin',{tripmhSiteAdmin:true}).firestore();
const guest=env.unauthenticatedContext().firestore();
const sample={revision:1,format:'json-v1',payload:'{}',savedAt:serverTimestamp()};
const backup=db=>doc(db,'tripMhBackupsV1','rule-alice');
const site=db=>doc(db,'tripMhSitesV1','rule-alice');
await env.withSecurityRulesDisabled(async context=>{
  await setDoc(doc(context.firestore(),'tripMhUsers','rule-alice'),{data:{itinerary:[]}});
  await setDoc(doc(context.firestore(),'tripMhGlobal','cms'),{brandName:'Demo legacy'});
});
await assertSucceeds(setDoc(backup(aws),sample));
await assertSucceeds(getDoc(backup(aws)));
await assertFails(getDoc(backup(bws)));
await assertFails(getDoc(backup(admin)));
await assertFails(getDoc(backup(guest)));
await assertFails(getDocs(collection(aws,'tripMhBackupsV1')));
await assertFails(setDoc(backup(admin),{...sample,revision:2}));
await assertFails(setDoc(backup(aws),{...sample,revision:1}));
await assertFails(setDoc(backup(aws),{...sample,revision:2,unapproved:true}));
await assertSucceeds(setDoc(backup(aws),{...sample,revision:2}));
await assertFails(deleteDoc(backup(aws)));
await assertSucceeds(setDoc(site(aws),{revision:1,design:'{}',savedAt:serverTimestamp()}));
await assertFails(getDoc(site(guest)));
await assertFails(getDoc(site(bws)));
await assertSucceeds(getDoc(site(admin)));
await assertSucceeds(setDoc(site(admin),{revision:2,design:'{}',savedAt:serverTimestamp()}));
await assertFails(getDocs(collection(admin,'tripMhSitesV1')));
await assertFails(setDoc(site(bws),{revision:3,design:'{}',savedAt:serverTimestamp()}));
await assertSucceeds(getDoc(doc(aws,'tripMhUsers','rule-alice')));
await assertFails(getDoc(doc(admin,'tripMhUsers','rule-alice')));
await assertFails(setDoc(doc(aws,'tripMhUsers','rule-alice'),{data:{itinerary:[]}}));
await assertFails(getDoc(doc(guest,'tripMhGlobal','cms')));
await assertSucceeds(getDoc(doc(admin,'tripMhGlobal','cms')));
console.log('PASS Firestore: 22 assertions on UID ownership, role separation, revisions and legacy migration');

const signup=async (email)=>{
  const res=await fetch(`${authUrl}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password:'demo-test-1234',returnSecureToken:true})});
  assert.ok(res.ok,await res.clone().text());return res.json();
};
const alice=await signup('alice@example.test');
const bob=await signup('bob@example.test');
const manager=await signup('manager@example.test');
const roleSet=await fetch(`${authUrl}/identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer owner'},body:JSON.stringify({localId:manager.localId,customAttributes:JSON.stringify({tripmhSiteAdmin:true})})});
assert.ok(roleSet.ok,await roleSet.clone().text());
await env.withSecurityRulesDisabled(async context=>{
  await setDoc(doc(context.firestore(),'tripMhUsers',bob.localId),{data:{itinerary:[],checklist:[{id:'legacy-1',type:'task',title:'Legacy owner checklist',category:'בדיקה',description:'Dummy'}]}});
});
const files=Object.fromEntries(await Promise.all(['index.html','sw.js','manifest.json','tripmh-firebase-v1.js','icon-192x192.png','icon-512x512.png'].map(async name=>[name,await readFile(root+name)])));
const config=`window.TRIPMH_FIREBASE_CONFIG = ${JSON.stringify({apiKey:'demo',authDomain:'localhost',projectId})};`;
const hook=`sdk.connectAuthEmulator(fb.auth, '${authUrl}', {disableWarnings:true}); sdk.connectFirestoreEmulator(fb.db, '127.0.0.1',18080); window.demoSignIn = (email) => sdk.signInWithEmailAndPassword(fb.auth,email,'demo-test-1234');`;
const original=files['index.html'].toString();
assert.ok(original.includes('sdk.onAuthStateChanged(fb.auth,activateAccount);'));
const server=http.createServer((r,s)=>{
  const url=new URL(r.url,'http://127.0.0.1');
  const local=url.pathname.startsWith('/local/');
  const name=url.pathname.split('/').at(-1)||'index.html';
  s.setHeader('cache-control','no-store');
  if(name==='index.html'){s.setHeader('content-type','text/html');return s.end(local?original:original.replace('sdk.onAuthStateChanged(fb.auth,activateAccount);',hook+'sdk.onAuthStateChanged(fb.auth,activateAccount);'));}
  if(name==='cloud-config.js'){s.setHeader('content-type','text/javascript');return s.end(local?'window.TRIPMH_FIREBASE_CONFIG=null;':config);}
  if(!files[name]) {s.statusCode=404;return s.end('Not found');}
  s.setHeader('content-type',name.endsWith('.js')?'text/javascript':name.endsWith('.png')?'image/png':'application/json');s.end(files[name]);
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
const bad=[];
const addPage=async (options={})=>{
  const context=await browser.newContext({acceptDownloads:true, reducedMotion:'reduce', ...options});
  const page=await context.newPage();
  page.on('pageerror',e=>bad.push(String(e)));
  page.on('dialog',dialog=>dialog.accept());
  return [context,page];
};
const seed=(count=84)=>({itinerary:[],options:[],tips:[],dictionary:[],checklist:Array.from({length:count},(_,i)=>({id:`fixture-${i}`,title:`פריט בדיקה ${i+1}`,category:'ציוד לנסיעה',description:`ציוד לדוגמה ${i+1} לטיול`,type:'task'}))});
async function openAccount(p){
  const modal=p.locator('#modal-admin');
  if(await modal.isVisible()) return;
  await p.locator('#btn-cms-admin').click();
  if(await p.locator('#cms-quick-menu').isVisible()) await p.locator('#btn-cms-open-account').click();
  await modal.waitFor();
}
async function checkText(p,selector,re){await p.waitForFunction(({selector,s})=>new RegExp(s).test(document.querySelector(selector)?.textContent||''),{selector,s:re.source});}
async function login(p,email){await p.waitForFunction(()=>typeof window.demoSignIn==='function');await p.evaluate(email=>window.demoSignIn(email),email);await checkText(p,'#admin-auth-status',new RegExp(email.replace('.','\\.')));}
async function offlineReady(p){await p.evaluate(()=>navigator.serviceWorker.ready);await p.waitForFunction(()=>!!navigator.serviceWorker.controller);}
async function travelSnapshot(p){return p.evaluate(()=>tripSnapshot());}
async function edit(p,title){
  await p.locator('.tab-btn[data-tab="checklist"]').click();
  await p.evaluate(()=>openAdd('checklist'));
  await p.locator('#ef-title').fill(title);
  await p.locator('#edit-save').click();
}
async function closeAccount(p){if(await p.locator('#modal-admin').isVisible()) await p.locator('#btn-admin-close').click();}
try {
  for (const [name,options] of [['mobile-390',{...devices['iPhone 13'],deviceScaleFactor:1}],['mobile-320',{viewport:{width:320,height:640},isMobile:true,hasTouch:true}],['desktop',{viewport:{width:1366,height:900}}]]) {
    const [ctx,p]=await addPage(options);
    await p.addInitScript(data=>{if(!localStorage.getItem('tripmh_data_v50')){localStorage.setItem('tripmh_data_v50',JSON.stringify(data));localStorage.setItem('tripmh_tab_v50','"checklist"');localStorage.setItem('tripmh_groups_v50',JSON.stringify(['checklist_ציוד לנסיעה']));}},seed());
    await p.goto(`${origin}/local/`);
    await checkText(p,'#panel-checklist',/פריט בדיקה 84/);
    await p.screenshot({path:`${artifact}/${name}-top.png`});
    assert.ok(await p.evaluate(()=>document.scrollingElement.scrollWidth<=innerWidth));
    await p.locator('#fab-scroll-bottom').click();
    await p.waitForFunction(()=>document.scrollingElement.scrollHeight-innerHeight-scrollY<4);
    await p.screenshot({path:`${artifact}/${name}-bottom.png`});
    assert.ok(await p.locator('#site-footer').isInViewport?.()??await p.locator('#site-footer').evaluate(x=>x.getBoundingClientRect().bottom<=innerHeight+2 && x.getBoundingClientRect().top>=0));
    await p.locator('#fab-scroll-top').click();
    await p.waitForFunction(()=>scrollY<4);
    await offlineReady(p);
    await ctx.setOffline(true);await p.reload();
    await checkText(p,'#panel-checklist',/פריט בדיקה 84/);
    await edit(p,'פריט חדש ללא רשת');
    await p.reload();await checkText(p,'#panel-checklist',/פריט חדש ללא רשת/);
    if(name==='mobile-390') {
      await p.locator('#file-csv').setInputFiles({name:'Checklist_demo.csv',mimeType:'text/csv',buffer:Buffer.from('משימה,תיאור,קטגוריה\nפריט CSV לבדיקה,נתוני דוגמה,ציוד לנסיעה')});
      await checkText(p,'#panel-checklist',/פריט CSV לבדיקה/);
    }
    await ctx.close();
    console.log(`PASS ${name}: top/bottom, footer, no horizontal overflow, offline reload and edit persistence`);
  }
  const [ac,a]=await addPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await a.goto(`${origin}/cloud/`);
  await a.evaluate(data=>{for(const i of data.checklist) i.description += ' ציוד לבדיקה'.repeat(24);localStorage.setItem('tripmh_data_v50',JSON.stringify(data));},seed(70));
  await a.reload(); await offlineReady(a);
  assert.equal((await travelSnapshot(a)).data.checklist.length,70);
  await login(a,'alice@example.test');
  assert.equal((await travelSnapshot(a)).data.checklist.length,0);
  await openAccount(a);
  await a.screenshot({path:`${artifact}/mobile-cloud-before-claim.png`});
  assert.ok(await a.locator('#tripmh-claim').isVisible());
  await a.locator('#tripmh-claim').click();
  assert.equal((await travelSnapshot(a)).data.checklist.length,70);
  await a.locator('#btn-admin-sync-now').click();
  await checkText(a,'#tripmh-backup-status',/הגיבוי נשמר בענן/);
  const b1=await getDoc(doc(env.authenticatedContext(alice.localId).firestore(),'tripMhBackupsV1',alice.localId));
  assert.equal(b1.data().revision,1);
  assert.equal(b1.data().format,'gzip-base64-v1');
  await a.screenshot({path:`${artifact}/mobile-cloud-saved.png`});
  await closeAccount(a);
  await ac.setOffline(true);
  await edit(a,'Alice pending offline');
  await a.reload();
  await checkText(a,'#admin-auth-status',/alice@example/);
  assert.ok((await travelSnapshot(a)).data.checklist.some(i=>i.title==='Alice pending offline'));
  await ac.setOffline(false);
  await openAccount(a); await checkText(a,'#tripmh-backup-status',/הגיבוי נשמר בענן/);
  const [a2c,a2]=await addPage();
  await a2.goto(`${origin}/cloud/`);await login(a2,'alice@example.test');
  await openAccount(a2);await a2.locator('#tripmh-restore').click();
  await checkText(a2,'#tripmh-backup-status',/שוחזר/);
  assert.ok((await travelSnapshot(a2)).data.checklist.some(i=>i.title==='Alice pending offline'));
  await a2.locator('#btn-admin-sync-now').click();await checkText(a2,'#tripmh-backup-status',/נשמר בענן/);
  await closeAccount(a2);await edit(a2,'Second device kept');
  await openAccount(a2);await checkText(a2,'#tripmh-backup-status',/נשמר בענן/);
  await closeAccount(a);await edit(a,'First device conflict');
  await openAccount(a);await checkText(a,'#tripmh-backup-status',/ממתין לבחירה/);
  assert.ok((await travelSnapshot(a)).data.checklist.some(i=>i.title==='First device conflict'));
  await a.waitForFunction(()=>!document.querySelector("#toast-container .toast-msg"));
  await a.screenshot({path:`${artifact}/mobile-cloud-conflict.png`});
  await a.locator('#tripmh-restore').click();await checkText(a,'#tripmh-backup-status',/שוחזר/);
  const beforeDownload=a.waitForEvent('download');await a.locator('#tripmh-recovery').click();
  const recovery=JSON.parse(await readFile(await (await beforeDownload).path(),'utf8'));
  assert.ok(recovery.data.checklist.some(x=>x.title==='First device conflict'));
  assert.ok((await travelSnapshot(a)).data.checklist.some(i=>i.title==='Second device kept'));
  // Reproduce a second conflict and explicitly choose the local copy.
  await a2.locator('#btn-admin-sync-now').click();await checkText(a2,'#tripmh-backup-status',/נשמר בענן/);
  await closeAccount(a);await edit(a,'Explicit local winner');
  await openAccount(a);await checkText(a,'#tripmh-backup-status',/ממתין לבחירה/);
  await a.locator('#tripmh-resolve').click();await checkText(a,'#tripmh-backup-status',/נשמר בענן/);
  await a.locator('#btn-admin-logout').click();await checkText(a,'#admin-auth-status',/מצב מקומי/);
  assert.equal((await travelSnapshot(a)).data.checklist.length,70);
  await login(a,'bob@example.test');assert.equal((await travelSnapshot(a)).data.checklist.length,0);
  assert.ok(!(await getDoc(doc(env.authenticatedContext(bob.localId).firestore(),'tripMhBackupsV1',bob.localId))).exists());
  await openAccount(a);await a.locator('#tripmh-legacy').click();await checkText(a,'#tripmh-backup-status',/הגיבוי הישן הועתק/);
  assert.equal((await travelSnapshot(a)).data.checklist[0].title,'Legacy owner checklist');
  await closeAccount(a);
  await a.locator('#btn-cms-admin').click();await a.locator('#btn-cms-quick-firebase').click();
  assert.equal(await a.locator('#st-site-target').isVisible(),false);
  await a.locator('#st-site-load').click();await checkText(a,'#st-site-status',/אין גרסת ענן/);
  await a.locator('#st-site-area').fill(JSON.stringify({brandName:'Bob private demo'}));
  await a.locator('#st-site-publish').click();await checkText(a,'#st-site-status',/גרסה 1/);
  await a.reload();await checkText(a,'#app-logo .logo-title',/Bob private demo/);
  const [mc,m]=await addPage();await m.goto(`${origin}/cloud/`);await login(m,'manager@example.test');
  await checkText(m,'#admin-auth-status',/מנהל עיצוב האתר/);
  await m.locator('#btn-cms-admin').click();await m.locator('#btn-cms-quick-firebase').click();
  await m.locator('#st-site-target').fill(bob.localId);
  await m.locator('#st-site-load').click();await checkText(m,'#st-site-status',/גרסת ענן 1/);
  await m.locator('#st-site-area').fill(JSON.stringify({brandName:'Bob admin-updated demo',customCode:{js:'console.log(1)'},theme:{customCss:'body{color:red}'}}));
  await m.locator('#st-site-publish').click();await checkText(m,'#st-site-status',/גרסה 2/);
  await a.reload();await checkText(a,'#app-logo .logo-title',/Bob admin-updated demo/);
  const rawSite=(await getDoc(doc(env.authenticatedContext(bob.localId).firestore(),'tripMhSitesV1',bob.localId))).data().design;
  assert.ok(!rawSite.includes('customCode') && !rawSite.includes('customCss'));
  assert.ok((await travelSnapshot(m)).data.checklist.length===0);
  const secondTab=await ac.newPage(); secondTab.on('pageerror',e=>bad.push(String(e)));
  await secondTab.goto(`${origin}/cloud/`);await checkText(secondTab,'#admin-auth-status',/bob@example/);
  await edit(a,'First tab saved');
  await openAccount(secondTab);await checkText(secondTab,'#tripmh-backup-status',/לשונית אחרת/);
  assert.equal(await secondTab.locator('#btn-admin-sync-now').isDisabled(),true);
  await closeAccount(secondTab);await edit(secondTab,'Old tab unsaved');
  const secondTabTrip = await travelSnapshot(secondTab);
  assert.ok(secondTabTrip.data.checklist.some(i=>i.title==='Old tab unsaved'));
  await secondTab.reload();await checkText(secondTab,'#admin-auth-status',/bob@example/);
  assert.ok((await travelSnapshot(secondTab)).data.checklist.some(i=>i.title==='First tab saved'));
  assert.ok(!(await travelSnapshot(secondTab)).data.checklist.some(i=>i.title==='Old tab unsaved'));
  await mc.close(); await a2c.close(); await ac.close();
  console.log('PASS browser: gzip round trip, same-profile two-tab protection, explicit named claim, opt-in, offline auth/workspace and retry, same-UID restore, revision conflict, recovery download, explicit replace, account switching, owner-only legacy restore, site editing and admin scope');
  assert.deepEqual(bad,[]);
} finally {await browser.close();await new Promise(r=>server.close(r));await env.cleanup();}
