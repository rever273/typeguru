// Reaction to a click on the barrel: Diogenes rises out of it with his lantern (2026-12-20, owner).
import * as THREE from "three";
import { opacity, type Reaction } from "./effect";

export const diogenes: Reaction = {
  seconds: 4.6,
  build(e, kit) {
    // Diogenes of Sinope rises out of his barrel to the waist, bare-chested, a cloth over one shoulder, and holds up his lantern
    // ("I am looking for a man"); everything below the lid stays inside the barrel, hidden by it
    const SKIN = 0xd8a079, SHADE = 0xbf855f, GREY = 0xd9d6cf, CLOTH = 0xe9dfc6;
    const man = new THREE.Group();
    const head = new THREE.Group();
    const arm = new THREE.Group();
    e.group.add(man);
    man.add(head, arm);
    kit.part(e, SKIN, 0.27, 0.3, 0.16, 0, 0.15, 0, 1, man);
    kit.part(e, SHADE, 0.2, 0.012, 0.005, 0, 0.2, 0.081, 1, man);
    kit.part(e, SHADE, 0.012, 0.1, 0.005, 0, 0.09, 0.081, 1, man);
    const cloth = kit.part(e, CLOTH, 0.07, 0.4, 0.172, 0.04, 0.15, 0, 1, man);
    cloth.rotation.z = 0.62;
    kit.part(e, CLOTH, 0.29, 0.06, 0.175, 0, 0.02, 0, 1, man);
    // the right arm rests on the rim; the left (in `arm`, turning at the shoulder) holds the lantern
    const rest = kit.part(e, SKIN, 0.07, 0.2, 0.07, -0.17, 0.12, 0.04, 1, man);
    rest.rotation.z = -0.35;
    arm.position.set(0.17, 0.27, 0);
    kit.part(e, SKIN, 0.07, 0.22, 0.07, 0, -0.1, 0, 1, arm);
    kit.part(e, SKIN, 0.07, 0.07, 0.2, 0, -0.2, 0.1, 1, arm);
    kit.part(e, 0x3a2c1e, 0.012, 0.06, 0.012, 0, -0.18, 0.2, 1, arm);
    kit.part(e, 0x5a4632, 0.085, 0.012, 0.085, 0, -0.215, 0.2, 1, arm);
    kit.part(e, 0x5a4632, 0.085, 0.012, 0.085, 0, -0.32, 0.2, 1, arm);
    kit.part(e, 0xffd36a, 0.07, 0.09, 0.07, 0, -0.268, 0.2, 0.95, arm);
    const glow = kit.part(e, 0xffc45a, 0.2, 0.2, 0.2, 0, -0.268, 0.2, 0.3, arm);
    (glow.material as THREE.MeshBasicMaterial).blending = THREE.AdditiveBlending;
    (glow.material as THREE.MeshBasicMaterial).depthWrite = false;
    // the head: bald on top with a grey fringe, bushy brows, a long grey beard
    head.position.set(0, 0.3, 0);
    kit.part(e, SKIN, 0.17, 0.18, 0.17, 0, 0.1, 0, 1, head);
    kit.part(e, GREY, 0.18, 0.08, 0.04, 0, 0.12, -0.075, 1, head);
    for (const x of [-0.085, 0.085]) kit.part(e, GREY, 0.02, 0.07, 0.14, x, 0.11, -0.01, 1, head);
    for (const x of [-0.04, 0.04]) {
      kit.part(e, 0x2a2420, 0.025, 0.025, 0.01, x, 0.12, 0.086, 1, head);
      kit.part(e, GREY, 0.05, 0.016, 0.012, x, 0.145, 0.088, 1, head);
    }
    kit.part(e, SHADE, 0.03, 0.04, 0.03, 0, 0.09, 0.095, 1, head);
    kit.part(e, GREY, 0.16, 0.09, 0.05, 0, 0.03, 0.08, 1, head);
    kit.part(e, GREY, 0.12, 0.1, 0.045, 0, -0.04, 0.085, 1, head);
    kit.part(e, GREY, 0.07, 0.06, 0.04, 0, -0.1, 0.09, 1, head);
    man.position.y = e.still ? 0.62 : -0.1;
    e.group.userData.diogenes = { man, head, arm, glow };
  },
  step(e, k) {
    const D = e.group.userData.diogenes as { man: THREE.Group; head: THREE.Group; arm: THREE.Group; glow: THREE.Mesh };
    // out (ease) in the first sixth, looking about with the lantern raised, back down in the last sixth
    const up = k < 0.17 ? 1 - (1 - k / 0.17) ** 3 : k > 0.83 ? 1 - ((k - 0.83) / 0.17) ** 2 : 1;
    D.man.position.y = -0.1 + 0.72 * up + Math.sin(e.t * 3) * 0.006 * up;
    const look = k > 0.17 && k < 0.83 ? (k - 0.17) / 0.66 : 0;
    D.head.rotation.y = Math.sin(look * Math.PI * 2) * 0.6;
    D.head.rotation.x = -0.12 * Math.sin(look * Math.PI);
    D.arm.rotation.x = -1.1 * Math.min(1, look * 5) * Math.min(1, (1 - look) * 5);
    D.arm.rotation.y = Math.sin(look * Math.PI * 2) * 0.4;
    const flame = 0.3 + 0.08 * Math.sin(e.t * 17) + 0.05 * Math.sin(e.t * 29);
    opacity(D.glow, flame * Math.min(1, look * 6));
    D.glow.scale.setScalar(0.2 + 0.03 * Math.sin(e.t * 13));
  },
};
