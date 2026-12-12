import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {copyFile, mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../browser-sidecar/.preview-runtime/space');
const source = path.dirname(require.resolve('three'));
await mkdir(out, {recursive: true});
for (const [format, name] of [['esm', 'three.mjs'], ['iife', 'three-global.js']]) {
  await build({entryPoints: [path.join(source, 'three.module.js')], outfile: path.join(out, name),
    bundle: true, platform: 'browser', minify: true, format, ...(format === 'iife' ? {globalName: 'THREE'} : {})});
}
await copyFile(path.resolve(source, '../LICENSE'), path.join(out, 'three-LICENSE'));
