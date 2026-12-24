# snake-3d

## Bike model

A road bike at real scale, in metres. Y is up, the bike faces +X, and the tyres rest on y = 0.

- `models/bike.glb`: ready to load in Three.js, Blender, Unity, Godot and others. It has a looping `Ride` animation. The chain doesn't move in this file.
- `src/bike.js`: the source model, with a moving chain.
- `index.html`: a viewer. Serve the folder (`npx serve`) and open it.

```js
import { createBike } from './src/bike.js';

const bike = createBike({ color: 0xc9241c });
scene.add(bike);
bike.userData.ride(crankAngle); // turns cranks, chain and wheels together
bike.userData.steer(0.3);       // radians, positive is left
```

After changing `src/bike.js`, run `npm install` once, then `npm run export` to rebuild the GLB.
