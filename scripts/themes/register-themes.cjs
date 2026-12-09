// Añade los temas nuevos a src/data/profileThemes.ts (web) y C:/adelia/src/data/profileThemes.ts (app)
const fs=require('fs'),path=require('path');const sharp=require(path.resolve('node_modules/sharp'));
const meta=require(path.resolve('scripts/themes/theme-meta.json'));
(async()=>{
 const ready=Object.keys(meta).filter(id=>['corner','feature','divider','scene'].every(p=>fs.existsSync(`public/themes/${id}/${p}.webp`)));
 for(const [file,app] of [['src/data/profileThemes.ts',false],['C:/adelia/src/data/profileThemes.ts',true]]){
  let s=fs.readFileSync(file,'utf8');const nl=s.includes('\r\n')?'\r\n':'\n';
  let add='';
  for(const id of ready){
   if(s.includes(`id: '${id}',`))continue;
   const [name,p]=meta[id];
   const art=[];
   for(const part of ['corner','feature','divider','scene']){
    const f=`/themes/${id}/${part}.webp`;
    if(app){const m=await sharp('public'+f).metadata();art.push(`      ${part}: art('${f}', ${m.width}, ${m.height}),`)}else art.push(`      ${part}: '${f}',`);
   }
   add+=[`  {`,`    id: '${id}',`,`    name: '${name}',`,`    frames: ['${id}'],`,`    palette: {`,...Object.entries(p).map(([k,v])=>`      ${k}: '${v}',`),`    },`,`    art: {`,...art,`    },`,`  },`].join(nl)+nl;
  }
  const marker=nl+']'+nl+nl+'export function profileThemeForFrame';
  if(!s.includes(marker))throw new Error('marker '+file);
  s=s.replace(marker,nl+add.replace(new RegExp(nl+'$'),'')+nl+']'+nl+nl+'export function profileThemeForFrame');
  fs.writeFileSync(file,s);console.log(file,'añadidos',ready.filter(()=>1).length);
 }
})();
