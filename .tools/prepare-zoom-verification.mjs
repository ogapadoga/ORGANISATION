import{readFile,writeFile}from'node:fs/promises';
let source=(await readFile('.tools/verify-portrait-menu.mjs','utf8')).replaceAll('evidence/portrait-menu','evidence/zoom-limit').replaceAll('9576','9577');
const start=source.indexOf("  await page.getByRole('button',{name:'ALL'");const end=source.indexOf('  assert.deepEqual(report.errors');
source=source.slice(0,start)+`
  await page.getByRole('button',{name:'ALL',exact:true}).click();await page.getByRole('button',{name:'Reset view',exact:true}).click();
  const canvas=page.getByRole('main',{name:'Portrait canvas',exact:true});const scale=()=>canvas.getAttribute('data-zoom-scale').then(Number);const floor=44/72;
  const box=await canvas.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.keyboard.down('Control');await page.mouse.wheel(0,100000);await page.keyboard.up('Control');await expect.poll(scale).toBe(floor);report.checks.push('Repeated Ctrl+wheel zoom-out stops at the reference size 44');
  await page.keyboard.down('Control');await page.mouse.wheel(0,-700);await page.keyboard.up('Control');await expect.poll(scale).toBeGreaterThan(floor);report.checks.push('Zoom-in remains available');
  await page.getByRole('button',{name:'Zoom',exact:true}).click();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.mouse.move(box.x+2,box.y+box.height/2,{steps:12});await page.mouse.up();await expect.poll(scale).toBe(floor);report.checks.push('Dragging the Zoom tool left stops at the same floor');
  await page.getByRole('button',{name:'Reset view',exact:true}).click();assert.ok(await scale()>=floor);report.checks.push('Reset respects the minimum');
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.keyboard.down('Control');await page.mouse.wheel(0,100000);await page.keyboard.up('Control');await expect.poll(scale).toBe(floor);
  await page.screenshot({path:join(root,'evidence/zoom-limit/minimum-zoom.png')});
`+source.slice(end);
await writeFile('.tools/verify-zoom-limit.mjs',source);
