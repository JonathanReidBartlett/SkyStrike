// Models for ground targets: radar, fuel depot, bunker, SAM launcher and AAA gun.
import * as THREE from 'three';

const solid = (color) => new THREE.MeshLambertMaterial({ color, flatShading: true });

export function makeGroundTarget(type) {
  const root = new THREE.Group(), alive = new THREE.Group(), wreck = new THREE.Group();
  const add = (geo, color, x, y, z, parent = alive) => {
    const m = new THREE.Mesh(geo, solid(color));
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const cyl = (r1, r2, h, n = 14) => new THREE.CylinderGeometry(r1, r2, h, n);
  // a concrete pad so it reads from the air
  add(cyl(22, 24, 3, 8), 0x8c8a82, 0, -0.5, 0, root);
  if (type === 'radar') {
    add(box(14, 7, 10), 0x6f7a63, 0, 4.5, 0);
    add(cyl(0.8, 1.2, 10), 0x999999, 0, 13, 0);
    const spin = new THREE.Group();
    spin.position.y = 19;
    alive.add(spin);
    add(new THREE.SphereGeometry(7, 14, 6, 0, Math.PI * 2, 0, 0.9).rotateX(Math.PI / 2), 0xe6e8ea, 0, 0, -5, spin).material.side = THREE.DoubleSide;
    root.userData.spin = spin;
  } else if (type === 'depot') {
    for (const [x, z] of [[-8, -6], [8, -6], [0, 8]]) {
      add(cyl(6, 6, 10), 0xd9d9d2, x, 6, z);
      add(cyl(6.2, 6.2, 1), 0xc0392b, x, 9, z);
    }
  } else if (type === 'bunker') {
    add(cyl(8, 15, 9, 8), 0x77736a, 0, 5, 0);
    add(box(6, 4, 3), 0x22262b, 0, 3.5, 12);
    add(cyl(0.3, 0.3, 14, 6), 0x444444, 5, 14, 0);
  } else if (type === 'sam') {
    add(box(9, 3, 14), 0x5c6b45, 0, 2.5, 0);
    for (const x of [-2.6, 0, 2.6]) {
      const m = add(cyl(0.7, 0.7, 11), 0xe8e8e8, x, 7.5, 0);
      m.rotation.x = 0.8;
      add(new THREE.ConeGeometry(0.7, 2, 10), 0xc0392b, x, 12, 4.7).rotation.x = 0.8;
    }
  } else {
    add(cyl(4, 5, 3), 0x5c6b45, 0, 2.5, 0);
    for (const x of [-1, 1]) add(cyl(0.35, 0.35, 9, 6), 0x2c3036, x, 7, 2).rotation.x = 0.7;
  }
  for (let i = 0; i < 9; i++) {
    const m = add(box(3 + (i % 3) * 2, 1 + (i % 4), 3 + (i % 2) * 3), i % 2 ? 0x1a1816 : 0x35302b, Math.cos(i * 2.4) * (3 + i), 1.8, Math.sin(i * 2.4) * (3 + i), wreck);
    m.rotation.set(i * 0.7, i, i * 0.4);
  }
  wreck.visible = false;
  root.add(alive, wreck);
  Object.assign(root.userData, { alive, wreck });
  root.scale.setScalar(1.3);
  return root;
}
