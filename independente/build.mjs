import {mkdir,copyFile} from 'node:fs/promises';
await mkdir('public',{recursive:true});
await copyFile('ui.html','public/ui.html');
await copyFile('logo-3zx.png','public/logo-3zx.png');
