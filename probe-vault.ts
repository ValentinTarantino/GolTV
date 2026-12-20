import { resolveGeneradorChannel } from "./src/lib/generador-vault";
(async () => {
  for (const s of ["ESPN","DSPORTS","DSPORTS-2","ESPN-2"]) {
    const r = await resolveGeneradorChannel(s);
    console.log(s, "=>", r ? JSON.stringify({ m: r.manifestUri?.slice(0,90), iframe: r.iframeUrl, keys: Object.keys(r.clearKeys||{}) }) : "NULL");
  }
  process.exit(0);
})().catch((e)=>{console.log("ERR",e);process.exit(1)});
