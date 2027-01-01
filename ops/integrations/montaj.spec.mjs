import path from 'node:path';
import {test,expect} from '@playwright/test';
test.use({baseURL:'http://127.0.0.1:18763'});
test('Stell STEP samples and visible layers',async ({page})=>{
  await page.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin!=='http://127.0.0.1:18763'||!['/index.html','/view.js','/1000.json','/5000.json','/10000.json'].includes(u.pathname))return route.abort();
    return route.fulfill({path:path.resolve('../../frontend/public/montaj',u.pathname.slice(1))});
  });
  await page.goto('/index.html');
  for(const [name,z] of [['1.000',25],['5.000',145],['10.000',295]]){
    await page.getByRole('button',{name:name+' parça',exact:true}).click();
    await expect(page.locator('#status')).toHaveText(name+' parça görünür · Tam ölçü 598 × 438 × '+z+' mm');
    expect(await page.locator('canvas').evaluate(c=>{
      const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      return pixels.some((a,i)=>i%4===3 && a>0);
    })).toBe(true);
  }
  await page.getByRole('slider').press('Home');
  await expect(page.locator('#count')).toHaveText('1 / 10');
  await page.getByRole('button',{name:'Üstten'}).click();
  await page.getByRole('slider').press('End');
  await expect(page.locator('#count')).toHaveText('10 / 10');
});
