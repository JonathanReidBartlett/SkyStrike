// Bundles everything into one offline HTML file: docs/index.html
import { build } from 'esbuild';
import { readFile, writeFile } from 'node:fs/promises';

const out = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', write: false, legalComments: 'inline' });
const js = out.outputFiles[0].text.replaceAll('</script', '<\\/script');
// Fonts travel inside the page so it works offline. Both are under the SIL Open Font License.
const face = async (family, pkg, weight, style = 'normal') => {
  const data = await readFile(`node_modules/@fontsource/${pkg}/files/${pkg}-latin-${weight}-${style}.woff2`);
  return `  @font-face { font-family: '${family}'; font-weight: ${weight}; font-style: ${style}; font-display: block; src: url(data:font/woff2;base64,${data.toString('base64')}) format('woff2'); }`;
};
const fonts = (await Promise.all([
  face('Saira Stencil One', 'saira-stencil-one', 400),
  face('Barlow Semi Condensed', 'barlow-semi-condensed', 500),
  face('Barlow Semi Condensed', 'barlow-semi-condensed', 700),
  face('Barlow Semi Condensed', 'barlow-semi-condensed', 800),
  face('Barlow Semi Condensed', 'barlow-semi-condensed', 800, 'italic'),
])).join('\n');
const html = (await readFile('src/index.template.html', 'utf8')).replace('/*__FONTS__*/', () => `/* Saira Stencil One and Barlow Semi Condensed: SIL Open Font License 1.1 */\n${fonts}`).replace('/*__BUNDLE__*/', () => js);
await writeFile('docs/index.html', html);
console.log(`docs/index.html ${(html.length / 1024).toFixed(0)} KB`);
