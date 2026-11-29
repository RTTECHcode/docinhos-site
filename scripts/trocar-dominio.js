// v8 R7: troca o domínio público em todos os arquivos que o escrevem fixo (canonical, og:url, og:image, JSON-LD,
// sitemap, robots, api/_lib/site.js). Uso: node scripts/trocar-dominio.js <dominio-antigo> <dominio-novo> [--aplicar]
// Sem --aplicar só lista o que mudaria. Exemplo: node scripts/trocar-dominio.js docinhosdagigioz.com.br novo.com.br --aplicar
// Depois: conferir `git diff`, ajustar SITE_URL no ambiente (se definido) e reenviar o sitemap no Search Console.
const fs = require('node:fs');
const path = require('node:path');
const [antigo, novo] = process.argv.slice(2);
const aplicar = process.argv.includes('--aplicar');
if (!antigo || !novo || antigo.startsWith('--') || novo.startsWith('--') || /[\/\s:]/.test(antigo + novo)) {
  console.error('Uso: node scripts/trocar-dominio.js <dominio-antigo> <dominio-novo> [--aplicar] (só o host, sem https://)'); process.exit(1);
}
const ROOT = path.resolve(__dirname, '..');
const EXT = /\.(html|txt|xml|js|webmanifest|json)$/;
function* walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '.git') continue;
    const f = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(f); else if (EXT.test(e.name)) yield f;
  }
}
let total = 0;
for (const base of ['public', 'api/_lib/site.js']) {
  const p = path.join(ROOT, base);
  const files = fs.statSync(p).isDirectory() ? [...walk(p)] : [p];
  for (const f of files) {
    const txt = fs.readFileSync(f, 'utf8');
    const n = txt.split(antigo).length - 1;
    if (!n) continue;
    total += n;
    console.log(`${n}x ${path.relative(ROOT, f)}`);
    if (aplicar) fs.writeFileSync(f, txt.split(antigo).join(novo));
  }
}
console.log(aplicar ? `${total} troca(s) feita(s).` : `${total} ocorrência(s). Use --aplicar para trocar.`);
