import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, textureCompress } from '@gltf-transform/functions';
import sharp from 'sharp';
import fs from 'node:fs';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const name of ['grinder', 'brewing']) {
  const doc = await io.read(`work/ritual/${name}-source.glb`);
  await doc.transform(
    dedup(),
    prune(),
    textureCompress({
      encoder: sharp,
      targetFormat: 'webp',
      resize: [1024, 1024],
      quality: 85,
    }),
  );
  await io.write(`public/assets/ritual/${name}.glb`, doc);
  console.log(name, fs.statSync(`public/assets/ritual/${name}.glb`).size);
}
