// Bundles everything into one offline HTML file: docs/index.html
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';

const out = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false, legalComments: 'inline' });
const js = out.outputFiles[0].text.replaceAll('</script', '<\\/script');
const html = (await readFile('src/index.template.html', 'utf8')).replace('/*__BUNDLE__*/', () => js);
await writeFile('docs/index.html', html);
console.log(`docs/index.html ${(html.length / 1024).toFixed(0)} KB`);
