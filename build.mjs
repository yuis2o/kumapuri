import fs from 'node:fs';
const files={};
// Ship only assets used by the interface. User artwork lives outside this bundle.
const assets=['camera.svg','pink-bear.webp','wordmark.svg','heart.svg','sparkle.svg',
  'star.svg','neon-heart.svg','neon-sparkle.svg',
  ...[32,64,192,512].map(size=>'kumapuri-tiara-'+size+'.png')];
for(const path of ['index.html','style.css','brushes.js','adjust.js','app.js','library.js','photo-worker.js','apple-touch-icon.png','kumapuri.webmanifest',...assets.map(file=>'assets/'+file)]){
 const type={js:'text/javascript',css:'text/css',html:'text/html',svg:'image/svg+xml',webp:'image/webp',png:'image/png',webmanifest:'application/manifest+json'}[path.split('.').pop()];
 if(type)files['/'+path]=[type,fs.readFileSync('public/'+path).toString('base64')];
}
fs.mkdirSync('dist/server',{recursive:true});
fs.writeFileSync('dist/server/index.js',fs.readFileSync('worker.mjs')+'\nconst files='+JSON.stringify(files)+';');
// A standalone source checkout does not need a hosting project or credentials.
if(fs.existsSync('.openai/hosting.json')){
  fs.mkdirSync('dist/.openai',{recursive:true});
  fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json');
}
