"""Pixel regression for the production room lighting shader. Run Vite and install Playwright first."""
import argparse
from playwright.sync_api import sync_playwright

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('--base-url', default='http://localhost:1420')
p.add_argument('--chromium')
args = p.parse_args()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=args.chromium, args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page = browser.new_page()
    errors = []
    page.on('console', lambda msg: errors.append(msg.text) if msg.type == 'error' else None)
    page.route('**/backdrop-pixel-test.html', lambda r: r.fulfill(content_type='text/html', body='<title>Room lighting test</title>'))
    page.goto(args.base_url.rstrip('/') + '/backdrop-pixel-test.html')
    result = page.evaluate("""async () => {
      const T = await import('/node_modules/three/build/three.module.js');
      const {attachBackdropLighting} = await import('/src/windows/room/backdropLighting.ts');
      const renderer = new T.WebGLRenderer({antialias:false, preserveDrawingBuffer:true});
      renderer.setSize(256, 192); const gl = renderer.getContext();
      const scene = new T.Scene(), room = new T.Group(); scene.add(room);
      const camera = new T.OrthographicCamera(-4/3,4/3,1,-1,.1,10); camera.position.z=4;
      const sphere = new T.Mesh(new T.SphereGeometry(.95,128,64),new T.MeshLambertMaterial({color:'white'}));
      const key = new T.DirectionalLight('white',1.8); key.position.set(1,0,1);
      room.add(sphere); scene.add(key,new T.AmbientLight('white',.12));
      const scan = () => {
        renderer.render(scene,camera);
        const row = new Uint8Array(150*4);
        gl.readPixels(53,96,150,1,gl.RGBA,gl.UNSIGNED_BYTE,row);
        return Array.from(row.filter((_,i)=>i%4===0));
      };
      const baseline=scan(); const ctrl=attachBackdropLighting(room), cel=scan();
      key.position.x=-1; const mirror=scan(); key.position.x=1; ctrl.enabled.value=false;
      const original=scan(); ctrl.detach(); sphere.material.dispose(); sphere.geometry.dispose(); renderer.dispose();
      return {originalLevels:new Set(original).size,celLevels:new Set(cel).size,
        originalRestored:original.every((v,i)=>v===baseline[i]),
        leftToRight:cel[130]-cel[20],rightToLeft:mirror[20]-mirror[130]};
    }""")
    browser.close()
print(result, flush=True)
assert not errors, errors
assert result['originalRestored'] and result['originalLevels'] > 45, result
assert 2 <= result['celLevels'] < result['originalLevels'] / 2, result
assert min(result['leftToRight'], result['rightToLeft']) > 35, result
