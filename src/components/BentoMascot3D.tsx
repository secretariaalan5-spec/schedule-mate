import { useEffect, useRef } from "react";
import * as THREE from "three";
import { cn } from "@/lib/utils";
import { BentoMiniBadge } from "@/components/LumaMascot";
import {
  normalizeExpression,
  pickNextIdleExpression,
  resolveExpressionPose,
  type BentoExpression,
  type LumaMood,
} from "@/lib/bentoExpressions";

interface BentoMascot3DProps {
  mood: LumaMood;
  secondaryMood?: LumaMood | null;
  isTalking?: boolean;
  px: number;
  interactive: boolean;
  onClickCharacter?: () => void;
  className?: string;
}

function canUseWebGL(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return !!(
      window.WebGLRenderingContext &&
      (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}

/** Frame-rate independent exponential smoothing (no abrupt transitions). */
function damp(current: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.lerp(current, target, 1 - Math.exp(-lambda * dt));
}

/**
 * Builds a chunky 3D white cartoon gloved hand (palm + cuff + thumb + 3 chubby fingers).
 */
function buildCartoonGloveHand(
  side: "left" | "right",
  gloveMat: THREE.Material,
): { group: THREE.Group; geometries: THREE.BufferGeometry[] } {
  const dir = side === "left" ? 1 : -1;
  const geometries: THREE.BufferGeometry[] = [];
  const hand = new THREE.Group();

  const palmGeo = new THREE.SphereGeometry(0.19, 24, 24);
  geometries.push(palmGeo);
  const palm = new THREE.Mesh(palmGeo, gloveMat);
  palm.scale.set(1.05, 1.12, 0.78);
  hand.add(palm);

  const cuffGeo = new THREE.TorusGeometry(0.12, 0.045, 12, 24);
  geometries.push(cuffGeo);
  const cuff = new THREE.Mesh(cuffGeo, gloveMat);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.set(0, -0.18, -0.02);
  hand.add(cuff);

  const thumbGeo = new THREE.CapsuleGeometry(0.062, 0.11, 10, 14);
  geometries.push(thumbGeo);
  const thumb = new THREE.Mesh(thumbGeo, gloveMat);
  thumb.position.set(dir * 0.14, 0.05, 0.08);
  thumb.rotation.z = dir * -0.65;
  thumb.rotation.x = 0.35;
  hand.add(thumb);

  const fingerOffsets = [
    { x: dir * 0.08, y: 0.19, z: 0.04, rotZ: dir * -0.14, len: 0.13 },
    { x: 0, y: 0.21, z: 0.05, rotZ: 0, len: 0.145 },
    { x: dir * -0.085, y: 0.18, z: 0.03, rotZ: dir * 0.16, len: 0.12 },
  ];

  for (const f of fingerOffsets) {
    const fGeo = new THREE.CapsuleGeometry(0.058, f.len, 10, 14);
    geometries.push(fGeo);
    const finger = new THREE.Mesh(fGeo, gloveMat);
    finger.position.set(f.x, f.y, f.z);
    finger.rotation.z = f.rotZ;
    finger.rotation.x = 0.42;
    hand.add(finger);
  }

  return { group: hand, geometries };
}

/**
 * Lazy-loaded Three.js WebGL renderer for Bento 3D.
 * Implements 16+ combinable expressions, independent eyes & eyebrows,
 * multi-shape mouths, jumps/sways/tilts/spins/breathing/squash-stretch,
 * and smooth pointer & click reactions.
 */
export default function BentoMascot3D({
  mood,
  secondaryMood = null,
  isTalking = false,
  px,
  interactive,
  onClickCharacter,
  className,
}: BentoMascot3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const moodRef = useRef<LumaMood>(mood);
  const secondaryMoodRef = useRef<LumaMood | null>(secondaryMood);
  const isTalkingRef = useRef<boolean>(isTalking);
  const moodChangedAtRef = useRef<number>(typeof performance !== "undefined" ? performance.now() : 0);
  const spinVelocityRef = useRef<number>(0);
  const hopImpulseRef = useRef<number>(0);

  if (moodRef.current !== mood) {
    moodRef.current = mood;
    moodChangedAtRef.current = typeof performance !== "undefined" ? performance.now() : 0;
    const pose = resolveExpressionPose(mood, secondaryMood);
    if (pose.spinImpulse) {
      spinVelocityRef.current = Math.PI * 2;
    }
    if (pose.hopAmp > 0.04) {
      hopImpulseRef.current = 1.0;
    }
  }
  secondaryMoodRef.current = secondaryMood;
  isTalkingRef.current = isTalking;

  useEffect(() => {
    const host = containerRef.current;
    if (!host || !canUseWebGL()) return;

    const prefersReducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const disposableGeos: THREE.BufferGeometry[] = [];
    const disposableMats: THREE.Material[] = [];

    // Scene & Camera (with margin for waving/clasped gloved hands)
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 20);
    camera.position.set(0, -0.08, 5.45);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "low-power",
      });
    } catch {
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(px, px);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;

    host.innerHTML = "";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    host.appendChild(renderer.domElement);

    // 3-point studio lighting preserving Bento's iconic blue gradient
    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x07256e, 1.35);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.35);
    keyLight.position.set(-2.2, 2.9, 3.8);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.75);
    fillLight.position.set(2.6, -0.6, 2.4);
    scene.add(fillLight);

    const rimLight = new THREE.PointLight(0x60a5fa, 2.2, 10);
    rimLight.position.set(-1.4, 1.8, -2.2);
    scene.add(rimLight);

    // Character hierarchy: root (hops/sways/spins) -> headGroup (tilts/looks)
    const root = new THREE.Group();
    scene.add(root);

    const headGroup = new THREE.Group();
    headGroup.position.set(0.04, 0.08, 0);
    root.add(headGroup);

    // 1. Spherical Blue Body (with soft squash-and-stretch deformation)
    const bodyGeo = new THREE.SphereGeometry(0.96, 64, 64);
    disposableGeos.push(bodyGeo);
    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: 0x1873f2,
      roughness: 0.34,
      metalness: 0.02,
      clearcoat: 0.28,
      clearcoatRoughness: 0.36,
      sheen: 0.3,
      sheenColor: new THREE.Color(0x7cc4ff),
    });
    disposableMats.push(bodyMat);
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    headGroup.add(bodyMesh);

    // 2. Two Big Expressive Independent White Eyes
    const eyeWhiteGeo = new THREE.SphereGeometry(0.305, 36, 36);
    disposableGeos.push(eyeWhiteGeo);
    const eyeWhiteMat = new THREE.MeshPhysicalMaterial({
      color: 0xf8fbff,
      roughness: 0.18,
      metalness: 0.0,
      clearcoat: 0.65,
      clearcoatRoughness: 0.15,
    });
    disposableMats.push(eyeWhiteMat);

    const socketGeo = new THREE.SphereGeometry(0.322, 32, 32);
    disposableGeos.push(socketGeo);
    const socketMat = new THREE.MeshStandardMaterial({
      color: 0x0b4bb8,
      roughness: 0.5,
    });
    disposableMats.push(socketMat);

    const leftEyeAnchor = new THREE.Group();
    leftEyeAnchor.position.set(-0.265, 0.15, 0.82);
    leftEyeAnchor.rotation.y = -0.2;
    leftEyeAnchor.rotation.z = 0.05;
    headGroup.add(leftEyeAnchor);

    const rightEyeAnchor = new THREE.Group();
    rightEyeAnchor.position.set(0.265, 0.15, 0.82);
    rightEyeAnchor.rotation.y = 0.2;
    rightEyeAnchor.rotation.z = -0.05;
    headGroup.add(rightEyeAnchor);

    const leftSocket = new THREE.Mesh(socketGeo, socketMat);
    leftSocket.scale.set(0.88, 1.14, 0.36);
    leftSocket.position.z = -0.02;
    leftEyeAnchor.add(leftSocket);

    const rightSocket = new THREE.Mesh(socketGeo, socketMat);
    rightSocket.scale.set(0.88, 1.14, 0.36);
    rightSocket.position.z = -0.02;
    rightEyeAnchor.add(rightSocket);

    const leftEyeWhite = new THREE.Mesh(eyeWhiteGeo, eyeWhiteMat);
    leftEyeWhite.scale.set(0.86, 1.13, 0.42);
    leftEyeAnchor.add(leftEyeWhite);

    const rightEyeWhite = new THREE.Mesh(eyeWhiteGeo, eyeWhiteMat);
    rightEyeWhite.scale.set(0.86, 1.13, 0.42);
    rightEyeAnchor.add(rightEyeWhite);

    // Independent pupils + double catchlight
    const pupilGeo = new THREE.SphereGeometry(0.125, 24, 24);
    disposableGeos.push(pupilGeo);
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x050811 });
    disposableMats.push(pupilMat);

    const highlightGeo = new THREE.SphereGeometry(0.044, 16, 16);
    disposableGeos.push(highlightGeo);
    const highlightSmallGeo = new THREE.SphereGeometry(0.02, 12, 12);
    disposableGeos.push(highlightSmallGeo);
    const highlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    disposableMats.push(highlightMat);

    const leftPupil = new THREE.Mesh(pupilGeo, pupilMat);
    leftPupil.scale.set(0.88, 1.05, 0.35);
    leftPupil.position.set(0.02, -0.02, 0.12);
    leftEyeAnchor.add(leftPupil);

    const leftHighlight = new THREE.Mesh(highlightGeo, highlightMat);
    leftHighlight.position.set(-0.042, 0.052, 0.11);
    leftPupil.add(leftHighlight);

    const leftHighlight2 = new THREE.Mesh(highlightSmallGeo, highlightMat);
    leftHighlight2.position.set(0.038, -0.042, 0.11);
    leftPupil.add(leftHighlight2);

    const rightPupil = new THREE.Mesh(pupilGeo, pupilMat);
    rightPupil.scale.set(0.88, 1.05, 0.35);
    rightPupil.position.set(-0.02, -0.02, 0.12);
    rightEyeAnchor.add(rightPupil);

    const rightHighlight = new THREE.Mesh(highlightGeo, highlightMat);
    rightHighlight.position.set(-0.042, 0.052, 0.11);
    rightPupil.add(rightHighlight);

    const rightHighlight2 = new THREE.Mesh(highlightSmallGeo, highlightMat);
    rightHighlight2.position.set(0.038, -0.042, 0.11);
    rightPupil.add(rightHighlight2);

    // Independent Upper & Lower 3D Eyelids
    const upperLidGeo = new THREE.SphereGeometry(0.318, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.52);
    disposableGeos.push(upperLidGeo);
    const leftUpperLid = new THREE.Mesh(upperLidGeo, bodyMat);
    leftUpperLid.scale.set(0.89, 1.15, 0.48);
    leftUpperLid.rotation.x = -1.38;
    leftEyeAnchor.add(leftUpperLid);

    const rightUpperLid = new THREE.Mesh(upperLidGeo, bodyMat);
    rightUpperLid.scale.set(0.89, 1.15, 0.48);
    rightUpperLid.rotation.x = -1.38;
    rightEyeAnchor.add(rightUpperLid);

    const lowerLidGeo = new THREE.SphereGeometry(
      0.318,
      28,
      20,
      0,
      Math.PI * 2,
      Math.PI * 0.48,
      Math.PI * 0.52,
    );
    disposableGeos.push(lowerLidGeo);
    const leftLowerLid = new THREE.Mesh(lowerLidGeo, bodyMat);
    leftLowerLid.scale.set(0.89, 1.15, 0.48);
    leftLowerLid.rotation.x = 1.46;
    leftEyeAnchor.add(leftLowerLid);

    const rightLowerLid = new THREE.Mesh(lowerLidGeo, bodyMat);
    rightLowerLid.scale.set(0.89, 1.15, 0.48);
    rightLowerLid.rotation.x = 1.46;
    rightEyeAnchor.add(rightLowerLid);

    // Subtle Rosy Blush Cheeks
    const blushGeo = new THREE.SphereGeometry(0.11, 20, 20);
    disposableGeos.push(blushGeo);
    const blushMat = new THREE.MeshBasicMaterial({
      color: 0xfb7185,
      transparent: true,
      opacity: 0.0,
    });
    disposableMats.push(blushMat);

    const leftBlush = new THREE.Mesh(blushGeo, blushMat);
    leftBlush.position.set(-0.52, -0.14, 0.77);
    leftBlush.scale.set(1.25, 0.65, 0.25);
    leftBlush.rotation.y = -0.5;
    headGroup.add(leftBlush);

    const rightBlush = new THREE.Mesh(blushGeo, blushMat);
    rightBlush.position.set(0.52, -0.14, 0.77);
    rightBlush.scale.set(1.25, 0.65, 0.25);
    rightBlush.rotation.y = 0.5;
    headGroup.add(rightBlush);

    // 3. Movable Dark-Navy 3D Eyebrows
    const browGeo = new THREE.TorusGeometry(0.22, 0.038, 12, 28, Math.PI * 0.58);
    disposableGeos.push(browGeo);
    const browMat = new THREE.MeshStandardMaterial({
      color: 0x041b52,
      roughness: 0.38,
    });
    disposableMats.push(browMat);

    const leftBrow = new THREE.Mesh(browGeo, browMat);
    leftBrow.position.set(-0.28, 0.48, 0.72);
    leftBrow.rotation.z = Math.PI * 0.28;
    headGroup.add(leftBrow);

    const rightBrow = new THREE.Mesh(browGeo, browMat);
    rightBrow.position.set(0.28, 0.48, 0.72);
    rightBrow.rotation.z = Math.PI * 0.16;
    headGroup.add(rightBrow);

    // 4. Multi-Shape Expressive Mouth System (curve, open cavity + tongue, wavy tube, pursed)
    const mouthDarkMat = new THREE.MeshStandardMaterial({
      color: 0x04194a,
      roughness: 0.55,
    });
    disposableMats.push(mouthDarkMat);

    const tongueMat = new THREE.MeshStandardMaterial({
      color: 0xf43f5e,
      roughness: 0.45,
    });
    disposableMats.push(tongueMat);

    // 4a. Curved line mouth (smile, frown, smirk)
    const curveMouthGeo = new THREE.TorusGeometry(0.24, 0.036, 14, 32, Math.PI * 0.58);
    disposableGeos.push(curveMouthGeo);
    const curveMouth = new THREE.Mesh(curveMouthGeo, mouthDarkMat);
    headGroup.add(curveMouth);

    // 4b. Open mouth cavity + tongue (laugh, surprise O, scared, sleepy yawn, talking)
    const openMouthGroup = new THREE.Group();
    openMouthGroup.position.set(0, -0.34, 0.89);
    headGroup.add(openMouthGroup);

    const openCavityGeo = new THREE.SphereGeometry(0.175, 24, 24);
    disposableGeos.push(openCavityGeo);
    const openCavity = new THREE.Mesh(openCavityGeo, mouthDarkMat);
    openCavity.scale.set(1.0, 0.8, 0.25);
    openMouthGroup.add(openCavity);

    const tongueGeo = new THREE.SphereGeometry(0.098, 18, 18);
    disposableGeos.push(tongueGeo);
    const tongue = new THREE.Mesh(tongueGeo, tongueMat);
    tongue.position.set(0, -0.055, 0.025);
    tongue.scale.set(1.12, 0.65, 0.35);
    openMouthGroup.add(tongue);

    // 4c. Wavy / crooked 3D mouth (preocupado, confuso, desconfiado, envergonhado)
    const wavyPoints: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
      const u = (i / 16) * 2 - 1; // -1..1
      const x = u * 0.21;
      const y = Math.sin(u * Math.PI * 1.5) * 0.038;
      const z = -u * u * 0.04;
      wavyPoints.push(new THREE.Vector3(x, y, z));
    }
    const wavyCurve = new THREE.CatmullRomCurve3(wavyPoints);
    const wavyMouthGeo = new THREE.TubeGeometry(wavyCurve, 24, 0.03, 10, false);
    disposableGeos.push(wavyMouthGeo);
    const wavyMouth = new THREE.Mesh(wavyMouthGeo, mouthDarkMat);
    wavyMouth.position.set(0, -0.35, 0.9);
    headGroup.add(wavyMouth);

    // 4d. Pursed / concentrated small mouth
    const pursedGeo = new THREE.CapsuleGeometry(0.032, 0.14, 8, 12);
    disposableGeos.push(pursedGeo);
    const pursedMouth = new THREE.Mesh(pursedGeo, mouthDarkMat);
    pursedMouth.rotation.z = Math.PI / 2;
    pursedMouth.position.set(0, -0.35, 0.9);
    headGroup.add(pursedMouth);

    // 5. Cartoon White Gloved Hands
    const gloveMat = new THREE.MeshPhysicalMaterial({
      color: 0xeef4fc,
      roughness: 0.34,
      metalness: 0.02,
      clearcoat: 0.35,
      clearcoatRoughness: 0.25,
      sheen: 0.4,
      sheenColor: new THREE.Color(0x94a3b8),
    });
    disposableMats.push(gloveMat);

    const leftHandBuilt = buildCartoonGloveHand("left", gloveMat);
    const rightHandBuilt = buildCartoonGloveHand("right", gloveMat);
    disposableGeos.push(...leftHandBuilt.geometries, ...rightHandBuilt.geometries);

    const leftHand = leftHandBuilt.group;
    const rightHand = rightHandBuilt.group;
    root.add(leftHand);
    root.add(rightHand);

    // Pointer & Idle Tracking
    let pointerX = -0.18;
    let pointerY = 0.04;
    let lastInteractionAt = performance.now();

    const handlePointerMove = (e: PointerEvent) => {
      if (!interactive || prefersReducedMotion) return;
      const rect = host.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      pointerX = Math.max(-1, Math.min(1, (e.clientX - cx) / (window.innerWidth * 0.45)));
      pointerY = Math.max(-1, Math.min(1, (e.clientY - cy) / (window.innerHeight * 0.45)));
      lastInteractionAt = performance.now();
    };

    if (interactive) {
      window.addEventListener("pointermove", handlePointerMove, { passive: true });
    }

    // Non-repetitive spontaneous idle expression state
    let idleExpr: BentoExpression = "timido";
    let nextIdleSwitchAt = performance.now() + 4500;

    // Natural single + double blinks
    let nextBlinkAt = performance.now() + 1800 + Math.random() * 2000;
    let blinkEndAt = 0;
    let pendingDoubleBlink = false;

    // Smooth animated state (initialized to calm/pleading)
    let headYaw = -0.18;
    let headPitch = 0.05;
    let headRoll = 0;
    let spinAngle = 0;

    let eyeScaleL = 1;
    let eyeScaleR = 1;
    let pupilScaleL = 1;
    let pupilScaleR = 1;
    let pupilXL = 0.02;
    let pupilYL = -0.01;
    let pupilXR = -0.02;
    let pupilYR = -0.01;

    let upperLidL = -1.38;
    let upperLidR = -1.38;
    let lowerLidL = 1.46;
    let lowerLidR = 1.46;

    let browYL = 0.49;
    let browYR = 0.49;
    let browRotL = Math.PI * 0.24;
    let browRotR = Math.PI * 0.18;

    let hopPhase = 0;
    let prevTime = performance.now();
    let rafId = 0;

    const leftHandPos = new THREE.Vector3(-0.24, -0.74, 0.94);
    const rightHandPos = new THREE.Vector3(0.14, -0.74, 0.98);
    const leftHandRot = new THREE.Vector3(0.35, 0.55, -0.68);
    const rightHandRot = new THREE.Vector3(0.35, -0.55, 0.68);

    const targetLHPos = new THREE.Vector3();
    const targetRHPos = new THREE.Vector3();
    const targetLHRot = new THREE.Vector3();
    const targetRHRot = new THREE.Vector3();

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;

      const t = now * 0.001;
      const sinceMoodChange = (now - moodChangedAtRef.current) * 0.001;
      const idleSeconds = (now - lastInteractionAt) * 0.001;

      // Determine active base mood (calm triggers organic non-repetitive idle cycle)
      let activeMood: LumaMood = moodRef.current;
      if (activeMood === "calm" && !prefersReducedMotion) {
        if (now > nextIdleSwitchAt) {
          idleExpr = pickNextIdleExpression(idleExpr, idleSeconds);
          nextIdleSwitchAt =
            now + (idleExpr === "travesso" ? 1700 : 3800 + Math.random() * 2400);
        }
        activeMood = idleExpr;
      }

      const pose = resolveExpressionPose(activeMood, secondaryMoodRef.current, 0.42);
      const speaking = isTalkingRef.current || moodRef.current === "talking";

      // Natural blinking with occasional double-blink
      if (now >= nextBlinkAt) {
        blinkEndAt = now + 140;
        if (!pendingDoubleBlink && Math.random() < 0.25) {
          pendingDoubleBlink = true;
          nextBlinkAt = now + 280;
        } else {
          pendingDoubleBlink = false;
          nextBlinkAt = now + 2300 + Math.random() * 2600;
        }
      }
      const isBlinking = now < blinkEndAt;

      // Curious wandering gaze when pointer rests
      const pointerIdle = now - lastInteractionAt > 4200;
      const gazeX = pointerIdle ? Math.sin(t * 0.52) * 0.34 - 0.08 : pointerX;
      const gazeY = pointerIdle ? Math.cos(t * 0.41) * 0.16 : pointerY;

      // Target upper lids (override cleanly during blink)
      const tUpperLidL = isBlinking ? -0.06 : pose.upperLidL;
      const tUpperLidR = isBlinking ? -0.06 : pose.upperLidR;

      if (!prefersReducedMotion) {
        // 1. Body Breathing + Sway + Jump (Hop) + Soft Squash/Stretch + Spin
        const breath = Math.sin(t * pose.breathFreq) * pose.breathAmp;

        let hopY = 0;
        if (pose.hopAmp > 0) {
          hopPhase += dt * pose.hopFreq;
          hopY = Math.abs(Math.sin(hopPhase)) * pose.hopAmp;
        } else if (hopImpulseRef.current > 0.01) {
          hopImpulseRef.current = damp(hopImpulseRef.current, 0, 5, dt);
          hopY = hopImpulseRef.current * 0.12;
        }

        const swayX = Math.sin(t * pose.swayFreq) * pose.swayAmp * 0.45;
        const swayRoll = Math.sin(t * pose.swayFreq * 0.8) * pose.swayAmp;

        root.position.y = breath + hopY;
        root.position.x = swayX;

        // Smooth celebratory spin impulse
        if (spinVelocityRef.current > 0.01) {
          const stepSpin = Math.min(spinVelocityRef.current, dt * 11.5);
          spinAngle += stepSpin;
          spinVelocityRef.current -= stepSpin;
          if (spinVelocityRef.current <= 0.01) {
            spinAngle = 0;
          }
        } else {
          spinAngle = damp(spinAngle, 0, 8, dt);
        }
        root.rotation.y = spinAngle;

        // Soft body deformation (squash on anticipation/landing, stretch on hop/breath)
        let sx = 1 - breath * 0.45;
        let sy = 1 + breath * 0.55;
        let sz = 1 - breath * 0.35;
        if (sinceMoodChange < 0.42) {
          const p = sinceMoodChange / 0.42;
          const wave = Math.sin(p * Math.PI * 2) * Math.exp(-p * 3.6) * 0.095;
          sx *= 1 - wave * 0.7;
          sy *= 1 + wave;
          sz *= 1 - wave * 0.5;
        }
        bodyMesh.scale.set(sx, sy, sz);

        // Head orientation + shiver
        const shiver =
          pose.shiverAmp > 0
            ? Math.sin(t * 44) * pose.shiverAmp * (sinceMoodChange < 0.7 ? 1 : 0.35)
            : 0;
        const tYaw = pose.headYaw + gazeX * 0.32;
        const tPitch = pose.headPitch + gazeY * 0.2;
        const tRoll = pose.headRoll + swayRoll + shiver;

        headYaw = damp(headYaw, tYaw, 7.5, dt);
        headPitch = damp(headPitch, tPitch, 7.5, dt);
        headRoll = damp(headRoll, tRoll, 7.5, dt);
        headGroup.rotation.set(headPitch, headYaw, headRoll);

        // 2. Independent Eyes & Pupils
        eyeScaleL = damp(eyeScaleL, pose.eyeScaleL, 10, dt);
        eyeScaleR = damp(eyeScaleR, pose.eyeScaleR, 10, dt);
        leftEyeAnchor.scale.setScalar(eyeScaleL);
        rightEyeAnchor.scale.setScalar(eyeScaleR);

        const trackX = Math.max(-0.075, Math.min(0.075, gazeX * 0.08));
        const trackY = Math.max(-0.08, Math.min(0.08, -gazeY * 0.08));

        pupilXL = damp(pupilXL, 0.02 + pose.pupilOffsetXL + trackX, 12, dt);
        pupilYL = damp(pupilYL, -0.01 + pose.pupilOffsetYL + trackY, 12, dt);
        pupilXR = damp(pupilXR, -0.02 + pose.pupilOffsetXR + trackX, 12, dt);
        pupilYR = damp(pupilYR, -0.01 + pose.pupilOffsetYR + trackY, 12, dt);

        leftPupil.position.x = pupilXL;
        leftPupil.position.y = pupilYL;
        rightPupil.position.x = pupilXR;
        rightPupil.position.y = pupilYR;

        pupilScaleL = damp(pupilScaleL, pose.pupilScaleL, 9, dt);
        pupilScaleR = damp(pupilScaleR, pose.pupilScaleR, 9, dt);
        leftPupil.scale.set(0.88 * pupilScaleL, 1.05 * pupilScaleL, 0.35);
        rightPupil.scale.set(0.88 * pupilScaleR, 1.05 * pupilScaleR, 0.35);

        // Upper & lower eyelids
        upperLidL = damp(upperLidL, tUpperLidL, 22, dt);
        upperLidR = damp(upperLidR, tUpperLidR, 22, dt);
        leftUpperLid.rotation.x = upperLidL;
        rightUpperLid.rotation.x = upperLidR;

        lowerLidL = damp(lowerLidL, pose.lowerLidL, 12, dt);
        lowerLidR = damp(lowerLidR, pose.lowerLidR, 12, dt);
        leftLowerLid.rotation.x = lowerLidL;
        rightLowerLid.rotation.x = lowerLidR;

        // Blush
        blushMat.opacity = damp(blushMat.opacity, pose.blush, 7, dt);

        // 3. Movable Eyebrows
        const talkingBrowBeat = speaking ? Math.abs(Math.sin(t * 10.5)) * 0.04 : 0;
        browYL = damp(browYL, pose.browYL + talkingBrowBeat, 10, dt);
        browYR = damp(browYR, pose.browYR + talkingBrowBeat, 10, dt);
        browRotL = damp(browRotL, pose.browRotL, 10, dt);
        browRotR = damp(browRotR, pose.browRotR, 10, dt);

        leftBrow.position.y = browYL;
        rightBrow.position.y = browYR;
        leftBrow.rotation.z = browRotL;
        rightBrow.rotation.z = browRotR;

        // 4. Multi-Shape Mouth (with talking syllable overlay)
        curveMouth.visible = false;
        openMouthGroup.visible = false;
        wavyMouth.visible = false;
        pursedMouth.visible = false;

        if (speaking) {
          openMouthGroup.visible = true;
          const syllable = Math.abs(Math.sin(t * 11.2));
          const targetW = 0.94 + Math.cos(t * 7.1) * 0.22;
          const targetH = 0.28 + syllable * 0.9;
          openCavity.scale.x = damp(openCavity.scale.x, targetW, 20, dt);
          openCavity.scale.y = damp(openCavity.scale.y, targetH, 20, dt);
          tongue.visible = openCavity.scale.y > 0.52;
        } else if (pose.mouthShape === "open_laugh" || pose.mouthShape === "open_o") {
          openMouthGroup.visible = true;
          const pulse = pose.mouthShape === "open_laugh" ? Math.sin(t * 7) * 0.12 : Math.sin(t * 4.5) * 0.06;
          openCavity.scale.x = damp(openCavity.scale.x, pose.mouthWidth, 14, dt);
          openCavity.scale.y = damp(openCavity.scale.y, pose.mouthHeight + pulse, 14, dt);
          tongue.visible = pose.mouthShape === "open_laugh" || openCavity.scale.y > 0.95;
        } else if (pose.mouthShape === "wavy") {
          wavyMouth.visible = true;
          wavyMouth.scale.x = damp(wavyMouth.scale.x, pose.mouthWidth, 12, dt);
          wavyMouth.rotation.z = damp(wavyMouth.rotation.z, pose.mouthTilt, 12, dt);
        } else if (pose.mouthShape === "pursed") {
          pursedMouth.visible = true;
          pursedMouth.scale.y = damp(pursedMouth.scale.y, pose.mouthWidth, 12, dt);
        } else {
          curveMouth.visible = true;
          const isFrown = pose.mouthShape === "frown";
          const tY = isFrown ? -0.48 : -0.22;
          const tZ = isFrown ? 0.84 : 0.87;
          const tRotX = isFrown ? 0.18 : -0.15;
          const tRotZ = (isFrown ? Math.PI * 0.21 : Math.PI * 1.21) + pose.mouthTilt;

          curveMouth.position.y = damp(curveMouth.position.y, tY, 12, dt);
          curveMouth.position.z = damp(curveMouth.position.z, tZ, 12, dt);
          curveMouth.rotation.x = damp(curveMouth.rotation.x, tRotX, 12, dt);
          curveMouth.rotation.z = damp(curveMouth.rotation.z, tRotZ, 12, dt);
        }

        // 5. Hand / Arm Gestures
        const waveL = Math.sin(t * 6.2 + 0.5) * pose.handWaveAmpL;
        const waveR = Math.sin(t * 6.2 + 2.1) * pose.handWaveAmpR;
        const talkingGesture = speaking ? Math.sin(t * 5.8) * 0.08 : 0;

        targetLHPos.set(
          pose.handLPos[0],
          pose.handLPos[1] + waveL * 0.35 + talkingGesture,
          pose.handLPos[2],
        );
        targetRHPos.set(
          pose.handRPos[0],
          pose.handRPos[1] + waveR * 0.35 - talkingGesture,
          pose.handRPos[2],
        );
        targetLHRot.set(pose.handLRot[0], pose.handLRot[1], pose.handLRot[2] + waveL);
        targetRHRot.set(pose.handRRot[0], pose.handRRot[1], pose.handRRot[2] + waveR);

        const handAlpha = 1 - Math.exp(-9 * dt);
        leftHandPos.lerp(targetLHPos, handAlpha);
        rightHandPos.lerp(targetRHPos, handAlpha);
        leftHand.position.copy(leftHandPos);
        rightHand.position.copy(rightHandPos);

        leftHandRot.lerp(targetLHRot, handAlpha);
        rightHandRot.lerp(targetRHRot, handAlpha);
        leftHand.rotation.set(leftHandRot.x, leftHandRot.y, leftHandRot.z);
        rightHand.rotation.set(rightHandRot.x, rightHandRot.y, rightHandRot.z);
      }

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      if (interactive) {
        window.removeEventListener("pointermove", handlePointerMove);
      }
      for (const g of disposableGeos) g.dispose();
      for (const m of disposableMats) m.dispose();
      renderer.dispose();
    };
  }, [px, interactive]);

  const currentExpr = normalizeExpression(mood);

  return (
    <div
      ref={containerRef}
      onClick={onClickCharacter}
      style={{ width: px, height: px }}
      className={cn(
        "relative shrink-0 select-none flex items-center justify-center",
        onClickCharacter && "cursor-pointer",
        className,
      )}
      aria-hidden="true"
    >
      <BentoMiniBadge mood={currentExpr} px={Math.round(px * 0.76)} />
    </div>
  );
}
