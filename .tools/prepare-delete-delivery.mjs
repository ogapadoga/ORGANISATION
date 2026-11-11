import{readFile,writeFile}from'node:fs/promises';
let source=await readFile('.tools/finalize-image-viewer.mjs','utf8');
source=source.replaceAll('evidence/image-viewer','evidence/viewer-delete').replaceAll('0.3.0','0.3.1').replace('passed:137','passed:140');
source=source.replace("const frontend=await read", "const viewerRegression=await read('evidence/image-viewer/native-verification.json');assert.equal(viewerRegression.status,'PASS');\nconst frontend=await read");
source=source.replace('imageViewer:{native,frontend:','imageViewer:{native,viewerRegression,frontend:');
source=source.replace("explorer:'Portable Open with registration supplied; Windows Always selection requires a one-time user choice. UI helper launch unavailable in this session.'", "explorer:'Existing portable Explorer registration still targets the same executable; this upgrade does not change Windows default-app choices.'");
source=source.replace("'Native JPG/PNG/WebP asset decoding and native fullscreen'","'Native JPG/PNG/WebP asset decoding and native fullscreen','Confirmed Recycle Bin deletion and exact hash-verified restoration','Cancellation, changed-file rejection, protected media and last-image navigation'");
source=source.replace('Installer hook changes quoting only.','Deletion and restoration were tested with disposable images; no live catalogue storage was opened for verification.');
await writeFile('.tools/finalize-viewer-delete.mjs',source);
