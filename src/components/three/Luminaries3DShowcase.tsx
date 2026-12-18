import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Sun,
} from 'lucide-react';
import {
  THEME_PRESETS,
  THREE_D_FINISH_OPTIONS,
  THREE_D_MODEL_OPTIONS,
} from '../../lib/theme';
import type {
  ThemePresetOption,
  ThreeDMetalFinishOption,
  ThreeDModelStyleOption,
} from '../../types';
import { LuminariesCrest } from '../LuminariesCrest';

type LightingMood = 'golden' | 'studio' | 'gala';

interface Luminaries3DShowcaseProps {
  modelStyle: ThreeDModelStyleOption;
  metalFinish: ThreeDMetalFinishOption;
  modelUrl?: string;
  themePreset: ThemePresetOption;
  accentColor: string;
  onChangeModelStyle?: (style: ThreeDModelStyleOption) => void;
  onChangeMetalFinish?: (finish: ThreeDMetalFinishOption) => void;
  allowStyleChanges?: boolean;
  heightClassName?: string;
  compact?: boolean;
}

interface ExplodablePart {
  object: THREE.Object3D;
  basePos: THREE.Vector3;
  explodeOffset: THREE.Vector3;
}

interface DynamicSceneBundle {
  root: THREE.Group;
  explodables: ExplodablePart[];
  animatedRings: { mesh: THREE.Object3D; speedX: number; speedY: number; speedZ: number }[];
  flameGroup?: THREE.Object3D;
  primaryMat: THREE.MeshStandardMaterial;
  secondaryMat: THREE.MeshStandardMaterial;
  stoneMat: THREE.MeshStandardMaterial;
  crystalMat: THREE.MeshPhysicalMaterial;
  emissiveMat: THREE.MeshStandardMaterial;
}

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const renderer = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(renderer);
  } catch {
    return false;
  }
}

function createLeafShape(): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(0.08, 0.08, 0.11, 0.24, 0, 0.4);
  shape.bezierCurveTo(-0.11, 0.24, -0.08, 0.08, 0, 0);
  return shape;
}

function createShieldShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, 0.56);
  s.lineTo(0.42, 0.42);
  s.quadraticCurveTo(0.44, -0.08, 0, -0.58);
  s.quadraticCurveTo(-0.44, -0.08, -0.42, 0.42);
  s.closePath();
  return s;
}

