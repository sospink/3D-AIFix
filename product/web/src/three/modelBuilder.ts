import * as THREE from 'three';
import { computePenHolderRimY } from './viewportMath';
import { buildLocalModel } from './localModels';

export interface BuiltRepairModel {
  root: THREE.Group;
  observedGroup: THREE.Group;
  patchGroup: THREE.Group;
  boundaryGroup: THREE.Group;
  wireframeGroup: THREE.Group;
  measureGroup: THREE.Group;
  openingHighlight: THREE.Object3D;
  baseHighlight: THREE.Object3D;
  interactables: THREE.Object3D[];
  observedMaterials: THREE.MeshStandardMaterial[];
  patchMaterials: THREE.MeshPhysicalMaterial[];
  boundaryMaterials: THREE.MeshStandardMaterial[];
  dispose: () => void;
}

/**
 * Helper to build an indexed BufferGeometry from a regular parametric surface grid
 * of (uSteps+1) x (vSteps+1) points with optional per-vertex ambient occlusion shade.
 */
function buildParametricQuadGrid(
  uSteps: number,
  vSteps: number,
  sample: (u: number, v: number) => [number, number, number],
  flipWinding = false,
  shadeFn?: (u: number, v: number) => number
): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let iu = 0; iu <= uSteps; iu++) {
    const u = iu / uSteps;
    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps;
      const [x, y, z] = sample(u, v);
      positions.push(x, y, z);
      uvs.push(u, v);
      if (shadeFn) {
        const s = shadeFn(u, v);
        colors.push(s, s, s);
      }
    }
  }

  const stride = vSteps + 1;
  for (let iu = 0; iu < uSteps; iu++) {
    for (let iv = 0; iv < vSteps; iv++) {
      const a = iu * stride + iv;
      const b = (iu + 1) * stride + iv;
      const c = (iu + 1) * stride + (iv + 1);
      const d = iu * stride + (iv + 1);
      if (flipWinding) {
        indices.push(a, c, b, a, d, c);
      } else {
        indices.push(a, b, c, a, c, d);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (shadeFn) {
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createMeasurementBar(
  a: THREE.Vector3,
  b: THREE.Vector3,
  tickDir: THREE.Vector3,
  color = '#8BC7E8'
): THREE.LineSegments {
  const tickLen = 0.14;
  const t = tickDir.clone().normalize().multiplyScalar(tickLen);
  const pts = [
    a.clone(),
    b.clone(),
    a.clone().sub(t),
    a.clone().add(t),
    b.clone().sub(t),
    b.clone().add(t),
  ];
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 });
  return new THREE.LineSegments(geo, mat);
}

/**
 * Builds the primary hero asset: HOLDER-002 (Ø56 × H80 mm cylindrical pen holder)
 * with realistic thick ceramic walls, inner hollow cavity with AO depth, chamfered base,
 * chipped rim cross-section defect (B-01 / R-01), complementary amber patch,
 * and crisp thin coral 3D contour line.
 */
function buildPenHolderModel(bumpMap: THREE.Texture): BuiltRepairModel {
  const root = new THREE.Group();
  const observedGroup = new THREE.Group();
  const patchGroup = new THREE.Group();
  const boundaryGroup = new THREE.Group();
  const wireframeGroup = new THREE.Group();
  const measureGroup = new THREE.Group();
  const interactables: THREE.Object3D[] = [];

  const R_OUT = 1.4; // 28 mm -> Ø 56 mm
  const R_IN = 1.13; // 22.6 mm -> 5.4 mm crisp visible wall thickness
  const H_FULL = 4.0; // 80 mm
  const BASE_H = 0.36; // 7.2 mm solid floor
  const CHAMFER_H = 0.12;
  const NOTCH_START = 0.24; // Front-right azimuth facing 3/4 camera
  const NOTCH_END = 1.26;
  const NOTCH_DEPTH = 1.14; // ~22.8 mm deep chipped rim
  const SEGS = 128;

  // Materials — matte warm-gray stoneware with sculpted roughness & vertex AO
  const outerMat = new THREE.MeshStandardMaterial({
    color: '#CBC6BC',
    roughness: 0.74,
    metalness: 0.04,
    bumpMap,
    bumpScale: 0.018,
    vertexColors: true,
    side: THREE.DoubleSide,
  });

  const rimMat = new THREE.MeshStandardMaterial({
    color: '#D2CDC3',
    roughness: 0.68,
    metalness: 0.04,
    bumpMap,
    bumpScale: 0.014,
    side: THREE.DoubleSide,
  });

  const innerMat = new THREE.MeshStandardMaterial({
    color: '#BDB8AE',
    roughness: 0.88,
    metalness: 0.02,
    bumpMap,
    bumpScale: 0.014,
    vertexColors: true,
    side: THREE.DoubleSide,
  });

  const innerFloorMat = new THREE.MeshStandardMaterial({
    color: '#635F58',
    roughness: 0.94,
    metalness: 0.01,
    bumpMap,
    bumpScale: 0.016,
  });

  const fractureMat = new THREE.MeshStandardMaterial({
    color: '#9F998D',
    roughness: 0.96,
    metalness: 0.01,
    bumpMap,
    bumpScale: 0.042,
    side: THREE.DoubleSide,
  });

  const baseMat = new THREE.MeshStandardMaterial({
    color: '#B8B3A9',
    roughness: 0.72,
    metalness: 0.05,
    bumpMap,
    bumpScale: 0.012,
    side: THREE.DoubleSide,
  });

  const observedMaterials = [outerMat, rimMat, innerMat, innerFloorMat, fractureMat, baseMat];

  const rimAt = (theta: number) =>
    computePenHolderRimY(theta, H_FULL, NOTCH_START, NOTCH_END, NOTCH_DEPTH);

  // 1. Outer cylindrical wall with subtle bottom contact AO
  const outerWallGeo = buildParametricQuadGrid(
    SEGS,
    14,
    (u, v) => {
      const theta = u * Math.PI * 2;
      const topY = rimAt(theta);
      const y = CHAMFER_H + v * (topY - CHAMFER_H);
      return [R_OUT * Math.sin(theta), y, R_OUT * Math.cos(theta)];
    },
    false,
    (_u, v) => 0.86 + 0.14 * Math.min(1, v / 0.22)
  );
  const outerWallMesh = new THREE.Mesh(outerWallGeo, outerMat);
  outerWallMesh.castShadow = true;
  outerWallMesh.receiveShadow = true;
  observedGroup.add(outerWallMesh);

  // 2. Bottom chamfered foot ring (sits flush at y=0)
  const footChamferGeo = buildParametricQuadGrid(SEGS, 3, (u, v) => {
    const theta = u * Math.PI * 2;
    const y = v * CHAMFER_H;
    const r = THREE.MathUtils.lerp(R_OUT - 0.1, R_OUT, v);
    return [r * Math.sin(theta), y, r * Math.cos(theta)];
  });
  const footChamferMesh = new THREE.Mesh(footChamferGeo, baseMat);
  footChamferMesh.castShadow = true;
  footChamferMesh.receiveShadow = true;
  footChamferMesh.userData.regionId = 'F-01';
  observedGroup.add(footChamferMesh);
  interactables.push(footChamferMesh);

  // Bottom solid disc at y=0
  const bottomDiscGeo = new THREE.CircleGeometry(R_OUT - 0.1, 64);
  bottomDiscGeo.rotateX(Math.PI / 2);
  const bottomDiscMesh = new THREE.Mesh(bottomDiscGeo, baseMat);
  bottomDiscMesh.position.y = 0.002;
  bottomDiscMesh.userData.regionId = 'F-01';
  observedGroup.add(bottomDiscMesh);

  // 3. Inner hollow wall with realistic cavity ambient occlusion gradient (dark bottom -> lit rim)
  const innerWallGeo = buildParametricQuadGrid(
    SEGS,
    14,
    (u, v) => {
      const theta = u * Math.PI * 2;
      const topY = rimAt(theta);
      const y = BASE_H + v * (topY - BASE_H);
      return [R_IN * Math.sin(theta), y, R_IN * Math.cos(theta)];
    },
    true,
    (_u, v) => 0.44 + 0.56 * Math.pow(v, 0.72)
  );
  const innerWallMesh = new THREE.Mesh(innerWallGeo, innerMat);
  innerWallMesh.castShadow = true;
  innerWallMesh.receiveShadow = true;
  observedGroup.add(innerWallMesh);

  // Inner floor disc at y = BASE_H (deep cavity shade)
  const innerFloorGeo = new THREE.CircleGeometry(R_IN + 0.005, 64);
  innerFloorGeo.rotateX(-Math.PI / 2);
  const innerFloorMesh = new THREE.Mesh(innerFloorGeo, innerFloorMat);
  innerFloorMesh.position.y = BASE_H;
  innerFloorMesh.receiveShadow = true;
  observedGroup.add(innerFloorMesh);

  // 4. Top intact rim cap (outside the defect arc: NOTCH_END .. 2PI + NOTCH_START)
  const intactArcSpan = Math.PI * 2 - (NOTCH_END - NOTCH_START);
  const intactRimGeo = buildParametricQuadGrid(
    96,
    4,
    (u, v) => {
      const theta = NOTCH_END + u * intactArcSpan;
      const r = THREE.MathUtils.lerp(R_IN, R_OUT, v);
      const bevelY = Math.sin(v * Math.PI) * 0.026;
      return [r * Math.sin(theta), H_FULL + bevelY, r * Math.cos(theta)];
    },
    true
  );
  const intactRimMesh = new THREE.Mesh(intactRimGeo, rimMat);
  intactRimMesh.castShadow = true;
  intactRimMesh.receiveShadow = true;
  intactRimMesh.userData.regionId = 'O-01';
  observedGroup.add(intactRimMesh);
  interactables.push(intactRimMesh);

  // 5. Exposed fracture cross-section face along defect B-01 (clearly reveals ceramic wall thickness!)
  const fractureFaceGeo = buildParametricQuadGrid(
    48,
    4,
    (u, v) => {
      const theta = THREE.MathUtils.lerp(NOTCH_START, NOTCH_END, u);
      const r = THREE.MathUtils.lerp(R_IN, R_OUT, v);
      const microStep = Math.sin(u * Math.PI * 11) * 0.015 + (v - 0.5) * 0.032;
      const y = rimAt(theta) + microStep;
      return [r * Math.sin(theta), y, r * Math.cos(theta)];
    },
    true
  );
  const fractureFaceMesh = new THREE.Mesh(fractureFaceGeo, fractureMat);
  fractureFaceMesh.castShadow = true;
  fractureFaceMesh.receiveShadow = true;
  fractureFaceMesh.userData.regionId = 'R-01';
  observedGroup.add(fractureFaceMesh);
  interactables.push(fractureFaceMesh);

  // Wireframe overlay for observed geometry
  const wireMat = new THREE.MeshBasicMaterial({
    color: '#8BC7E8',
    wireframe: true,
    transparent: true,
    opacity: 0.24,
  });
  const outerWire = new THREE.Mesh(outerWallGeo, wireMat);
  outerWire.scale.set(1.003, 1.001, 1.003);
  const innerWire = new THREE.Mesh(innerWallGeo, wireMat);
  innerWire.scale.set(0.996, 1.001, 0.996);
  wireframeGroup.add(outerWire, innerWire);

  // 6. Complementary Translucent Amber Patch Mesh (fills defect from rimAt(theta) up to H_FULL)
  const patchMat = new THREE.MeshPhysicalMaterial({
    color: '#E7A246',
    emissive: '#3D2207',
    emissiveIntensity: 0.22,
    roughness: 0.28,
    metalness: 0.04,
    clearcoat: 0.36,
    clearcoatRoughness: 0.28,
    transparent: true,
    opacity: 0.62,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const patchMaterials = [patchMat];

  const patchOuterGeo = buildParametricQuadGrid(44, 8, (u, v) => {
    const theta = THREE.MathUtils.lerp(NOTCH_START, NOTCH_END, u);
    const botY = rimAt(theta);
    const y = THREE.MathUtils.lerp(botY, H_FULL, v);
    const r = R_OUT + 0.005;
    return [r * Math.sin(theta), y, r * Math.cos(theta)];
  });
  const patchInnerGeo = buildParametricQuadGrid(
    44,
    8,
    (u, v) => {
      const theta = THREE.MathUtils.lerp(NOTCH_START, NOTCH_END, u);
      const botY = rimAt(theta);
      const y = THREE.MathUtils.lerp(botY, H_FULL, v);
      const r = R_IN - 0.005;
      return [r * Math.sin(theta), y, r * Math.cos(theta)];
    },
    true
  );
  const patchTopGeo = buildParametricQuadGrid(
    44,
    3,
    (u, v) => {
      const theta = THREE.MathUtils.lerp(NOTCH_START, NOTCH_END, u);
      const r = THREE.MathUtils.lerp(R_IN - 0.005, R_OUT + 0.005, v);
      const bevelY = Math.sin(v * Math.PI) * 0.026;
      return [r * Math.sin(theta), H_FULL + bevelY, r * Math.cos(theta)];
    },
    true
  );

  const patchOuterMesh = new THREE.Mesh(patchOuterGeo, patchMat);
  const patchInnerMesh = new THREE.Mesh(patchInnerGeo, patchMat);
  const patchTopMesh = new THREE.Mesh(patchTopGeo, patchMat);
  patchOuterMesh.userData.regionId = 'R-01';
  patchInnerMesh.userData.regionId = 'R-01';
  patchTopMesh.userData.regionId = 'R-01';
  patchOuterMesh.renderOrder = 3;
  patchInnerMesh.renderOrder = 3;
  patchTopMesh.renderOrder = 3;
  patchGroup.add(patchOuterMesh, patchInnerMesh, patchTopMesh);
  interactables.push(patchOuterMesh, patchTopMesh);

  // Amber patch top crisp rim edge line
  const patchEdgeMat = new THREE.LineBasicMaterial({
    color: '#F5C47C',
    transparent: true,
    opacity: 0.78,
  });
  const patchTopOuterPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 44; i++) {
    const theta = THREE.MathUtils.lerp(NOTCH_START, NOTCH_END, i / 44);
    patchTopOuterPts.push(
      new THREE.Vector3(
        (R_OUT + 0.008) * Math.sin(theta),
        H_FULL + 0.008,
        (R_OUT + 0.008) * Math.cos(theta)
      )
    );
  }
  const patchTopEdgeLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(patchTopOuterPts),
    patchEdgeMat
  );
  patchGroup.add(patchTopEdgeLine);

  // 7. Coral Problem Boundary Contour (B-01) — crisp thin 3D coral wire along outer + inner fracture edge
  const boundaryMat = new THREE.MeshStandardMaterial({
    color: '#E87368',
    emissive: '#F28F85',
    emissiveIntensity: 0.28,
    roughness: 0.4,
    metalness: 0.0,
  });
  const boundaryMaterials = [boundaryMat];

  const outerBoundaryPts: THREE.Vector3[] = [];
  const innerBoundaryPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 52; i++) {
    const theta = THREE.MathUtils.lerp(NOTCH_START, NOTCH_END, i / 52);
    const y = rimAt(theta) + 0.008;
    outerBoundaryPts.push(
      new THREE.Vector3((R_OUT + 0.013) * Math.sin(theta), y, (R_OUT + 0.013) * Math.cos(theta))
    );
    innerBoundaryPts.push(
      new THREE.Vector3((R_IN - 0.011) * Math.sin(theta), y, (R_IN - 0.011) * Math.cos(theta))
    );
  }
  const outerCurve = new THREE.CatmullRomCurve3(outerBoundaryPts);
  const innerCurve = new THREE.CatmullRomCurve3(innerBoundaryPts);
  const outerTube = new THREE.Mesh(
    new THREE.TubeGeometry(outerCurve, 72, 0.011, 8, false),
    boundaryMat
  );
  const innerTube = new THREE.Mesh(
    new THREE.TubeGeometry(innerCurve, 72, 0.0085, 8, false),
    boundaryMat
  );
  outerTube.userData.regionId = 'R-01';
  outerTube.renderOrder = 4;
  innerTube.renderOrder = 4;
  boundaryGroup.add(outerTube, innerTube);
  interactables.push(outerTube);

  // Invisible generous hit proxy over defect region R-01 for effortless clicking
  const hitProxyMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitProxyMesh = new THREE.Mesh(patchOuterGeo, hitProxyMat);
  hitProxyMesh.scale.set(1.04, 1.02, 1.04);
  hitProxyMesh.userData.regionId = 'R-01';
  root.add(hitProxyMesh);
  interactables.push(hitProxyMesh);

  // 8. Region selection highlights for O-01 (natural opening) and F-01 (protected base)
  const openingRingGeo = new THREE.TorusGeometry((R_IN + R_OUT) / 2, 0.018, 10, 80);
  openingRingGeo.rotateX(Math.PI / 2);
  const openingRingMat = new THREE.MeshBasicMaterial({
    color: '#8BC7E8',
    transparent: true,
    opacity: 0.85,
  });
  const openingHighlight = new THREE.Mesh(openingRingGeo, openingRingMat);
  openingHighlight.position.y = H_FULL + 0.04;
  openingHighlight.visible = false;
  root.add(openingHighlight);

  const baseRingGeo = new THREE.TorusGeometry(R_OUT + 0.03, 0.018, 10, 80);
  baseRingGeo.rotateX(Math.PI / 2);
  const baseRingMat = new THREE.MeshBasicMaterial({
    color: '#85D4AE',
    transparent: true,
    opacity: 0.85,
  });
  const baseHighlight = new THREE.Mesh(baseRingGeo, baseRingMat);
  baseHighlight.position.y = 0.05;
  baseHighlight.visible = false;
  root.add(baseHighlight);

  // 9. 3D Measurement Dimension Lines (Ø 56.0 mm & H 80.0 mm)
  const diamBar = createMeasurementBar(
    new THREE.Vector3(-R_OUT, 0.03, R_OUT + 0.45),
    new THREE.Vector3(R_OUT, 0.03, R_OUT + 0.45),
    new THREE.Vector3(0, 0, 1)
  );
  const heightBar = createMeasurementBar(
    new THREE.Vector3(-R_OUT - 0.5, 0.0, 0),
    new THREE.Vector3(-R_OUT - 0.5, H_FULL, 0),
    new THREE.Vector3(1, 0, 0)
  );
  const notchBar = createMeasurementBar(
    new THREE.Vector3((R_OUT + 0.35) * Math.sin(0.73), H_FULL - NOTCH_DEPTH, (R_OUT + 0.35) * Math.cos(0.73)),
    new THREE.Vector3((R_OUT + 0.35) * Math.sin(0.73), H_FULL, (R_OUT + 0.35) * Math.cos(0.73)),
    new THREE.Vector3(Math.sin(0.73), 0, Math.cos(0.73)),
    '#EDB263'
  );
  measureGroup.add(diamBar, heightBar, notchBar);
  measureGroup.visible = false;

  root.add(observedGroup, patchGroup, boundaryGroup, wireframeGroup, measureGroup);

  return {
    root,
    observedGroup,
    patchGroup,
    boundaryGroup,
    wireframeGroup,
    measureGroup,
    openingHighlight,
    baseHighlight,
    interactables,
    observedMaterials,
    patchMaterials,
    boundaryMaterials,
    dispose: () => {
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
    },
  };
}

/**
 * Builds secondary assets (LID-001, WEIGHT-003, CONTROL-004) as composite multi-part
 * 3D geometries grounded at y=0 with authentic warm gray body, amber patch, and coral defect boundary.
 */
function buildSecondaryAssetModel(
  assetId: string,
  bumpMap: THREE.Texture
): BuiltRepairModel {
  const root = new THREE.Group();
  const observedGroup = new THREE.Group();
  const patchGroup = new THREE.Group();
  const boundaryGroup = new THREE.Group();
  const wireframeGroup = new THREE.Group();
  const measureGroup = new THREE.Group();
  const interactables: THREE.Object3D[] = [];

  const mainMat = new THREE.MeshStandardMaterial({
    color: '#D8D4CA',
    roughness: 0.74,
    metalness: 0.05,
    bumpMap,
    bumpScale: 0.014,
    side: THREE.DoubleSide,
  });
  const detailMat = new THREE.MeshStandardMaterial({
    color: '#C5C0B6',
    roughness: 0.88,
    metalness: 0.02,
    bumpMap,
    bumpScale: 0.018,
  });
  const patchMat = new THREE.MeshPhysicalMaterial({
    color: '#EDB263',
    emissive: '#3D2912',
    emissiveIntensity: 0.22,
    roughness: 0.34,
    metalness: 0.06,
    clearcoat: 0.25,
    transparent: true,
    opacity: 0.65,
    side: THREE.DoubleSide,
  });
  const boundaryMat = new THREE.MeshStandardMaterial({
    color: '#F28F85',
    emissive: '#F28F85',
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });
  const wireMat = new THREE.MeshBasicMaterial({
    color: '#8BC7E8',
    wireframe: true,
    transparent: true,
    opacity: 0.22,
  });

  if (assetId === 'LID-001') {
    // Storage Box Lid with raised outer rim and missing front-right corner
    const shape = new THREE.Shape();
    shape.moveTo(-2.1, -1.5);
    shape.lineTo(2.1, -1.5);
    shape.lineTo(2.1, 0.45);
    shape.lineTo(1.15, 0.55);
    shape.lineTo(0.85, 1.5);
    shape.lineTo(-2.1, 1.5);
    shape.closePath();

    const lidGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.32,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 3,
    });
    lidGeo.rotateX(-Math.PI / 2);
    const lidMesh = new THREE.Mesh(lidGeo, mainMat);
    lidMesh.position.y = 0.08;
    lidMesh.castShadow = true;
    lidMesh.receiveShadow = true;
    observedGroup.add(lidMesh);

    const innerRecess = new THREE.Mesh(new THREE.BoxGeometry(3.5, 0.14, 2.3), detailMat);
    innerRecess.position.set(-0.15, 0.42, -0.1);
    innerRecess.castShadow = true;
    observedGroup.add(innerRecess);

    // Amber corner patch
    const patchShape = new THREE.Shape();
    patchShape.moveTo(0.85, 1.5);
    patchShape.lineTo(1.15, 0.55);
    patchShape.lineTo(2.1, 0.45);
    patchShape.lineTo(2.1, 1.5);
    patchShape.closePath();
    const patchGeo = new THREE.ExtrudeGeometry(patchShape, {
      depth: 0.32,
      bevelEnabled: true,
      bevelThickness: 0.05,
      bevelSize: 0.05,
      bevelSegments: 2,
    });
    patchGeo.rotateX(-Math.PI / 2);
    const patchMesh = new THREE.Mesh(patchGeo, patchMat);
    patchMesh.position.y = 0.08;
    patchMesh.userData.regionId = 'R-01';
    patchGroup.add(patchMesh);
    interactables.push(patchMesh);

    const bPts = [
      new THREE.Vector3(0.85, 0.45, -1.5),
      new THREE.Vector3(1.15, 0.45, -0.55),
      new THREE.Vector3(2.1, 0.45, -0.45),
    ];
    // Mirror z because rotateX(-PI/2) maps shape +y to -z
    const bPtsFront = [
      new THREE.Vector3(0.85, 0.45, -1.5),
      new THREE.Vector3(1.15, 0.45, -0.55),
      new THREE.Vector3(2.1, 0.45, -0.45),
    ];
    void bPts;
    const bTube = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bPtsFront), 32, 0.025, 8, false),
      boundaryMat
    );
    boundaryGroup.add(bTube);
    wireframeGroup.add(new THREE.Mesh(lidGeo, wireMat).translateY(0.08));
  } else if (assetId === 'WEIGHT-003') {
    // Elliptical paperweight with shoulder chip
    const bodyGeo = new THREE.SphereGeometry(1.65, 48, 32, 0, Math.PI * 2, 0, Math.PI * 0.62);
    bodyGeo.scale(1.18, 0.95, 0.88);
    const bodyMesh = new THREE.Mesh(bodyGeo, mainMat);
    bodyMesh.position.y = 0.55;
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    observedGroup.add(bodyMesh);

    const basePlinth = new THREE.Mesh(new THREE.CylinderGeometry(1.75, 1.82, 0.56, 48), detailMat);
    basePlinth.scale.set(1.06, 1, 0.8);
    basePlinth.position.y = 0.28;
    basePlinth.castShadow = true;
    basePlinth.receiveShadow = true;
    basePlinth.userData.regionId = 'F-01';
    observedGroup.add(basePlinth);
    interactables.push(basePlinth);

    const patchGeo = new THREE.SphereGeometry(1.67, 28, 18, 0.35, 1.0, 0.35, 0.72);
    patchGeo.scale(1.18, 0.95, 0.88);
    const patchMesh = new THREE.Mesh(patchGeo, patchMat);
    patchMesh.position.y = 0.55;
    patchMesh.userData.regionId = 'R-01';
    patchGroup.add(patchMesh);
    interactables.push(patchMesh);

    const bPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 24; i++) {
      const a = 0.35 + (i / 24) * 1.0;
      bPts.push(new THREE.Vector3(Math.sin(a) * 1.45, 1.55 + Math.sin(i * 0.26) * 0.2, Math.cos(a) * 1.12));
    }
    boundaryGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bPts), 36, 0.024, 8, false), boundaryMat)
    );
    const wMesh = new THREE.Mesh(bodyGeo, wireMat);
    wMesh.position.y = 0.55;
    wireframeGroup.add(wMesh);
  } else {
    // CONTROL-004: Asymmetric sculpted control object with misaligned symmetry patch
    const baseBlock = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.55, 1.9), detailMat);
    baseBlock.position.y = 0.275;
    baseBlock.castShadow = true;
    baseBlock.receiveShadow = true;
    baseBlock.userData.regionId = 'F-01';
    observedGroup.add(baseBlock);
    interactables.push(baseBlock);

    const tallSide = new THREE.Mesh(new THREE.BoxGeometry(1.3, 2.2, 1.8), mainMat);
    tallSide.position.set(-0.72, 1.55, 0);
    tallSide.castShadow = true;
    tallSide.receiveShadow = true;
    observedGroup.add(tallSide);

    const slopedWing = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.9, 1.55, 32), mainMat);
    slopedWing.position.set(0.68, 1.25, -0.15);
    slopedWing.castShadow = true;
    slopedWing.receiveShadow = true;
    observedGroup.add(slopedWing);

    // Oversized symmetric patch (visually explains why P95 error is high!)
    const patchMesh = new THREE.Mesh(new THREE.BoxGeometry(1.25, 2.1, 1.75), patchMat);
    patchMesh.position.set(0.74, 1.56, 0.02);
    patchMesh.userData.regionId = 'R-01';
    patchGroup.add(patchMesh);
    interactables.push(patchMesh);

    const bPts = [
      new THREE.Vector3(0.12, 0.58, 0.88),
      new THREE.Vector3(0.12, 2.55, 0.88),
      new THREE.Vector3(1.32, 2.55, 0.88),
      new THREE.Vector3(1.32, 0.58, 0.88),
    ];
    boundaryGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bPts), 32, 0.025, 8, false), boundaryMat)
    );
    const wMesh = new THREE.Mesh(tallSide.geometry, wireMat);
    wMesh.position.copy(tallSide.position);
    wireframeGroup.add(wMesh);
  }

  const openingHighlight = new THREE.Object3D();
  const baseHighlight = new THREE.Mesh(
    new THREE.TorusGeometry(1.9, 0.02, 8, 64).rotateX(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#85D4AE', transparent: true, opacity: 0.8 })
  );
  baseHighlight.position.y = 0.06;
  baseHighlight.visible = false;
  root.add(openingHighlight, baseHighlight);

  const widthBar = createMeasurementBar(
    new THREE.Vector3(-2.0, 0.04, 1.9),
    new THREE.Vector3(2.0, 0.04, 1.9),
    new THREE.Vector3(0, 0, 1)
  );
  measureGroup.add(widthBar);
  measureGroup.visible = false;

  root.add(observedGroup, patchGroup, boundaryGroup, wireframeGroup, measureGroup);

  return {
    root,
    observedGroup,
    patchGroup,
    boundaryGroup,
    wireframeGroup,
    measureGroup,
    openingHighlight,
    baseHighlight,
    interactables,
    observedMaterials: [mainMat, detailMat],
    patchMaterials: [patchMat],
    boundaryMaterials: [boundaryMat],
    dispose: () => {
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).geometry) {
          (obj as THREE.Mesh).geometry.dispose();
        }
        const mat = (obj as THREE.Mesh).material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else if (mat) mat.dispose();
      });
    },
  };
}

export function buildRepairModelForAsset(
  assetId: string,
  bumpMap: THREE.Texture
): BuiltRepairModel {
  const local = buildLocalModel(assetId);
  if (local) return local;
  if (assetId === 'LID-001' || assetId === 'WEIGHT-003' || assetId === 'CONTROL-004') {
    return buildSecondaryAssetModel(assetId, bumpMap);
  }
  if (assetId === 'HOLDER-002') return buildPenHolderModel(bumpMap);
  throw new Error('模型不存在，请重新导入本地文件。');
}
