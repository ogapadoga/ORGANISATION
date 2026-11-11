import{readFile,writeFile}from'node:fs/promises';
let source=await readFile('.tools/finalize-viewer-delete.mjs','utf8');
source=source.replaceAll('evidence/viewer-delete','evidence/portrait-menu').replaceAll('0.3.1','0.3.2');
source=source.replace("const native=await read", "const prior=await read('evidence/delivery.json');\nconst native=await read");
source=source.replace(/const delivery=\{.*\};/,`const delivery={...prior,build,artifacts,preservation,portraitMenu:{native,frontend:{passed:frontend.numPassedTests,failed:frontend.numFailedTests},validation:['TypeScript','Prettier and ESLint','Full frontend regressions','Isolated native right-click menu, Tags dialog and Delete confirmation'],labels:['Link Folder','Delete','Tags']},previousDelivery:'evidence/portrait-menu/previous-delivery.json',productionValidation:'Updated executable and installer built; delivered source fingerprint checked. Menu verified in the disposable-storage native app. No live catalogue used.'};`);
await writeFile('.tools/finalize-portrait-menu.mjs',source);
