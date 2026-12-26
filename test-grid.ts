import { findGridStreams } from "./src/lib/grid-source";
(async () => {
  const ch = await findGridStreams("Las Vegas Raiders", "Denver Broncos");
  console.log(`Raiders vs Broncos: ${ch.length} canales`);
  ch.forEach(c => console.log("   -", c.name));
  process.exit(0);
})();
