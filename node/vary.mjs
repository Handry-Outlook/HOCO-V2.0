import fs from 'fs'; import * as N from './nowcast-core.js?v=88'; import * as TU from './nowcast-tune.js?v=4'; import * as VA from './nowcast-vary.js?v=1';
const mk = Object.values(N).find(f=>typeof f==='function' && /region, fine/.test(f.toString().slice(0,80))) || N.makeGrid; const J=JSON.parse(fs.readFileSync('data/nowcast/tune.json'));
const G = mk('England',1,{l:12,r:12,t:12,b:12}); console.log('grid',G.NR,G.NC,G.KM.toFixed(2));
const lg=p=>Math.log(p/(1-p)), F=(f)=>{const o=new Float32Array(G.n);for(let r=0;r<G.NR;r++)for(let c=0;c<G.NC;c++)o[r*G.NC+c]=f(G.lat(r),G.lon(c),r,c);return o;};
const bump=(la,lo,a,o,s)=>Math.exp(-((la-a)**2*111**2+((lo-o)*66)**2)/(2*s*s));
const T=Date.parse('2026-06-26T13:00Z')/1000, mot={u:new Float32Array(G.n).fill(1),v:new Float32Array(G.n).fill(-1)};
function scene(name,{li0,liN,hcN,p,storm,day=1}){ const li=F((la,lo)=>li0+(liN-li0)*bump(la,lo,53.8,-2,130)), H=F((la,lo)=>.005+hcN*bump(la,lo,53.8,-2,130)), P=F((la,lo)=>.003+p*bump(la,lo,53.8,-2,130)), z=F((la,lo)=>storm?55*bump(la,lo,53.8,-2,12):0), fl=F((la,lo)=>storm&&bump(la,lo,53.8,-2,8)>.5?1:0), top=F(()=>70), ctx={z,top,top2:F(()=>70),li,fl,t:T,H:[H,H,H],P:[P,P,P],mot,high:null,was:storm?z:F(()=>0),tops:[top,top,top,top,top],day};
 const base=TU.correction(G,ctx,J,'all'), P3=[0,1,2].map(h=>Float32Array.from(P,(v,k)=>1/(1+Math.exp(-(lg(v)+base[h][k]))))); let t0=performance.now(); const v=VA.make(G,ctx,J,'all',P3), M=[]; for(let i=1;i<=19;i++)M.push(v(i)); const ms=performance.now()-t0;
 const pts={middle:[53.8,-2],Liverpool:[53.4,-3],edge:[52.6,-1.2],south:[51,-1.5]}; console.log('\n'+name,'time',ms.toFixed(0),'ms; versions with a first cell somewhere:',M.filter(m=>m.cell).length);
 for(const [n,[a,o]] of Object.entries(pts)){const k=G.cell(a,o); for(const h of [0,2]){const x=M.map(m=>100*m.P3[h][k]).sort((a,b)=>a-b),mean=x.reduce((s,q)=>s+q,0)/19; console.log(n.padEnd(10),'h'+(h+1),'main',(100*P3[h][k]).toFixed(1),'mean',mean.toFixed(1),'| min',x[0].toFixed(1),'q25',x[4].toFixed(1),'med',x[9].toFixed(1),'q75',x[14].toFixed(1),'max',x[18].toFixed(1), 'cells here',M.filter(m=>m.cell?.[k]).length);}}}
scene('explosive, nothing yet',{li0:0,liN:-9,hcN:.16,p:.02});
scene('explosive, low Hourcast',{li0:0,liN:-9,hcN:.03,p:.01});
scene('moderate',{li0:1,liN:-3,hcN:.12,p:.08});
scene('storm in the middle',{li0:0,liN:-9,hcN:.16,p:.2,storm:1});
scene('stable quiet',{li0:5,liN:3,hcN:.005,p:.002});
scene('explosive at night',{li0:0,liN:-9,hcN:.16,p:.02,day:0});
const k1=G.cell(53.8,-2); for(const kind of[0,3]){let s=0,s2=0,n=0,cc=0;for(let z=1;z<=200;z++){const f=VA.field(G,z,kind,kind===3?260:350);s+=f[k1];s2+=f[k1]**2;cc+=f[k1]*f[k1+20];n++;}console.log('field kind',kind,'mean',(s/n).toFixed(2),'sd',Math.sqrt(s2/n).toFixed(2),'corr at 100 km',(cc/s2).toFixed(2));}
