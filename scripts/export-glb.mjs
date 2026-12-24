// Writes models/bike.glb from src/bike.js. Run with: npm run export
import { writeFile } from 'node:fs/promises';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { createBike, createRideClip } from '../src/bike.js';

// GLTFExporter expects the browser's FileReader.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) {
    blob.arrayBuffer().then(r => { this.result = r; this.onloadend(); });
  }
};

const bike = createBike({ bakeChain: true });
let triangles = 0, meshes = 0;
bike.traverse(o => {
  o.userData = {};
  if (o.isMesh) { meshes++; triangles += o.geometry.index.count / 3; o.geometry.deleteAttribute('uv'); }
});
const glb = await new GLTFExporter().parseAsync(bike, { binary: true, animations: [createRideClip()] });
const out = new URL('../models/bike.glb', import.meta.url);
await writeFile(out, Buffer.from(glb));
console.log(`models/bike.glb: ${(glb.byteLength / 1024).toFixed(0)} KB, ${triangles} triangles, ${meshes} meshes`);
