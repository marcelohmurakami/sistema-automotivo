import { readFile, mkdir, writeFile } from "node:fs/promises";
await mkdir("tmp/funcoes", { recursive: true });
const ical = (await readFile('supabase/functions/calendario-externo/ical.mjs','utf8')).replace(/^export /gm,'');
const calendarioExterno=(await readFile('supabase/functions/calendario-externo/index.ts','utf8')).replace(/^import \{gerarIcal\} from '\.\/ical\.mjs';\r?\n/m,'');
await writeFile('tmp/funcoes/calendario-externo.ts',`${ical}\n${calendarioExterno}`);
const provedorTrajeto = (
  await readFile("supabase/functions/planejar-trajeto/provedor.mjs", "utf8")
).replace(/^export /gm, "");
const funcaoTrajeto = (
  await readFile("supabase/functions/planejar-trajeto/index.ts", "utf8")
).replace(
  /^import \{ planejarTrajeto, validarPedido \} from "\.\/provedor\.mjs";\r?\n/m,
  "",
);
await writeFile(
  "tmp/funcoes/planejar-trajeto.ts",
  `${provedorTrajeto}\n${funcaoTrajeto}`,
);
console.log("Preparado: tmp/funcoes/planejar-trajeto.ts");
const grupos = [
  ["cobranca", ["cobranca-oficina", "webhook-cobranca"]],
  ["pix", ["pix-os", "webhook-pix"]],
];
for (const [modulo, nomes] of grupos) {
  const shared = (
    await readFile(`supabase/functions/_shared/${modulo}.mjs`, "utf8")
  ).replace(/^export /gm, "");
  for (const nome of nomes) {
    const original = await readFile(`supabase/functions/${nome}/index.ts`, "utf8");
    const exp = new RegExp(
      `^import\\s*\\{[^}]*\\}\\s*from\\s*["']\\.\\.\\/_shared\\/${modulo}\\.mjs["'];\\r?\\n`,
      "gm",
    );
    const semImport = original.replace(exp, "");
    if (semImport === original)
      throw new Error(`Import compartilhado não identificado em ${nome}`);
    await writeFile(`tmp/funcoes/${nome}.ts`, `${shared}\n${semImport}`);
    console.log(`Preparado: tmp/funcoes/${nome}.ts`);
  }
}