function createGearShape(
  teeth = 12,
  innerRadius = 0.72,
  rootRadius = 0.96,
  tipRadius = 1.15,
): THREE.Shape {
  const shape = new THREE.Shape();
  const step = (Math.PI * 2) / teeth;

  for (let i = 0; i < teeth; i++) {
    const a0 = i * step;
    const a1 = a0 + step * 0.22;
    const a2 = a0 + step * 0.32;
    const a3 = a0 + step * 0.68;
    const a4 = a0 + step * 0.78;

    const p0x = Math.cos(a0) * rootRadius;
    const p0y = Math.sin(a0) * rootRadius;
    if (i === 0) shape.moveTo(p0x, p0y);
    else shape.lineTo(p0x, p0y);

    shape.lineTo(Math.cos(a1) * rootRadius, Math.sin(a1) * rootRadius);
    shape.lineTo(Math.cos(a2) * tipRadius, Math.sin(a2) * tipRadius);
    shape.lineTo(Math.cos(a3) * tipRadius, Math.sin(a3) * tipRadius);
    shape.lineTo(Math.cos(a4) * rootRadius, Math.sin(a4) * rootRadius);
  }
  shape.closePath();

  const hole = new THREE.Path();
  hole.absarc(0, 0, innerRadius, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  return shape;
}

function buildSculptureBundle(
  style: ThreeDModelStyleOption,
  finishId: ThreeDMetalFinishOption,
  accentHex: string,
): DynamicSceneBundle {
  const finishDef =
    THREE_D_FINISH_OPTIONS.find((f) => f.id === finishId) || THREE_D_FINISH_OPTIONS[0];

  const primaryMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(finishDef.primaryHex),
    metalness: finishDef.metalness,
    roughness: finishDef.roughness,
    envMapIntensity: 1.35,
  });

  const secondaryMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(accentHex || finishDef.secondaryHex),
    metalness: 0.55,
    roughness: 0.34,
    envMapIntensity: 1.1,
  });

  const stoneMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#1E2430'),
    metalness: 0.12,
    roughness: 0.58,
    envMapIntensity: 0.85,
  });

  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#FDE68A'),
    metalness: 0.04,
    roughness: 0.08,
    transmission: 0.58,
    thickness: 0.45,
    ior: 1.48,
    clearcoat: 1.0,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.5,
  });

  const emissiveMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#F59E0B'),
    emissive: new THREE.Color('#D97706'),
    emissiveIntensity: 1.4,
    roughness: 0.25,
    metalness: 0.15,
  });

  const root = new THREE.Group();
  const explodables: ExplodablePart[] = [];
  const animatedRings: DynamicSceneBundle['animatedRings'] = [];
  let flameGroup: THREE.Object3D | undefined;

  const registerExplode = (
    object: THREE.Object3D,
    offset: THREE.Vector3,
  ) => {
    explodables.push({
      object,
      basePos: object.position.clone(),
      explodeOffset: offset,
    });
  };

  // Shared Architectural Plinth Base (Part 1 & 2)
  const lowerPlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.46, 0.22, 8), stoneMat);
  lowerPlinth.position.set(0, -1.35, 0);
  lowerPlinth.castShadow = true;
  lowerPlinth.receiveShadow = true;
  root.add(lowerPlinth);
  registerExplode(lowerPlinth, new THREE.Vector3(0, -0.45, 0));

  const upperPlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.06, 1.24, 0.2, 8), secondaryMat);
  upperPlinth.position.set(0, -1.14, 0);
  upperPlinth.castShadow = true;
  upperPlinth.receiveShadow = true;
  root.add(upperPlinth);
  registerExplode(upperPlinth, new THREE.Vector3(0, -0.22, 0));

  const plinthCollar = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.035, 16, 48), primaryMat);
  plinthCollar.rotation.x = Math.PI / 2;
  plinthCollar.position.set(0, -1.03, 0);
  plinthCollar.castShadow = true;
  root.add(plinthCollar);
  registerExplode(plinthCollar, new THREE.Vector3(0, -0.08, 0));

  if (style === 'gear_crest') {
    // Part 3: Support Stem connecting plinth to gear housing
    const cradleStem = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 0.42, 24), primaryMat);
    cradleStem.position.set(0, -0.82, 0);
    cradleStem.castShadow = true;
    root.add(cradleStem);
    registerExplode(cradleStem, new THREE.Vector3(0, -0.05, 0));

    // Part 4: Extruded 12-Tooth Ceremonial Cogwheel Ring
    const gearGeo = new THREE.ExtrudeGeometry(createGearShape(12, 0.72, 0.96, 1.16), {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.028,
      bevelSize: 0.022,
      bevelSegments: 2,
    });
    gearGeo.center();
    const gearRing = new THREE.Mesh(gearGeo, primaryMat);
    gearRing.position.set(0, 0.34, 0);
    gearRing.castShadow = true;
    root.add(gearRing);
    animatedRings.push({ mesh: gearRing, speedX: 0, speedY: 0, speedZ: 0.18 });
    registerExplode(gearRing, new THREE.Vector3(0, 0.32, -0.36));

    // Part 5: Emerald Inner Crest Medallion Backing Disc
    const crestBack = new THREE.Mesh(
      new THREE.CylinderGeometry(0.66, 0.66, 0.08, 40),
      secondaryMat,
    );
    crestBack.rotation.x = Math.PI / 2;
    crestBack.position.set(0, 0.34, -0.04);
    crestBack.castShadow = true;
    root.add(crestBack);
    registerExplode(crestBack, new THREE.Vector3(0, 0.32, -0.14));

    // Part 6: Gilded Inner Bezel Ring
    const innerBezel = new THREE.Mesh(new THREE.TorusGeometry(0.68, 0.032, 16, 48), primaryMat);
    innerBezel.position.set(0, 0.34, 0.02);
    root.add(innerBezel);
    registerExplode(innerBezel, new THREE.Vector3(0, 0.32, 0.16));

    // Part 7: Central Torch Brazier & Sculpted Dual-Layer Crystal Flame
    const centerEmblem = new THREE.Group();
    centerEmblem.position.set(0, 0.34, 0.08);

    const torchStem = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.05, 0.36, 16), primaryMat);
    torchStem.position.set(0, -0.16, 0);
    centerEmblem.add(torchStem);

    const torchBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.1, 0.16, 20), primaryMat);
    torchBowl.position.set(0, 0.04, 0);
    centerEmblem.add(torchBowl);

    const flameCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), emissiveMat);
    flameCore.scale.set(0.85, 1.45, 0.85);
    flameCore.position.set(0, 0.25, 0);
    centerEmblem.add(flameCore);

    const flameCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.21, 1), crystalMat);
    flameCrystal.scale.set(0.9, 1.55, 0.9);
    flameCrystal.position.set(0, 0.27, 0);
    centerEmblem.add(flameCrystal);

    root.add(centerEmblem);
    flameGroup = centerEmblem;
    registerExplode(centerEmblem, new THREE.Vector3(0, 0.45, 0.42));

    // Part 8 & 9: Twin Beveled Laurel Arcs
    const leafGeo = new THREE.ExtrudeGeometry(createLeafShape(), {
      depth: 0.028,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    leafGeo.center();

    const leftArc = new THREE.Group();
    const rightArc = new THREE.Group();
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const angle = THREE.MathUtils.lerp(-Math.PI * 0.45, Math.PI * 0.15, t);
      const rad = 0.52;
      const ly = Math.sin(angle) * rad + 0.34;
      const lx = Math.cos(angle) * rad;

      const lLeaf = new THREE.Mesh(leafGeo, primaryMat);
      lLeaf.scale.setScalar(0.75);
      lLeaf.position.set(-lx, ly, 0.08);
      lLeaf.rotation.z = angle + 0.4;
      leftArc.add(lLeaf);

      const rLeaf = new THREE.Mesh(leafGeo, primaryMat);
      rLeaf.scale.setScalar(0.75);
      rLeaf.position.set(lx, ly, 0.08);
      rLeaf.rotation.z = -(angle + 0.4);
      rightArc.add(rLeaf);
    }
    root.add(leftArc, rightArc);
    registerExplode(leftArc, new THREE.Vector3(-0.46, 0.28, 0.25));
    registerExplode(rightArc, new THREE.Vector3(0.46, 0.28, 0.25));

    // Part 10: Orbiting Outer Meridian Halo Ring with 6 Star Nodes
    const halo = new THREE.Group();
    halo.position.set(0, 0.34, 0);
    halo.rotation.set(0.38, -0.25, 0.2);
    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.022, 14, 72), primaryMat);
    halo.add(haloRing);
    const starGeo = new THREE.OctahedronGeometry(0.068, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const star = new THREE.Mesh(starGeo, i % 2 === 0 ? emissiveMat : secondaryMat);
      star.position.set(Math.cos(a) * 1.42, Math.sin(a) * 1.42, 0);
      halo.add(star);
    }
    root.add(halo);
    animatedRings.push({ mesh: halo, speedX: 0.14, speedY: 0.32, speedZ: 0.08 });
    registerExplode(halo, new THREE.Vector3(0, 0.56, 0.32));
  } else if (style === 'torch_crest') {
    // Part 3: Fluted Ceremonial Torch Shaft (Lathe)
    const shaftPoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.28, 0.0),
      new THREE.Vector2(0.16, 0.18),
      new THREE.Vector2(0.13, 0.65),
      new THREE.Vector2(0.18, 1.15),
      new THREE.Vector2(0.32, 1.38),
      new THREE.Vector2(0.0, 1.38),
    ];
    const shaft = new THREE.Mesh(new THREE.LatheGeometry(shaftPoints, 32), primaryMat);
    shaft.position.set(0, -1.02, 0);
    shaft.castShadow = true;
    root.add(shaft);
    registerExplode(shaft, new THREE.Vector3(0, 0.05, 0));

    // Part 4: Sculpted Accent Collar Ring
    const midRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.045, 16, 40), secondaryMat);
    midRing.rotation.x = Math.PI / 2;
    midRing.position.set(0, -0.15, 0);
    midRing.castShadow = true;
    root.add(midRing);
    registerExplode(midRing, new THREE.Vector3(0, 0.18, 0));

    // Part 5: Torch Cup / Brazier Bowl
    const cupPoints = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.3, 0.02),
      new THREE.Vector2(0.56, 0.28),
      new THREE.Vector2(0.64, 0.42),
      new THREE.Vector2(0.56, 0.44),
      new THREE.Vector2(0.45, 0.25),
      new THREE.Vector2(0.0, 0.18),
    ];
    const torchCup = new THREE.Mesh(new THREE.LatheGeometry(cupPoints, 36), primaryMat);
    torchCup.position.set(0, 0.34, 0);
    torchCup.castShadow = true;
    root.add(torchCup);
    registerExplode(torchCup, new THREE.Vector3(0, 0.42, 0));

    // Part 6: Sculpted Dual-Layer Flame (Inner Emissive + Outer Crystal Sheath)
    const flameWrapper = new THREE.Group();
    flameWrapper.position.set(0, 0.68, 0);

    const innerFlamePts = [
      new THREE.Vector2(0.0, 0.0),
      new THREE.Vector2(0.18, 0.12),
      new THREE.Vector2(0.22, 0.34),
      new THREE.Vector2(0.11, 0.62),
      new THREE.Vector2(0.0, 0.84),
    ];
    const innerFlame = new THREE.Mesh(new THREE.LatheGeometry(innerFlamePts, 24), emissiveMat);
    flameWrapper.add(innerFlame);

    const outerFlamePts = [
      new THREE.Vector2(0.0, -0.02),
      new THREE.Vector2(0.28, 0.16),
      new THREE.Vector2(0.32, 0.44),
      new THREE.Vector2(0.16, 0.8),
      new THREE.Vector2(0.0, 1.06),
    ];
    const outerFlame = new THREE.Mesh(new THREE.LatheGeometry(outerFlamePts, 28), crystalMat);
    outerFlame.castShadow = true;
    flameWrapper.add(outerFlame);

    root.add(flameWrapper);
    flameGroup = flameWrapper;
    registerExplode(flameWrapper, new THREE.Vector3(0, 0.92, 0));

    // Part 7 & 8: Twin Curved Laurel Wreath Arcs (14 Beveled Leaf Blades)
    const leafGeo = new THREE.ExtrudeGeometry(createLeafShape(), {
      depth: 0.03,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.01,
      bevelSegments: 2,
    });
    leafGeo.center();

    const leftWreath = new THREE.Group();
    const rightWreath = new THREE.Group();

    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const angle = THREE.MathUtils.lerp(-Math.PI * 0.42, Math.PI * 0.34, t);
      const radius = 0.92;
      const y = Math.sin(angle) * radius + 0.16;
      const x = Math.cos(angle) * radius;

      const lLeaf = new THREE.Mesh(leafGeo, primaryMat);
      lLeaf.position.set(-x, y, 0);
      lLeaf.rotation.z = angle + 0.45;
      lLeaf.rotation.y = 0.25;
      lLeaf.castShadow = true;
      leftWreath.add(lLeaf);

      const rLeaf = new THREE.Mesh(leafGeo, primaryMat);
      rLeaf.position.set(x, y, 0);
      rLeaf.rotation.z = -(angle + 0.45);
      rLeaf.rotation.y = -0.25;
      rLeaf.castShadow = true;
      rightWreath.add(rLeaf);
    }

    root.add(leftWreath);
    root.add(rightWreath);
    registerExplode(leftWreath, new THREE.Vector3(-0.62, 0.22, 0));
    registerExplode(rightWreath, new THREE.Vector3(0.62, 0.22, 0));

    // Part 9 & 10: Engraved Outer Meridian Ring & Orbiting Star Nodes
    const haloRing = new THREE.Group();
    haloRing.position.set(0, 0.22, 0);
    haloRing.rotation.set(0.32, 0.2, 0.18);

    const torus = new THREE.Mesh(new THREE.TorusGeometry(1.36, 0.024, 14, 72), primaryMat);
    haloRing.add(torus);

    const nodeGeo = new THREE.OctahedronGeometry(0.075, 0);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const node = new THREE.Mesh(nodeGeo, i % 2 === 0 ? emissiveMat : secondaryMat);
      node.position.set(Math.cos(a) * 1.36, Math.sin(a) * 1.36, 0);
      haloRing.add(node);
    }

    root.add(haloRing);
    animatedRings.push({ mesh: haloRing, speedX: 0.08, speedY: 0.35, speedZ: 0.12 });
    registerExplode(haloRing, new THREE.Vector3(0, 0.55, 0.25));
  } else if (style === 'astrolabe') {
    // Part 3: Astrolabe Cradle Fork & Pedestal Stem
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.65, 24), primaryMat);
    stem.position.set(0, -0.7, 0);
    stem.castShadow = true;
    root.add(stem);
    registerExplode(stem, new THREE.Vector3(0, 0.02, 0));

    const cradleRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.18, 0.045, 16, 64, Math.PI),
      secondaryMat,
    );
    cradleRing.rotation.z = Math.PI;
    cradleRing.position.set(0, 0.32, 0);
    cradleRing.castShadow = true;
    root.add(cradleRing);
    registerExplode(cradleRing, new THREE.Vector3(0, -0.05, 0));

    // Part 4, 5, 6: Three Nested Armillary Gimbal Rings
    const outerGimbal = new THREE.Mesh(new THREE.TorusGeometry(1.06, 0.038, 18, 72), primaryMat);
    outerGimbal.position.set(0, 0.32, 0);
    outerGimbal.rotation.set(0.35, 0.15, 0.2);
    outerGimbal.castShadow = true;
    root.add(outerGimbal);
    animatedRings.push({ mesh: outerGimbal, speedX: 0.12, speedY: 0.36, speedZ: 0.06 });
    registerExplode(outerGimbal, new THREE.Vector3(-0.48, 0.35, 0.2));

    const midGimbal = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.034, 18, 64), secondaryMat);
    midGimbal.position.set(0, 0.32, 0);
    midGimbal.rotation.set(-0.5, 0.6, 0.25);
    midGimbal.castShadow = true;
    root.add(midGimbal);
    animatedRings.push({ mesh: midGimbal, speedX: -0.25, speedY: 0.28, speedZ: 0.18 });
    registerExplode(midGimbal, new THREE.Vector3(0.48, 0.42, -0.2));

    const innerGimbal = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.028, 16, 56), primaryMat);
    innerGimbal.position.set(0, 0.32, 0);
    innerGimbal.rotation.set(1.1, 0.1, -0.35);
    innerGimbal.castShadow = true;
    root.add(innerGimbal);
    animatedRings.push({ mesh: innerGimbal, speedX: 0.32, speedY: -0.22, speedZ: 0.25 });
    registerExplode(innerGimbal, new THREE.Vector3(0, 0.62, 0.35));

    // Part 7 & 8: Crystal Armillary Core & Axis Needle
    const coreGroup = new THREE.Group();
    coreGroup.position.set(0, 0.32, 0);

    const crystalCore = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 0), crystalMat);
    crystalCore.castShadow = true;
    coreGroup.add(crystalCore);

    const innerSpark = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), emissiveMat);
    coreGroup.add(innerSpark);

    const axisSpear = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 2.3, 16), primaryMat);
    axisSpear.rotation.z = 0.42;
    coreGroup.add(axisSpear);

    root.add(coreGroup);
    flameGroup = coreGroup;
    registerExplode(coreGroup, new THREE.Vector3(0, 0.92, 0));
  } else {
    // 'monument' — Founders Colonnade Obelisk & Rotating Shield Seal
    // 4 Corner Doric Micro-Pillars
    const pillarGeo = new THREE.CylinderGeometry(0.09, 0.11, 1.35, 16);
    const capGeo = new THREE.BoxGeometry(0.26, 0.08, 0.26);
    const offsets = [
      [-0.68, -0.68],
      [0.68, -0.68],
      [-0.68, 0.68],
      [0.68, 0.68],
    ];
    offsets.forEach(([ox, oz]) => {
      const pGroup = new THREE.Group();
      pGroup.position.set(ox, -0.35, oz);
      const pillar = new THREE.Mesh(pillarGeo, primaryMat);
      pillar.castShadow = true;
      const cap = new THREE.Mesh(capGeo, secondaryMat);
      cap.position.y = 0.7;
      pGroup.add(pillar, cap);
      root.add(pGroup);
      registerExplode(pGroup, new THREE.Vector3(ox * 0.45, 0.15, oz * 0.45));
    });

    // Central Chamfered Obelisk Body
    const obelisk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.38, 1.65, 4), stoneMat);
    obelisk.position.set(0, -0.18, 0);
    obelisk.rotation.y = Math.PI / 4;
    obelisk.castShadow = true;
    root.add(obelisk);
    registerExplode(obelisk, new THREE.Vector3(0, 0.25, 0));

    // Pyramidion Apex
    const apex = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.42, 4), primaryMat);
    apex.position.set(0, 0.86, 0);
    apex.rotation.y = Math.PI / 4;
    apex.castShadow = true;
    root.add(apex);
    registerExplode(apex, new THREE.Vector3(0, 0.68, 0));

    // Floating Founders Shield Seal + Halo
    const sealGroup = new THREE.Group();
    sealGroup.position.set(0, 1.38, 0);

    const shieldGeo = new THREE.ExtrudeGeometry(createShieldShape(), {
      depth: 0.08,
      bevelEnabled: true,
      bevelThickness: 0.025,
      bevelSize: 0.025,
      bevelSegments: 3,
    });
    shieldGeo.center();

    const shieldMesh = new THREE.Mesh(shieldGeo, primaryMat);
    shieldMesh.scale.setScalar(0.68);
    shieldMesh.castShadow = true;
    sealGroup.add(shieldMesh);

    const innerGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), crystalMat);
    innerGem.position.set(0, 0.04, 0.07);
    sealGroup.add(innerGem);

    const sealRing = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.024, 14, 56), secondaryMat);
    sealGroup.add(sealRing);

    root.add(sealGroup);
    flameGroup = sealGroup;
    animatedRings.push({ mesh: sealGroup, speedX: 0, speedY: 0.45, speedZ: 0 });
    registerExplode(sealGroup, new THREE.Vector3(0, 1.15, 0));
  }

  return {
    root,
    explodables,
    animatedRings,
    flameGroup,
    primaryMat,
    secondaryMat,
    stoneMat,
    crystalMat,
    emissiveMat,
  };
}

