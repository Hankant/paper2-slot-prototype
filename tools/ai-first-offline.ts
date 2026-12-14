/** Standalone, memory-only preview. No collection entry, server or personal records. */
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const dir = resolve(process.argv[2] ?? 'artifacts/qa');
const bundle = await build({
  entryPoints: ['src/bootstrap-immersive.ts'],
  bundle: true,
  alias: { '@contracts': resolve('src/contracts') },
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  write: false,
  outdir: dir,
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
});
const js = bundle.outputFiles.find((f) => f.path.endsWith('.js'));
const css = bundle.outputFiles.find((f) => f.path.endsWith('.css'));
if (!js || !css) throw new Error('Missing bundled JS or CSS');
await mkdir(dir, { recursive: true });
for (const [order, title] of [
  ['ai-first', 'AI先建议'],
  ['self-first', '个人先选'],
] as const) {
  const html = [
    '<!doctype html><html lang="zh-CN" data-order="' + order + '"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">',
    '<title>Paper 2 · ' + title + ' · 八轮离线预览</title><style>',
    css.text,
    '</style></head>',
    '<body><div id="paper2-immersive-root"></div><script>',
    js.text.replace(/<\/script/gi, '<\\/script'),
    '</script></body></html>',
  ].join('\n');
  const path = resolve(dir, 'Paper2_' + title + '_8轮离线预览.html');
  await writeFile(path, html, 'utf8');
  process.stdout.write('Wrote ' + path + '\n');
}
