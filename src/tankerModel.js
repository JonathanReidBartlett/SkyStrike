// A KC-130 style tanker: high wing, four turboprops, a hose pod under each wing and a basket on the left one.
import * as THREE from 'three';
import { DROGUE } from './tanker.js';

export function makeTankerModel() {
  const g = new THREE.Group();
  const skin = new THREE.MeshLambertMaterial({ color: 0x7d8791, flatShading: true });
  const dark = new THREE.MeshLambertMaterial({ color: 0x2d333b, flatShading: true });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
  const tube = (r1, r2, len, sides = 12) => new THREE.CylinderGeometry(r1, r2, len, sides).rotateX(-Math.PI / 2);
  add(tube(2.2, 2.2, 20), skin, 0, 0, 0);
  add(tube(0.7, 2.2, 4), skin, 0, -0.2, -12); // nose
  add(tube(2.2, 0.6, 9), skin, 0, 0.5, 14.5); // upswept tail cone
  add(new THREE.BoxGeometry(40, 0.45, 4.2), skin, 0, 2.3, -1); // wing
  add(new THREE.BoxGeometry(0.4, 7, 3.6), skin, 0, 5.2, 17); // fin
  add(new THREE.BoxGeometry(15, 0.3, 2.8), skin, 0, 1.4, 17.5); // tailplane
  const props = [];
  for (const x of [-11, -5.5, 5.5, 11]) {
    add(tube(0.75, 0.6, 5), skin, x, 1.7, -2.6);
    const prop = new THREE.Group();
    prop.position.set(x, 1.7, -5.3);
    for (let i = 0; i < 3; i++) {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.25, 4.2, 0.08), dark);
      blade.rotation.z = (i * Math.PI * 2) / 3;
      prop.add(blade);
    }
    g.add(prop);
    props.push(prop);
  }
  for (const side of [-1, 1]) add(tube(0.55, 0.4, 4.5), dark, side * -DROGUE.x, 1.1, 0.5);
  // Hose from the left pod down to the basket
  const hose = new THREE.CatmullRomCurve3([new THREE.Vector3(DROGUE.x, 1.1, 2.6), new THREE.Vector3(DROGUE.x, -3.5, 18), DROGUE.clone().add(new THREE.Vector3(0, 0, -1.4))]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(hose, 20, 0.16, 6), dark));
  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 1.3, 1.6, 12, 1, true).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffc247, wireframe: true }));
  basket.position.copy(DROGUE);
  g.add(basket);
  g.userData.props = props;
  return g;
}
