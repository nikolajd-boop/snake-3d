// Writes the models in models/ from their source in src/. Run with: npm run export
import { writeFile } from 'node:fs/promises';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBike, createRideClip } from '../src/bike.js';
import { createEngine, createEngineClips } from '../src/engine.js';

// GLTFExporter expects the browser's FileReader.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then(r => { this.result = r; this.onloadend(); });
  }
};

async function save(name, model, animations) {
  let triangles = 0, meshes = 0;
  const packed = new Map(); // meshes that share a geometry keep sharing it
  model.traverse(o => {
    o.userData = {};
    if (!o.isMesh) return;
    if (!packed.has(o.geometry)) {
      o.geometry.deleteAttribute('uv');
      packed.set(o.geometry, mergeVertices(o.geometry, 1e-5));
    }
    o.geometry = packed.get(o.geometry);
    meshes++;
    triangles += o.geometry.index.count / 3;
  });
  const glb = await new GLTFExporter().parseAsync(model, { binary: true, animations });
  await writeFile(new URL(`../models/${name}.glb`, import.meta.url), Buffer.from(glb));
  console.log(`models/${name}.glb: ${(glb.byteLength / 1024).toFixed(0)} KB, ${triangles} triangles, ${meshes} meshes`);
}

await save('bike', createBike({ bakeChain: true }), [createRideClip()]);
const engine = createEngine({ bakeChains: true });
await save('engine', engine, createEngineClips(engine));
