// The stock GLB loader slices a second full-size BIN ArrayBuffer on the JS thread,
// then slices each bufferView again. Keep large local files in browser Blob storage:
// ordinary glTF accessors, images, skins and animations still go through GLTFLoader.
import { LoaderUtils } from 'three';
import type { GLTFLoader, GLTFParser, GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

const LARGE_GLB = 16 * 1024 * 1024;
const GLTF = 0x46546c67, JSON_CHUNK = 0x4e4f534a, BIN = 0x004e4942;

async function parseRoomBlob(loader: GLTFLoader, blob: Blob, path: string): Promise<GLTF> {
  const stock = async () => loader.parseAsync(await blob.arrayBuffer(), path);
  if (blob.size < LARGE_GLB) return stock();

  const header = new DataView(await blob.slice(0, 20).arrayBuffer());
  if (header.getUint32(0, true) !== GLTF || header.getUint32(4, true) !== 2 ||
      header.getUint32(8, true) !== blob.size || header.getUint32(16, true) !== JSON_CHUNK) return stock();
  const jsonEnd = 20 + header.getUint32(12, true);
  if (jsonEnd + 8 > blob.size) return stock(); // valid JSON-only GLBs have no embedded BIN
  const binHeader = new DataView(await blob.slice(jsonEnd, jsonEnd + 8).arrayBuffer());
  const binStart = jsonEnd + 8, binLength = binHeader.getUint32(0, true);
  if (binHeader.getUint32(4, true) !== BIN || binStart + binLength !== blob.size) return stock();

  // Leave unusual JSON-heavy containers and references to separate files entirely
  // to the standard loader. The optimized path is for self-contained binary models.
  if (jsonEnd - 20 > 2 * 1024 * 1024) return stock();
  const jsonText = await blob.slice(20, jsonEnd).text();
  const manifest = JSON.parse(jsonText);
  if (manifest.buffers?.length !== 1 || manifest.buffers[0].uri !== undefined ||
      manifest.images?.some((image: { uri?: string }) => image.uri !== undefined)) return stock();
  const binary = blob.slice(binStart);
  const plugin = (parser: GLTFParser) => {
    // Extensions such as meshopt can request a whole buffer directly. Only pay for
    // that copy on demand, and keep external buffers/extension decoders untouched.
    const originalLoadBuffer = parser.loadBuffer.bind(parser);
    const embedded = (index: number) => index === 0 && parser.json.buffers?.[index]?.uri === undefined;
    parser.loadBuffer = index => embedded(index) ? binary.arrayBuffer() : originalLoadBuffer(index);
    return {
      name: 'PresenceKitLocalGlbViews',
      loadBufferView(index: number) {
        const view = parser.json.bufferViews[index];
        if (!embedded(view.buffer)) return null;
        const start = view.byteOffset ?? 0, length = view.byteLength;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 ||
            length < 0 || start + length > binary.size) throw new Error('Invalid GLB buffer view range');
        return binary.slice(start, start + length).arrayBuffer();
      },
    };
  };
  // parseAsync constructs the parser and registers all plugins synchronously.
  // Never leave a per-file Blob captured on a loader reused for scene + character.
  loader.register(plugin);
  try { return loader.parseAsync(jsonText, path); }
  finally { loader.unregister(plugin); }
}

/** Local URL resolved by Tauri's existing path/size guard; no new file permissions. */
export async function loadLocalRoomGlb(loader: GLTFLoader, url: string,
  onProgress?: (event: ProgressEvent) => void): Promise<GLTF> {
  const { manager } = loader;
  manager.itemStart(url);
  try {
    const response = await fetch(manager.resolveURL(url), {
      headers: loader.requestHeader,
      credentials: loader.withCredentials ? 'include' : 'same-origin',
      signal: manager.abortController.signal,
    });
    if (!response.ok && response.status !== 0) throw new Error('Room asset request failed: ' + response.status);
    // Existing callers can still request byte-level progress. With no observer
    // (normal room/pet use), let the browser consume the body natively.
    let body = response;
    if (onProgress && response.body) {
      const total = Number(response.headers.get('X-File-Size') || response.headers.get('Content-Length')) || 0;
      let loaded = 0;
      body = new Response(response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          loaded += chunk.byteLength;
          onProgress(new ProgressEvent('progress', { lengthComputable: total > 0, loaded, total }));
          controller.enqueue(chunk);
        },
      })));
    }
    const base = loader.resourcePath || LoaderUtils.extractUrlBase(url);
    const size = Number(response.headers.get('Content-Length'));
    if (size > 0 && size < LARGE_GLB) return await loader.parseAsync(await body.arrayBuffer(), base);
    return await parseRoomBlob(loader, await body.blob(), base);
  } catch (error) {
    manager.itemError(url);
    throw error;
  } finally {
    manager.itemEnd(url);
  }
}
