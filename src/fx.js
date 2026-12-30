// Visual effects that sit on top of the scene: vapor, wingtip trails and ejection.
import * as THREE from 'three';
import { mach } from './flight.js';

const TRAIL = 36;

export function createFx(scene) {
  const white = (opacity) => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });

  // Transonic vapor cone around the aft fuselage
  const cone = new THREE.Group();
  const shell = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 7.5, 7, 32, 1, true).rotateX(Math.PI / 2), white(0.3));
  shell.position.z = 2.5;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(7.4, 0.5, 6, 40), white(0.2));
  rim.position.z = 6;
  cone.add(shell, rim);
  scene.add(cone);

  // Wingtip vortices, visible when pulling hard
  const trails = [-1, 1].map((side) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 3), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TRAIL * 3), 3));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    line.frustumCulled = false;
    scene.add(line);
    return { side, line, points: [] };
  });

  // Ejection seat, pilot, canopy and parachute
  const seat = new THREE.Group();
  const solid = (color) => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
  const part = (geo, color, x, y, z, parent = seat) => {
    const m = new THREE.Mesh(geo, solid(color));
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };
  part(new THREE.BoxGeometry(0.9, 1.7, 0.4), 0x22262e, 0, 0, 0.4);
  part(new THREE.BoxGeometry(0.7, 1, 0.5), 0x4d5a3a, 0, 0.1, 0);
  part(new THREE.SphereGeometry(0.34, 10, 8), 0xe8e8e8, 0, 0.95, 0);
  for (const s of [-0.2, 0.2]) part(new THREE.BoxGeometry(0.24, 0.8, 0.3), 0x4d5a3a, s, -0.7, -0.3);
  const flame = part(new THREE.ConeGeometry(0.35, 2.2, 8), 0xffa030, 0, -2, 0.2);
  flame.rotation.x = Math.PI;
  flame.material = new THREE.MeshBasicMaterial({ color: 0xffa030 });
  const chute = new THREE.Group();
  for (let i = 0; i < 12; i++) {
    part(new THREE.SphereGeometry(4.4, 3, 6, (i / 12) * Math.PI * 2, Math.PI / 6, 0, Math.PI / 2.2), i % 2 ? 0xf2f2f2 : 0xe8641c, 0, 6.5, 0, chute);
  }
  const lines = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 12 }, (_, i) => {
    const a = (i / 12) * Math.PI * 2;
    return [new THREE.Vector3(0, 0.6, 0), new THREE.Vector3(Math.cos(a) * 4.3, 7, Math.sin(a) * 4.3)];
  }).flat());
  chute.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0x333333 })));
  seat.add(chute);
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).scale(0.8, 0.7, 2.1),
    new THREE.MeshLambertMaterial({ color: 0x35607e, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
  scene.add(seat, canopy);

  const tip = new THREE.Vector3();
  function update(game, view, dt) {
    const p = game.plane, m = mach(p), flying = !p.onGround && game.phase !== 'failed';
    cone.visible = view !== 0 && flying && !game.eject && m > 0.93 && m < 1.04;
    cone.position.copy(p.pos);
    cone.quaternion.copy(p.quat);
    if (cone.visible) {
      shell.material.opacity = 0.22 + Math.random() * 0.14;
      cone.scale.setScalar(0.95 + Math.random() * 0.1);
    }
    const pulling = flying && !game.eject && p.speed > 140 && Math.abs(p.stick.pitch) > 0.45;
    for (const t of trails) {
      tip.set(t.side * 6.9, 0, 3.2).applyQuaternion(p.quat).add(p.pos);
      t.points.unshift({ pos: tip.clone(), a: pulling ? 0.55 : 0 });
      t.points.length = Math.min(t.points.length, TRAIL);
      const pos = t.line.geometry.attributes.position, col = t.line.geometry.attributes.color;
      for (let i = 0; i < TRAIL; i++) {
        const q = t.points[Math.min(i, t.points.length - 1)];
        pos.setXYZ(i, q.pos.x, q.pos.y, q.pos.z);
        const a = q.a * (1 - i / TRAIL);
        col.setXYZ(i, a, a, a);
      }
      pos.needsUpdate = col.needsUpdate = true;
    }
    const e = game.eject;
    seat.visible = canopy.visible = !!e;
    if (!e) return;
    seat.position.copy(e.pos);
    flame.visible = e.t < 0.8;
    chute.visible = e.t > 0.8;
    chute.scale.setScalar(Math.min(1, (e.t - 0.8) * 2.5));
    canopy.position.copy(e.pos).add(tip.set(e.t * 9, -e.t * e.t * 3, e.t * 14));
    canopy.rotation.set(e.t * 5, e.t * 2, e.t * 3);
    canopy.visible = e.t < 4;
  }
  return { update, reset: () => trails.forEach((t) => (t.points.length = 0)) };
}
