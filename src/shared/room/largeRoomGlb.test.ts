import { describe, expect, it, vi, afterEach } from 'vitest';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Mesh } from 'three';
import { loadLocalRoomGlb } from './largeRoomGlb';

const MiB = 1024 * 1024;
function triangle(x: number, paddedBytes: number, external = false) {
  const position = new Float32Array([x,0,0, x+1,0,0, x,1,0]);
  const bin = new Uint8Array(Math.max(position.byteLength, paddedBytes));
  bin.set(new Uint8Array(position.buffer));
  const json = JSON.stringify({ asset: {version:'2.0'}, scenes:[{nodes:[0]}], nodes:[{mesh:0}],
    meshes:[{primitives:[{attributes:{POSITION:0}}]}],
    buffers:[{byteLength:bin.length}], bufferViews:[{buffer:0,byteLength:position.byteLength}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[x,0,0],max:[x+1,1,0]}],
    ...(external ? {images:[{uri:'unused.png'}]} : {}),
  });
  const encoder = new TextEncoder();
  const str = encoder.encode(json.padEnd(Math.ceil(json.length / 4)*4));
  const header = Uint32Array.of(0x46546c67, 2, 28 + str.length + bin.length, str.length, 0x4e4f534a);
  return new Blob([header, str, Uint32Array.of(bin.length, 0x004e4942), bin]);
}
const xOf = (scene: {children: unknown[]}) => (scene.children[0] as Mesh).geometry.getAttribute('position').getX(0);

afterEach(() => vi.unstubAllGlobals());
describe('3D call local GLB loading', () => {
  it('decodes concurrent large character/scene on one loader, without reading either whole blob', async () => {
    const a = triangle(3,16*MiB), b = triangle(18,16*MiB);
    const wholeReads = [vi.spyOn(a,'arrayBuffer'), vi.spyOn(b,'arrayBuffer')];
    const fetched = vi.fn((url: string) => ({ ok:true, headers: new Headers(), blob: async () => url.endsWith('a.glb') ? a : b }));
    vi.stubGlobal('fetch',fetched);
    const loader = new GLTFLoader();
    const [first,second] = await Promise.all(['a.glb','b.glb'].map(url=>loadLocalRoomGlb(loader,url)));
    expect([xOf(first.scene),xOf(second.scene)]).toEqual([3,18]);
    // Even a later extension requesting the entire BIN must see its own parser's BIN.
    expect(new Float32Array(await first.parser.getDependency('buffer',0))[0]).toBe(3);
    expect(new Float32Array(await second.parser.getDependency('buffer',0))[0]).toBe(18);
    expect(wholeReads.map(s=>s.mock.calls.length)).toEqual([0,0]);
    expect(fetched).toHaveBeenCalledTimes(2);
    // A normal parse after both loads must have no per-file plugin.
    const ordinary = await loader.parseAsync(await triangle(32,36).arrayBuffer(), '');
    expect(xOf(ordinary.scene)).toBe(32);
    expect(ordinary.parser.plugins).not.toHaveProperty('PresenceKitLocalGlbViews');
  });
  it('uses stock parse for a small file and reports progress from a single request', async () => {
    const blob = triangle(4,36);
    const fetchMock = vi.fn(() => new Response(blob, {headers:{'Content-Length':String(blob.size)}}));
    vi.stubGlobal('fetch',fetchMock);
    vi.stubGlobal('ProgressEvent', class { constructor(_type:string, props: object) { Object.assign(this,props); } });
    const progress = vi.fn();
    const {scene,parser} = await loadLocalRoomGlb(new GLTFLoader(),'small.glb',progress);
    expect(xOf(scene)).toBe(4);
    expect(parser.plugins).not.toHaveProperty('PresenceKitLocalGlbViews');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(progress).toHaveBeenLastCalledWith(expect.objectContaining({loaded:blob.size,total:blob.size,lengthComputable:true}));
  });
  it('keeps the normal loader for externally referenced or atypical GLBs', async () => {
    const blob = triangle(6,16*MiB,true);
    vi.stubGlobal('fetch',vi.fn(()=>({ok:true,headers:new Headers(),blob: async()=>blob})));
    const {parser,scene} = await loadLocalRoomGlb(new GLTFLoader(),'external.glb');
    expect(xOf(scene)).toBe(6);
    expect(parser.plugins).not.toHaveProperty('PresenceKitLocalGlbViews');
  });
});
