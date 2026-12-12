import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { resolveBackdropLighting, DEFAULT_CEL } from '../../shared/room/celConfig';
import { attachBackdropLighting } from './backdropLighting';

describe('3D call room lighting', () => {
  it('applies to virgin and existing 3D rooms unless original is explicitly chosen', () => {
    expect(resolveBackdropLighting({})).toBe('cel');
    expect(resolveBackdropLighting({ toon: { ...DEFAULT_CEL, mode: 'original' } })).toBe('original');
    expect(resolveBackdropLighting({ backdropLighting: 'cel', toon: { ...DEFAULT_CEL, mode: 'original' } })).toBe('cel');
    expect(resolveBackdropLighting({ backdropLighting: 'original', toon: DEFAULT_CEL })).toBe('original');
  });

  it('patches lit room slots on initial load and hot swap; leaves authored shaders, textures, glass and avatar alone', () => {
    const room = new THREE.Group(), avatar = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const tex = new THREE.Texture(), wall = new THREE.MeshStandardMaterial({map: tex});
    const glow = new THREE.MeshBasicMaterial(), glass = new THREE.MeshPhysicalMaterial({transmission: 1});
    const authored = new THREE.MeshToonMaterial(), phone = new THREE.MeshLambertMaterial();
    const before = [glow, glass, authored, avatar.material].map(m => m.onBeforeCompile);
    const sub = new THREE.Group(); sub.add(new THREE.Mesh(new THREE.BoxGeometry(), [wall, glow, glass, authored]));
    room.add(sub);
    const control = attachBackdropLighting(room), compiled = wall.onBeforeCompile;
    const oldCompile = phone.onBeforeCompile;
    room.add(new THREE.Mesh(new THREE.BoxGeometry(), [phone, wall]));
    expect(phone.onBeforeCompile).not.toBe(oldCompile);
    expect(wall.onBeforeCompile).toBe(compiled);
    expect(wall.map).toBe(tex);
    expect([glow, glass, authored, avatar.material].map(m => m.onBeforeCompile)).toEqual(before);
    const program = { uniforms: {}, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    wall.onBeforeCompile(program as Parameters<THREE.Material['onBeforeCompile']>[0], {} as THREE.WebGLRenderer);
    expect(program.uniforms).toEqual({ pkBackdropCel: control.enabled });
    expect(program.fragmentShader.match(/directLight.color \*= band/g)).toHaveLength(3);
    control.enabled.value = false;
    expect(program.uniforms).toMatchObject({ pkBackdropCel: {value: false} });
    control.detach();
    const other = new THREE.MeshStandardMaterial(), unclipped = other.onBeforeCompile;
    room.add(new THREE.Mesh(new THREE.BoxGeometry(), other));
    expect(other.onBeforeCompile).toBe(unclipped);
  });
});
