const base='https://goltv.stream';
const abs=(u,b)=>{try{return new URL(u,b||base).toString()}catch{return u}};
const stats={};
async function probePlaylist(chUrl){
  let u=base+chUrl,segs=[];
  for(let d=0;d<4;d++){
    const r=await fetch(u,{cache:'no-store',signal:AbortSignal.timeout(25000)});
    const x=await r.text();
    const L=x.split('\n').map(l=>l.trim()).filter(Boolean);
    if(L.some(l=>l.startsWith('#EXT-X-STREAM-INF'))){u=abs(L.find(l=>l.startsWith('http')||l.startsWith('/api/')),base);continue}
    segs=L.filter(l=>l.startsWith('http')||l.startsWith('/')).map(s=>abs(s));break;
  }
  return segs;
}
const t0=Date.now();
while(Date.now()-t0<240000){
  for(const [mid,p] of [['447810172','8'],['278574425','6'],['1572015956','6'],['44113377','3'],['44113377','2']]){
    try{
      const j=await (await fetch(`${base}/api/matches/${mid}?player=${p}`,{cache:'no-store'})).json();
      for(const ch of (j.match?.channels??[]).slice(0,2)){
        const segs=await probePlaylist(ch.url);
        for(const s of segs.filter(x=>x.includes('/api/hls/seg')).slice(0,6)){
          const t=Date.now();
          try{
            const r=await fetch(s,{cache:'no-store',signal:AbortSignal.timeout(30000)});
            const b=await r.arrayBuffer();
            const k=r.status;
            stats[k]=(stats[k]||0)+1;
            if(k!==200)console.log(new Date().toISOString().slice(11,19),'SEG',k,(b.byteLength/1024)|0+'KB',(Date.now()-t)+'ms',s.slice(60,140));
          }catch(e){stats.ERR=(stats.ERR||0)+1;console.log('ERR',e.message)}
        }
      }
    }catch(e){}
  }
  await new Promise(r=>setTimeout(r,8000));
}
console.log('STATS',JSON.stringify(stats));
