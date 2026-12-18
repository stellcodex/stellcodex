const { chromium, devices } = require('playwright-core');
const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto');
const path = require('node:path');
const base = 'http://127.0.0.1:3110';
const out = path.resolve(process.env.VISUAL_QA_OUT || 'visual-qa-evidence');
fs.mkdirSync(out,{recursive:true});
const fixture = path.resolve(__dirname, '../../backend/tests/fixtures/stellcodex-test-plate-40x30x10-dia10.step');
const viewports=[
 ['320-portrait',{...devices['iPhone SE'],viewport:{width:320,height:640}}],
 ['android-portrait',{...devices['Pixel 7']}],
 ['android-landscape',{...devices['Pixel 7 landscape']}],
 ['tablet',{...devices['iPad (gen 7)']}],
 ['desktop',{viewport:{width:1366,height:768}}]
];
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.VISUAL_QA_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
 try{
 for(const [name,options] of viewports){
 const ctx=await browser.newContext(options), page=await ctx.newPage();
 page.setDefaultTimeout(17000);
 const check=async(tag)=>{
   await page.screenshot({path:out+'/'+name+'-'+tag+'.png',animations:'disabled'});
   const dims=await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth]);
   assert.ok(dims[0]<=dims[1]+1,name+' '+tag+' horizontal overflow '+dims);
 };
 await page.goto(base+'/sign-in',{timeout:60000});
 await page.getByRole('button',{name:'Continue with Google'}).waitFor();
 await check('entry');
 await page.getByRole('link',{name:'Admin sign-in'}).click();
 await page.getByRole('heading',{name:'Admin sign-in'}).waitFor();
 await check('admin-entry');
 if(name==='320-portrait'){
  assert.equal((await page.request.post('http://127.0.0.1:3091/__qa/google?status=off')).ok(),true);
  await page.reload();
  await page.getByRole('button',{name:'Google unavailable'}).waitFor();
  await check('google-unavailable');
  assert.equal((await page.request.post('http://127.0.0.1:3091/__qa/google?status=on')).ok(),true);
 }
 await ctx.addCookies([{name:'stellcodex_session',value:'member',url:base}]);
 await page.goto(base+'/dashboard');
 await page.getByRole('button',{name:'Choose file'}).waitFor();
 await check('dashboard');
 const bottom=page.getByRole('navigation',{name:'Mobile workspace navigation'});
 const mobile=await bottom.isVisible();
 if(mobile){
   await bottom.getByRole('button',{name:'More'}).click();
   await page.getByRole('dialog',{name:'Workspace menu'}).waitFor();
   assert.equal(await page.getByRole('dialog').getByRole('link',{name:'Admin'}).count(),0);
   await page.keyboard.press('Escape');
   await page.getByRole('dialog').waitFor({state:'hidden'});
 }
 await page.goto(base+'/admin');
 await page.getByText('Admin access denied').waitFor();
 await page.goto(base+'/dashboard');
 const modelResponse=page.waitForResponse(r=>r.url().endsWith('/test-fixture.glb') && r.ok(),{timeout:30000});
 const [picker]=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name:'Choose file'}).click()]);
 await picker.setFiles(fixture);
 await page.waitForURL('**/files/scx_visual/viewer',{timeout:45000});
 const zoom=page.getByRole('button',{name:'Zoom in'}),section=page.getByRole('button',{name:'Section',exact:true}),canvas=page.locator('canvas').first();
 await canvas.waitFor();
 await modelResponse;
 await page.getByText('Loading model...', {exact:true}).waitFor({state:'hidden',timeout:10000});
 await page.waitForTimeout(500);
 const hash=async()=>crypto.createHash('sha256').update(await canvas.screenshot()).digest('hex');
 await check('viewer');
 const before=await hash();
 await zoom.click();
 await page.waitForTimeout(250);
 const after=await hash();
 assert.notEqual(after,before,'Zoom should alter model pixels');
 await section.click();
 await page.getByRole('slider',{name:'Section position'}).fill('25');
 await page.getByLabel('Section axis').selectOption('x');
 await page.waitForTimeout(250);
 assert.notEqual(await hash(),after,'Section should alter model pixels');
 assert.ok(await zoom.evaluate(el=>{ const box=el.getBoundingClientRect(); return document.elementFromPoint(box.x + box.width/2, box.y + box.height/2)?.closest('button') === el; }), name + ' toolbar should stay reachable');
 await check('section');
 if(await page.getByRole('button',{name:'Assembly',exact:true}).isVisible()){
  await page.getByRole('button',{name:'Assembly',exact:true}).click();
  assert.equal(await page.locator('#viewer-assembly').isVisible(),true);
 }
 await ctx.addCookies([{name:'stellcodex_session',value:'admin',url:base}]);
 await page.goto(base+'/dashboard');
 if(mobile){
  await bottom.getByRole('button',{name:'More'}).click();
  await page.getByRole('dialog').getByRole('link',{name:'Admin'}).click();
  await page.waitForURL('**/admin');
 }else{
  await page.getByRole('navigation',{name:'Workspace navigation',exact:true}).getByRole('link',{name:'Admin'}).click();
  await page.waitForURL('**/admin');
 }
 await check('admin');
 if(name==='320-portrait'||name==='desktop'){
  await page.goto(base+'/admin/users');
  await page.getByRole('button',{name:'Suspend access'}).click();
  await check('admin-confirm');
  await page.getByRole('button',{name:'Confirm',exact:true}).click();
  await page.getByText('Member access suspended.').waitFor();
  await page.getByRole('button',{name:'Restore access'}).click();
  await page.getByRole('button',{name:'Confirm',exact:true}).click();
  await page.getByText('Member access restored.').waitFor();
  const result=await page.request.get(base+'/api/v1/admin/audit');
  assert.deepEqual((await result.json()).items.slice(-2).map(x=>x.event_type),['admin.user.suspend','admin.user.unsuspend']);
 }
 await ctx.close();
 console.log('PASS '+name);
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
