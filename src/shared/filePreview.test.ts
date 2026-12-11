import {describe,expect,it} from 'vitest';
import {fileKind,pageCursor,readDescriptor} from './filePreview';
describe('file preview contract',()=>{
  it.each([
    ['x.html','text/html','html'],['doc.md','text/plain','markdown'],['list.csv','text/csv','text'],
    ['draw.png','image/png','image'],['draw.gif','image/gif','download'],['a.pdf','application/pdf','pdf'],
    ['model.glb','model/gltf-binary','model'],['app.jsx','text/plain','text'],
    ['scene.gltf','application/octet-stream','model'],['oops.exe','application/octet-stream','download'],
    ['fake.html','application/zip','download'],['x.md','application/markdown','markdown'],['feature.log','','text'],['feature.ini','','text'],['index.html','application/octet-stream','html']
  ])('legacy %s / %s → %s',(filename,mime,kind)=>expect(fileKind({filename,mime})).toBe(kind));
  it('uses versioned permission to downgrade; does not guess newer versions',()=>{
    for(const preview_v1 of [42,'html',{version:1,kind:'download'},{version:2,kind:'html'},{version:1,kind:'future'}])
      expect(fileKind({filename:'doc.html',preview_v1})).toBe('download');
    expect(readDescriptor({version:1,kind:'html'})).toEqual({version:1,kind:'html'});
  });
  it('server and older per-code-point cursors count emoji once',()=>{
    expect(pageCursor(4,'\u{1F431}ab',7)).toBe(7);expect(pageCursor(4,'\u{1F431}ab')).toBe(7);
    expect(()=>pageCursor(4,'\u{1F431}ab',8)).toThrow();expect(()=>pageCursor(4,'',4)).toThrow();
  });
});
