# snake-3d

Serve the folder (`npx serve`) to open the viewers. After changing a model in `src/`, run `npm install` once, then `npm run export` to rebuild the GLB files.

## Bike model

A road bike at real scale, in metres. Y is up, the bike faces +X, and the tyres rest on y = 0.

- `models/bike.glb`: ready to load in Three.js, Blender, Unity, Godot and others. It has a looping `Ride` animation. The chain doesn't move in this file.
- `src/bike.js`: the source model, with a moving chain.
- `index.html`: the viewer.

```js
import { createBike } from './src/bike.js';

const bike = createBike({ color: 0xc9241c });
scene.add(bike);
bike.userData.ride(crankAngle); // turns cranks, chain and wheels together
bike.userData.steer(0.3);       // radians, positive is left
```

## Engine model

A twin-turbo V8 with 32 valves that can be taken apart, in metres. The crankshaft lies along Z with the front at +Z.

- `models/engine.glb`: has two animations, `Run` (one full four-stroke cycle, loops) and `Explode`. The timing chains don't move in this file.
- `src/engine.js`: the source model, with moving chains.
- `engine.html`: the viewer, in Danish.

```js
import { createEngine } from './src/engine.js';

const engine = createEngine();
scene.add(engine);
engine.userData.run(crankAngle); // radians; moves every part in time
engine.userData.explode(0.5);    // 0 is assembled, 1 is fully apart
```
