import { resolveGeneradorChannel } from "./src/lib/generador-vault";
(async () => {
  const r = await resolveGeneradorChannel("TYC-SPORTS");
  console.log(r?.manifestUri ?? "NULL");
  process.exit(0);
})().catch(()=>process.exit(1));