function disposeObjectTree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((m) => m.dispose());
      } else {
        mesh.material.dispose();
      }
    }
  });
}

export function Luminaries3DShowcase({
  modelStyle,
  metalFinish,
  modelUrl = '',
  themePreset,
  accentColor,
  onChangeModelStyle,
  onChangeMetalFinish,
  allowStyleChanges = true,
  heightClassName = 'h-[440px] lg:h-[520px]',
  compact = false,
}: Luminaries3DShowcaseProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [customModelLoading, setCustomModelLoading] = useState(false);
  const [customModelError, setCustomModelError] = useState('');
  const [controlsOpen, setControlsOpen] = useState(!compact);
  const [lightingMood, setLightingMood] = useState<LightingMood>('golden');
  const [explodedRatio, setExplodedRatio] = useState(0);
  const [autoRotate, setAutoRotate] = useState(true);

  const resetCameraFnRef = useRef<(() => void) | null>(null);
  const rebuildSculptureFnRef = useRef<((style: ThreeDModelStyleOption, finish: ThreeDMetalFinishOption, accent: string) => void) | null>(null);

  // Mutable refs for animation loop (zero React state reads inside rAF)
  const explodedTargetRef = useRef(0);
  const explodedCurrentRef = useRef(0);
  const autoRotateRef = useRef(true);
  const lightingMoodRef = useRef<LightingMood>('golden');
  const themePresetRef = useRef<ThemePresetOption>(themePreset);

  useEffect(() => {
    explodedTargetRef.current = explodedRatio;
  }, [explodedRatio]);

  useEffect(() => {
    autoRotateRef.current = autoRotate;
  }, [autoRotate]);

  useEffect(() => {
    lightingMoodRef.current = lightingMood;
  }, [lightingMood]);

  useEffect(() => {
    themePresetRef.current = themePreset;
  }, [themePreset]);

  useEffect(() => {
    rebuildSculptureFnRef.current?.(modelStyle, metalFinish, accentColor);
  }, [modelStyle, metalFinish, accentColor]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let customModelRoot: THREE.Object3D | null = null;
    let customModelLoaded = false;
    let activeModelRoot: THREE.Object3D | null = null;
    setCustomModelLoading(Boolean(modelUrl));
    setCustomModelError('');

    const isSoftwareGl = detectSoftwareWebGL();
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: isSoftwareGl ? 'low-power' : 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 480;

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    // Environment reflections for realistic brass, gold, platinum & glass
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0.35, 1.35, 4.7);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = false;
    controls.minDistance = 2.8;
    controls.maxDistance = 7.5;
    controls.minPolarAngle = 0.35;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.target.set(0, -0.05, 0);
    controls.update();

    resetCameraFnRef.current = () => {
      camera.position.set(0.35, 1.35, 4.7);
      controls.target.set(0, -0.05, 0);
      controls.update();
    };

    // Studio 3-point lighting rig
    const hemiLight = new THREE.HemisphereLight(0xfffbeb, 0x1e293b, 0.75);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffe7ba, 2.2);
    keyLight.position.set(4.5, 6.2, 4.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 1024;
    keyLight.shadow.mapSize.height = 1024;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xc7d2fe, 1.0);
    fillLight.position.set(-4.5, 3.0, 3.5);
    scene.add(fillLight);

    const rimLight = new THREE.PointLight(0xf59e0b, 1.8, 12);
    rimLight.position.set(-1.5, 2.2, -3.5);
    scene.add(rimLight);

    // Subtle grounded architectural floor disc
    const floorMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#E8E4DC'),
      roughness: 0.85,
      metalness: 0.05,
      transparent: true,
      opacity: 0.35,
    });
    const floorMesh = new THREE.Mesh(new THREE.CircleGeometry(3.2, 48), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.y = -1.47;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const floorRingMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#B45309'),
      transparent: true,
      opacity: 0.22,
    });
    const floorRing = new THREE.Mesh(new THREE.RingGeometry(1.75, 1.78, 64), floorRingMat);
    floorRing.rotation.x = -Math.PI / 2;
    floorRing.position.y = -1.465;
    scene.add(floorRing);

    // Lightweight orbiting dust motes (InstancedMesh)
    const moteCount = isSoftwareGl ? 14 : 32;
    const moteGeo = new THREE.OctahedronGeometry(0.025, 0);
    const moteMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.65,
    });
    const motes = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
    const moteSeeds = Array.from({ length: moteCount }, (_, i) => ({
      angle: (i / moteCount) * Math.PI * 2,
      radius: 1.45 + ((i * 37) % 10) * 0.14,
      yBase: -0.9 + ((i * 53) % 10) * 0.26,
      speed: 0.18 + ((i * 19) % 7) * 0.04,
      scale: 0.55 + ((i * 23) % 5) * 0.18,
    }));
    scene.add(motes);

    let bundle = buildSculptureBundle(modelStyle, metalFinish, accentColor);
    scene.add(bundle.root);
    activeModelRoot = bundle.root;

    rebuildSculptureFnRef.current = (
      nextStyle: ThreeDModelStyleOption,
      nextFinish: ThreeDMetalFinishOption,
      nextAccent: string,
    ) => {
      if (modelUrl) return;
      scene.remove(bundle.root);
      disposeObjectTree(bundle.root);
      bundle = buildSculptureBundle(nextStyle, nextFinish, nextAccent);
      scene.add(bundle.root);
      activeModelRoot = bundle.root;
    };

    if (modelUrl) {
      new GLTFLoader().load(
        modelUrl,
        (gltf) => {
          if (disposed) {
            disposeObjectTree(gltf.scene);
            return;
          }
          const model = gltf.scene;
          model.updateMatrixWorld(true);
          const bounds = new THREE.Box3().setFromObject(model);
          const size = bounds.getSize(new THREE.Vector3());
          const maxDimension = Math.max(size.x, size.y, size.z);
          if (!Number.isFinite(maxDimension) || maxDimension <= 0) {
            setCustomModelError('The uploaded model has no visible geometry. Showing the built-in emblem.');
            setCustomModelLoading(false);
            disposeObjectTree(model);
            return;
          }
          model.scale.setScalar(2.4 / maxDimension);
          model.updateMatrixWorld(true);
          const center = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
          model.position.sub(center);
          model.position.y -= 0.25;
          scene.remove(bundle.root);
          scene.add(model);
          customModelRoot = model;
          activeModelRoot = model;
          customModelLoaded = true;
          setCustomModelLoading(false);
        },
        undefined,
        () => {
          if (disposed) return;
          setCustomModelError('The uploaded model could not be loaded. Showing the built-in emblem.');
          setCustomModelLoading(false);
        },
      );
    }

    const dummy = new THREE.Object3D();
    const clock = new THREE.Clock();
    let rafId = 0;
    let timeoutId: number | undefined;
    const applyMoodAndTheme = () => {
      const preset = THEME_PRESETS[themePresetRef.current] || THEME_PRESETS.alabaster;
      floorMat.color.set(preset.isDark ? '#172542' : '#E2DDD5');
      floorMat.opacity = preset.isDark ? 0.5 : 0.32;
      floorRingMat.color.set(preset.warm);

      const mood = lightingMoodRef.current;
      if (mood === 'golden') {
        keyLight.color.set(0xffe1a8);
        keyLight.intensity = 2.25;
        fillLight.color.set(0x93c5fd);
        fillLight.intensity = 0.85;
        rimLight.color.set(0xf59e0b);
        rimLight.intensity = 2.1;
      } else if (mood === 'studio') {
        keyLight.color.set(0xffffff);
        keyLight.intensity = 2.1;
        fillLight.color.set(0xe2e8f0);
        fillLight.intensity = 1.25;
        rimLight.color.set(0x60a5fa);
        rimLight.intensity = 1.2;
      } else {
        keyLight.color.set(0xfef3c7);
        keyLight.intensity = 1.65;
        fillLight.color.set(0x6366f1);
        fillLight.intensity = 1.3;
        rimLight.color.set(0xfbbf24);
        rimLight.intensity = 2.6;
      }
    };

    const renderFrame = () => {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.getElapsedTime();

      applyMoodAndTheme();

      // Smoothly damp exploded view factor
      explodedCurrentRef.current = THREE.MathUtils.damp(
        explodedCurrentRef.current,
        explodedTargetRef.current,
        7,
        dt,
      );
      const exp = explodedCurrentRef.current;
      if (!customModelLoaded) {
        for (const item of bundle.explodables) {
          item.object.position.set(
            item.basePos.x + item.explodeOffset.x * exp,
            item.basePos.y + item.explodeOffset.y * exp,
            item.basePos.z + item.explodeOffset.z * exp,
          );
        }
      }

      if (!prefersReducedMotion) {
        if (autoRotateRef.current) {
          if (activeModelRoot) activeModelRoot.rotation.y += dt * 0.24;
        }
        if (!customModelLoaded && bundle.flameGroup) {
          bundle.flameGroup.position.y += Math.sin(elapsed * 2.4) * 0.0012;
          const pulse = 1 + Math.sin(elapsed * 3.1) * 0.035;
          bundle.flameGroup.scale.set(pulse, 1 + Math.sin(elapsed * 2.6) * 0.05, pulse);
        }
        if (!customModelLoaded) {
          for (const r of bundle.animatedRings) {
            r.mesh.rotation.x += dt * r.speedX;
            r.mesh.rotation.y += dt * r.speedY;
            r.mesh.rotation.z += dt * r.speedZ;
          }
        }
        for (let i = 0; i < moteSeeds.length; i++) {
          const s = moteSeeds[i];
          const a = s.angle + elapsed * s.speed;
          dummy.position.set(
            Math.cos(a) * s.radius,
            s.yBase + Math.sin(elapsed * 0.9 + i) * 0.16,
            Math.sin(a) * s.radius,
          );
          dummy.rotation.set(elapsed * 0.6, a, 0);
          dummy.scale.setScalar(s.scale);
          dummy.updateMatrix();
          motes.setMatrixAt(i, dummy.matrix);
        }
        motes.instanceMatrix.needsUpdate = true;
      }

      controls.update();
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        timeoutId = window.setTimeout(() => {
          if (!disposed) rafId = window.requestAnimationFrame(renderFrame);
        }, 42);
      } else {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    rafId = window.requestAnimationFrame(renderFrame);

    const resizeObserver = new ResizeObserver((entries) => {
      if (disposed) return;
      for (const entry of entries) {
        const w = entry.contentRect.width;
        const h = entry.contentRect.height;
        if (w > 0 && h > 0) {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        }
      }
    });
    resizeObserver.observe(container);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
      resizeObserver.disconnect();
      controls.dispose();
      resetCameraFnRef.current = null;
      rebuildSculptureFnRef.current = null;
      disposeObjectTree(bundle.root);
      if (customModelRoot) disposeObjectTree(customModelRoot);
      floorMesh.geometry.dispose();
      floorMat.dispose();
      floorRing.geometry.dispose();
      floorRingMat.dispose();
      moteGeo.dispose();
      moteMat.dispose();
      envTarget.dispose();
      renderer.dispose();
    };
  }, [modelUrl]);

  const palette = THEME_PRESETS[themePreset] || THEME_PRESETS.alabaster;
  const activeModelMeta =
    THREE_D_MODEL_OPTIONS.find((m) => m.id === modelStyle) || THREE_D_MODEL_OPTIONS[0];
  const modelLabel = modelUrl
    ? customModelLoading
      ? 'Loading custom emblem…'
      : customModelError
        ? 'Built-in emblem fallback'
        : 'Custom uploaded emblem'
    : activeModelMeta.label;

  if (webglFailed) {
    return (
      <div
        className={`relative border flex flex-col items-center justify-center p-8 text-center ${heightClassName}`}
        style={{
          backgroundColor: palette.surfaceAlt,
          borderColor: palette.border,
          borderRadius: 'var(--lum-radius-lg)',
        }}
      >
        <LuminariesCrest className="w-20 h-20 mb-4" />
        <p className="font-serif text-lg font-semibold">{modelLabel}</p>
        <p className="text-xs mt-1 max-w-xs" style={{ color: palette.inkMuted }}>
          {activeModelMeta.subtitle}
        </p>
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden border select-none ${heightClassName}`}
      style={{
        borderColor: palette.border,
        borderRadius: 'var(--lum-radius-lg)',
        background: palette.isDark
          ? `radial-gradient(circle at 50% 35%, ${palette.surfaceAlt} 0%, ${palette.bg} 100%)`
          : `radial-gradient(circle at 50% 35%, #FFFFFF 0%, ${palette.surfaceAlt} 100%)`,
      }}
    >
      {/* Top Minimal Corner Caption (non-occluding) */}
      <div className="pointer-events-none absolute top-4 left-4 right-4 flex items-start justify-between gap-3 z-10">
        <div>
          <p
            className="text-[10px] font-semibold uppercase tracking-widest"
            style={{ color: palette.warm }}
          >
            Interactive 3D Emblem · Drag to Orbit
          </p>
          <p className="font-serif text-sm font-semibold">{modelLabel}</p>
          {customModelLoading && <p role="status" className="text-[11px]">Loading uploaded model…</p>}
          {customModelError && <p role="status" className="text-[11px]">{customModelError}</p>}
        </div>

        <button
          type="button"
          onClick={() => resetCameraFnRef.current?.()}
          title="Reset camera angle"
          className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium border rounded-md transition-opacity hover:opacity-85"
          style={{
            backgroundColor: palette.surface,
            borderColor: palette.border,
            color: palette.ink,
          }}
        >
          <RotateCcw className="w-3 h-3" />
          Reset View
        </button>
      </div>

      {/* Dedicated WebGL Mount */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Collapsible Bottom Control Dock (no backdrop-filter over WebGL) */}
      <div className="absolute bottom-3 left-3 right-3 z-10 flex flex-col items-center pointer-events-none">
        {controlsOpen && (
          <div
            className="pointer-events-auto w-full max-w-xl p-3 border shadow-lg mb-2 space-y-2.5"
            style={{
              backgroundColor: palette.surface,
              borderColor: palette.border,
              borderRadius: 'var(--lum-radius)',
              color: palette.ink,
            }}
          >
            {allowStyleChanges && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                {THREE_D_MODEL_OPTIONS.map((m) => {
                  const active = modelStyle === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onChangeModelStyle?.(m.id)}
                      className="px-2.5 py-1 text-[11px] font-medium rounded transition-colors"
                      style={
                        active
                          ? { backgroundColor: accentColor, color: '#FFFFFF' }
                          : {
                              backgroundColor: palette.surfaceAlt,
                              color: palette.inkMuted,
                            }
                      }
                    >
                      {m.label.split(' ')[0]}
                    </button>
                  );
                })}
                </div>

                <div className="flex items-center gap-1.5">
                {THREE_D_FINISH_OPTIONS.map((fin) => {
                  const active = metalFinish === fin.id;
                  return (
                    <button
                      key={fin.id}
                      type="button"
                      title={fin.label}
                      onClick={() => onChangeMetalFinish?.(fin.id)}
                      className="w-5 h-5 rounded-full border transition-transform"
                      style={{
                        background: `linear-gradient(135deg, ${fin.primaryHex}, ${fin.secondaryHex})`,
                        borderColor: active ? accentColor : palette.border,
                        transform: active ? 'scale(1.18)' : 'scale(1)',
                      }}
                    />
                  );
                })}
                </div>
              </div>
            )}

            {/* Row 2: Exploded Anatomy Slider + Lighting & Orbit */}
            <div
              className="pt-2 border-t flex flex-wrap items-center justify-between gap-3"
              style={{ borderColor: palette.border }}
            >
              <label className="flex items-center gap-2 text-[11px] font-medium flex-1 min-w-[160px]">
                <Layers className="w-3.5 h-3.5 shrink-0" style={{ color: palette.warm }} />
                <span className="whitespace-nowrap">Anatomy</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={explodedRatio}
                  onChange={(e) => setExplodedRatio(Number(e.target.value))}
                  className="w-full accent-[#B45309]"
                />
              </label>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setLightingMood((prev) =>
                      prev === 'golden' ? 'studio' : prev === 'studio' ? 'gala' : 'golden',
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border rounded"
                  style={{
                    borderColor: palette.border,
                    backgroundColor: palette.surfaceAlt,
                  }}
                >
                  <Sun className="w-3 h-3" style={{ color: palette.warm }} />
                  {lightingMood === 'golden'
                    ? 'Golden'
                    : lightingMood === 'studio'
                      ? 'Studio'
                      : 'Gala'}
                </button>

                <button
                  type="button"
                  onClick={() => setAutoRotate((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium border rounded"
                  style={{
                    borderColor: palette.border,
                    backgroundColor: palette.surfaceAlt,
                  }}
                >
                  {autoRotate ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  {autoRotate ? 'Orbiting' : 'Paused'}
                </button>
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setControlsOpen((v) => !v)}
          className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium border rounded-md shadow-sm transition-colors"
          style={{
            backgroundColor: palette.surface,
            borderColor: palette.border,
            color: palette.ink,
          }}
        >
          {controlsOpen ? (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              Hide Controls
            </>
          ) : (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              3D Studio Controls
            </>
          )}
        </button>
      </div>
    </div>
  );
}
