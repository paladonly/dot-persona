const esbuild=require('esbuild');
const fs=require('node:fs');
const {Resvg}=require('@resvg/resvg-js');
const svg=fs.readFileSync('static/mark.svg');
const sizes=[16,24,32,48,64,128,256];
const rasters=sizes.map(width=>new Resvg(svg,{fitTo:{mode:'width',value:width}}).render().asPng());
fs.writeFileSync('static/logo.png',rasters.at(-1));
const header=Buffer.alloc(6+16*sizes.length);
header.writeUInt16LE(1,2);header.writeUInt16LE(sizes.length,4);
let offset=header.length;
sizes.forEach((s,i)=>{
  const dir=6+i*16;
  header[dir]=header[dir+1]=s===256?0:s;
  header.writeUInt16LE(1,dir+4);header.writeUInt16LE(32,dir+6);
  header.writeUInt32LE(rasters[i].length,dir+8);header.writeUInt32LE(offset,dir+12);offset+=rasters[i].length;
});
fs.writeFileSync('static/icon.ico',Buffer.concat([header,...rasters]));
esbuild.buildSync({entryPoints:['ui/client.tsx','ui/capture.ts','ui/input.ts'],outdir:'static',bundle:true,
    minify:true, legalComments:'external', sourcemap:false, target:'chrome120', jsx:'automatic',
    loader:{'.woff2':'file'}, assetNames:'[name]-[hash]', define:{'process.env.NODE_ENV':'"production"'}});
