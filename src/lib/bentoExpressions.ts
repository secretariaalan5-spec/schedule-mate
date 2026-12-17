export type BentoExpression =
  | "feliz"
  | "muito_feliz"
  | "triste"
  | "preocupado"
  | "curioso"
  | "pensativo"
  | "surpreso"
  | "assustado"
  | "timido"
  | "envergonhado"
  | "travesso"
  | "desconfiado"
  | "confuso"
  | "orgulhoso"
  | "sonolento"
  | "concentrado";

export type LumaMood =
  | BentoExpression
  | "calm"
  | "happy"
  | "pleading"
  | "thinking"
  | "alert"
  | "wink"
  | "talking";

export type MouthShape = "smile" | "frown" | "open_laugh" | "open_o" | "wavy" | "smirk" | "pursed";

export interface ExpressionPose {
  // Head orientation & body motion
  headYaw: number;
  headPitch: number;
  headRoll: number;
  swayAmp: number;
  swayFreq: number;
  hopAmp: number;
  hopFreq: number;
  breathAmp: number;
  breathFreq: number;
  spinImpulse: boolean;
  shiverAmp: number;
  // Independent eyes (Left / Right)
  eyeScaleL: number;
  eyeScaleR: number;
  pupilScaleL: number;
  pupilScaleR: number;
  pupilOffsetXL: number;
  pupilOffsetYL: number;
  pupilOffsetXR: number;
  pupilOffsetYR: number;
  upperLidL: number;
  upperLidR: number;
  lowerLidL: number;
  lowerLidR: number;
  // Movable eyebrows (Left / Right)
  browYL: number;
  browYR: number;
  browRotL: number;
  browRotR: number;
  // Expressive mouth
  mouthShape: MouthShape;
  mouthWidth: number;
  mouthHeight: number;
  mouthTilt: number;
  // Blush & cheeks
  blush: number;
  // Hands (Left / Right target position + rotation)
  handLPos: [number, number, number];
  handLRot: [number, number, number];
  handRPos: [number, number, number];
  handRRot: [number, number, number];
  handWaveAmpL: number;
  handWaveAmpR: number;
}

export const ALL_BENTO_EXPRESSIONS: readonly BentoExpression[] = [
  "feliz",
  "muito_feliz",
  "triste",
  "preocupado",
  "curioso",
  "pensativo",
  "surpreso",
  "assustado",
  "timido",
  "envergonhado",
  "travesso",
  "desconfiado",
  "confuso",
  "orgulhoso",
  "sonolento",
  "concentrado",
] as const;

export function normalizeExpression(mood: LumaMood): BentoExpression {
  switch (mood) {
    case "calm":
      return "curioso";
    case "happy":
      return "feliz";
    case "pleading":
      return "timido";
    case "thinking":
      return "pensativo";
    case "alert":
      return "surpreso";
    case "wink":
      return "travesso";
    case "talking":
      return "feliz";
    default:
      return mood;
  }
}

const BASE_POSE: ExpressionPose = {
  headYaw: 0,
  headPitch: 0,
  headRoll: 0,
  swayAmp: 0.03,
  swayFreq: 1.4,
  hopAmp: 0,
  hopFreq: 2.2,
  breathAmp: 0.045,
  breathFreq: 1.9,
  spinImpulse: false,
  shiverAmp: 0,
  eyeScaleL: 1,
  eyeScaleR: 1,
  pupilScaleL: 1,
  pupilScaleR: 1,
  pupilOffsetXL: 0,
  pupilOffsetYL: 0,
  pupilOffsetXR: 0,
  pupilOffsetYR: 0,
  upperLidL: -1.38,
  upperLidR: -1.38,
  lowerLidL: 1.46,
  lowerLidR: 1.46,
  browYL: 0.49,
  browYR: 0.49,
  browRotL: Math.PI * 0.24,
  browRotR: Math.PI * 0.18,
  mouthShape: "smile",
  mouthWidth: 1,
  mouthHeight: 0.65,
  mouthTilt: 0,
  blush: 0.06,
  handLPos: [-0.78, -0.6, 0.56],
  handLRot: [0.2, 0.2, -0.22],
  handRPos: [0.78, -0.6, 0.56],
  handRRot: [0.2, -0.2, 0.22],
  handWaveAmpL: 0.04,
  handWaveAmpR: 0.04,
};

function makePose(overrides: Partial<ExpressionPose>): ExpressionPose {
  return { ...BASE_POSE, ...overrides };
}

export const EXPRESSION_POSES: Record<BentoExpression, ExpressionPose> = {
  feliz: makePose({
    headRoll: 0.04,
    swayAmp: 0.05,
    swayFreq: 2.1,
    hopAmp: 0.03,
    hopFreq: 3.4,
    lowerLidL: 0.92,
    lowerLidR: 0.92,
    browYL: 0.53,
    browYR: 0.53,
    browRotL: Math.PI * 0.26,
    browRotR: Math.PI * 0.16,
    mouthShape: "smile",
    mouthTilt: 0.06,
    blush: 0.18,
    handLPos: [-0.84, -0.44, 0.62],
    handLRot: [0.15, 0.25, 0.12],
    handRPos: [0.84, -0.44, 0.62],
    handRRot: [0.15, -0.25, -0.12],
    handWaveAmpL: 0.08,
    handWaveAmpR: 0.08,
  }),

  muito_feliz: makePose({
    headPitch: -0.06,
    headRoll: 0.08,
    swayAmp: 0.09,
    swayFreq: 3.8,
    hopAmp: 0.11,
    hopFreq: 5.4,
    spinImpulse: true,
    upperLidL: -1.16,
    upperLidR: -1.16,
    lowerLidL: 0.66,
    lowerLidR: 0.66,
    pupilScaleL: 1.12,
    pupilScaleR: 1.12,
    browYL: 0.59,
    browYR: 0.59,
    browRotL: Math.PI * 0.28,
    browRotR: Math.PI * 0.14,
    mouthShape: "open_laugh",
    mouthWidth: 1.44,
    mouthHeight: 1.05,
    blush: 0.36,
    handLPos: [-1.02, -0.02, 0.62],
    handLRot: [0.1, 0.2, 0.58],
    handRPos: [1.02, -0.02, 0.62],
    handRRot: [0.1, -0.2, -0.58],
    handWaveAmpL: 0.18,
    handWaveAmpR: 0.18,
  }),

  triste: makePose({
    headYaw: -0.1,
    headPitch: 0.14,
    headRoll: -0.08,
    swayAmp: 0.015,
    breathAmp: 0.03,
    breathFreq: 1.3,
    upperLidL: -0.96,
    upperLidR: -0.96,
    pupilScaleL: 1.12,
    pupilScaleR: 1.12,
    pupilOffsetYL: -0.045,
    pupilOffsetYR: -0.045,
    browYL: 0.51,
    browYR: 0.51,
    browRotL: Math.PI * 0.38,
    browRotR: Math.PI * 0.04,
    mouthShape: "frown",
    mouthTilt: -0.04,
    blush: 0.04,
    handLPos: [-0.66, -0.76, 0.45],
    handLRot: [0.42, 0.2, -0.45],
    handRPos: [0.66, -0.76, 0.45],
    handRRot: [0.42, -0.2, 0.45],
    handWaveAmpL: 0.02,
    handWaveAmpR: 0.02,
  }),

  preocupado: makePose({
    headYaw: -0.08,
    headPitch: 0.04,
    headRoll: -0.06,
    swayAmp: 0.025,
    shiverAmp: 0.015,
    pupilScaleL: 0.92,
    pupilScaleR: 0.92,
    browYL: 0.55,
    browYR: 0.53,
    browRotL: Math.PI * 0.37,
    browRotR: Math.PI * 0.07,
    mouthShape: "wavy",
    mouthWidth: 0.95,
    mouthTilt: -0.08,
    blush: 0.05,
    handLPos: [-0.36, -0.66, 0.88],
    handLRot: [0.3, 0.45, -0.55],
    handRPos: [0.36, -0.66, 0.88],
    handRRot: [0.3, -0.45, 0.55],
    handWaveAmpL: 0.05,
    handWaveAmpR: 0.05,
  }),

  curioso: makePose({
    headYaw: 0.14,
    headPitch: -0.05,
    headRoll: 0.14,
    swayAmp: 0.04,
    swayFreq: 1.6,
    eyeScaleL: 1.07,
    eyeScaleR: 0.96,
    pupilScaleL: 1.08,
    pupilScaleR: 1.08,
    pupilOffsetXL: 0.03,
    pupilOffsetXR: 0.03,
    browYL: 0.56,
    browYR: 0.48,
    browRotL: Math.PI * 0.27,
    browRotR: Math.PI * 0.16,
    mouthShape: "smirk",
    mouthWidth: 0.85,
    mouthTilt: 0.1,
    blush: 0.08,
    handLPos: [-0.82, -0.56, 0.54],
    handLRot: [0.22, 0.2, -0.25],
    handRPos: [0.58, -0.32, 0.82],
    handRRot: [-0.15, -0.4, 0.35],
    handWaveAmpR: 0.06,
  }),

  pensativo: makePose({
    headYaw: 0.16,
    headPitch: -0.1,
    headRoll: 0.12,
    swayAmp: 0.025,
    upperLidL: -0.78,
    upperLidR: -1.45,
    lowerLidL: 1.06,
    pupilOffsetXL: -0.055,
    pupilOffsetYL: 0.055,
    pupilOffsetXR: -0.055,
    pupilOffsetYR: 0.055,
    browYL: 0.42,
    browYR: 0.58,
    browRotL: Math.PI * 0.14,
    browRotR: Math.PI * 0.22,
    mouthShape: "frown",
    mouthTilt: 0.26,
    blush: 0.04,
    handLPos: [-0.76, -0.68, 0.48],
    handLRot: [0.3, 0.2, -0.3],
    handRPos: [0.22, -0.56, 0.98],
    handRRot: [-0.2, -0.5, 0.45],
    handWaveAmpR: 0.05,
  }),

  surpreso: makePose({
    headPitch: -0.06,
    swayAmp: 0.03,
    hopAmp: 0.05,
    hopFreq: 4.0,
    eyeScaleL: 1.14,
    eyeScaleR: 1.14,
    pupilScaleL: 0.82,
    pupilScaleR: 0.82,
    upperLidL: -1.6,
    upperLidR: -1.6,
    browYL: 0.62,
    browYR: 0.62,
    browRotL: Math.PI * 0.34,
    browRotR: Math.PI * 0.08,
    mouthShape: "open_o",
    mouthWidth: 0.78,
    mouthHeight: 1.18,
    blush: 0.12,
    handLPos: [-0.88, -0.26, 0.72],
    handLRot: [0.15, 0.45, 0.18],
    handRPos: [0.88, -0.26, 0.72],
    handRRot: [0.15, -0.45, -0.18],
  }),

  assustado: makePose({
    headPitch: -0.04,
    shiverAmp: 0.055,
    hopAmp: 0.04,
    hopFreq: 6.5,
    eyeScaleL: 1.16,
    eyeScaleR: 1.12,
    pupilScaleL: 0.68,
    pupilScaleR: 0.68,
    upperLidL: -1.64,
    upperLidR: -1.64,
    browYL: 0.64,
    browYR: 0.64,
    browRotL: Math.PI * 0.38,
    browRotR: Math.PI * 0.04,
    mouthShape: "open_o",
    mouthWidth: 0.88,
    mouthHeight: 1.32,
    blush: 0.0,
    handLPos: [-0.72, -0.2, 0.78],
    handLRot: [0.15, 0.58, -0.15],
    handRPos: [0.72, -0.2, 0.78],
    handRRot: [0.15, -0.58, 0.15],
    handWaveAmpL: 0.07,
    handWaveAmpR: 0.07,
  }),

  timido: makePose({
    headYaw: -0.18,
    headPitch: 0.06,
    headRoll: -0.08,
    swayAmp: 0.025,
    pupilScaleL: 1.16,
    pupilScaleR: 1.16,
    pupilOffsetXL: 0.03,
    pupilOffsetXR: 0.03,
    browYL: 0.53,
    browYR: 0.54,
    browRotL: Math.PI * 0.35,
    browRotR: Math.PI * 0.07,
    mouthShape: "frown",
    mouthTilt: -0.05,
    blush: 0.28,
    handLPos: [-0.24, -0.74, 0.94],
    handLRot: [0.35, 0.55, -0.68],
    handRPos: [0.14, -0.74, 0.98],
    handRRot: [0.35, -0.55, 0.68],
    handWaveAmpL: 0.035,
    handWaveAmpR: 0.035,
  }),

  envergonhado: makePose({
    headYaw: -0.24,
    headPitch: 0.12,
    headRoll: -0.12,
    swayAmp: 0.035,
    swayFreq: 2.4,
    upperLidL: -0.92,
    upperLidR: -0.92,
    lowerLidL: 0.9,
    lowerLidR: 0.9,
    pupilOffsetXL: -0.05,
    pupilOffsetYL: -0.03,
    pupilOffsetXR: -0.05,
    pupilOffsetYR: -0.03,
    browYL: 0.5,
    browYR: 0.52,
    browRotL: Math.PI * 0.32,
    browRotR: Math.PI * 0.1,
    mouthShape: "wavy",
    mouthWidth: 0.72,
    mouthTilt: 0.08,
    blush: 0.56,
    handLPos: [-0.54, -0.28, 0.86],
    handLRot: [0.2, 0.5, -0.25],
    handRPos: [0.46, -0.58, 0.78],
    handRRot: [0.3, -0.35, 0.35],
    handWaveAmpL: 0.06,
  }),

  travesso: makePose({
    headYaw: 0.1,
    headRoll: -0.11,
    swayAmp: 0.05,
    swayFreq: 2.4,
    upperLidL: -1.42,
    upperLidR: -0.08,
    lowerLidR: 0.82,
    pupilOffsetXL: 0.035,
    pupilOffsetXR: 0.035,
    browYL: 0.57,
    browYR: 0.41,
    browRotL: Math.PI * 0.28,
    browRotR: Math.PI * 0.12,
    mouthShape: "smirk",
    mouthTilt: 0.22,
    blush: 0.22,
    handLPos: [-0.78, -0.62, 0.52],
    handLRot: [0.2, 0.2, -0.2],
    handRPos: [1.04, 0.14, 0.68],
    handRRot: [0.1, -0.2, -0.45],
    handWaveAmpR: 0.32,
  }),

  desconfiado: makePose({
    headYaw: -0.16,
    headPitch: 0.03,
    headRoll: 0.07,
    swayAmp: 0.015,
    upperLidL: -0.62,
    upperLidR: -0.52,
    lowerLidL: 1.0,
    lowerLidR: 0.96,
    pupilScaleL: 0.88,
    pupilScaleR: 0.88,
    pupilOffsetXL: 0.06,
    pupilOffsetXR: 0.06,
    browYL: 0.4,
    browYR: 0.46,
    browRotL: Math.PI * 0.12,
    browRotR: Math.PI * 0.24,
    mouthShape: "wavy",
    mouthWidth: 0.85,
    mouthTilt: 0.18,
    blush: 0,
    handLPos: [-0.62, -0.54, 0.72],
    handLRot: [0.35, 0.45, -0.55],
    handRPos: [0.62, -0.54, 0.72],
    handRRot: [0.35, -0.45, 0.55],
    handWaveAmpL: 0.015,
    handWaveAmpR: 0.015,
  }),

  confuso: makePose({
    headYaw: 0.08,
    headPitch: -0.04,
    headRoll: 0.19,
    swayAmp: 0.045,
    swayFreq: 1.7,
    eyeScaleL: 1.12,
    eyeScaleR: 0.86,
    pupilOffsetXL: -0.035,
    pupilOffsetYL: 0.04,
    pupilOffsetXR: 0.04,
    pupilOffsetYR: -0.035,
    upperLidL: -1.46,
    upperLidR: -0.92,
    browYL: 0.59,
    browYR: 0.42,
    browRotL: Math.PI * 0.3,
    browRotR: Math.PI * 0.08,
    mouthShape: "wavy",
    mouthWidth: 0.92,
    mouthTilt: -0.22,
    blush: 0.08,
    handLPos: [-0.68, 0.46, 0.62],
    handLRot: [-0.35, 0.35, -0.95],
    handRPos: [0.82, -0.58, 0.52],
    handRRot: [0.2, -0.2, 0.25],
    handWaveAmpL: 0.09,
  }),

  orgulhoso: makePose({
    headPitch: -0.14,
    headRoll: 0.04,
    swayAmp: 0.03,
    hopAmp: 0.035,
    hopFreq: 2.6,
    spinImpulse: true,
    upperLidL: -0.95,
    upperLidR: -0.95,
    lowerLidL: 0.88,
    lowerLidR: 0.88,
    browYL: 0.56,
    browYR: 0.56,
    browRotL: Math.PI * 0.26,
    browRotR: Math.PI * 0.16,
    mouthShape: "smile",
    mouthWidth: 1.15,
    mouthTilt: 0.12,
    blush: 0.18,
    handLPos: [-0.92, -0.44, 0.52],
    handLRot: [0.2, 0.55, -0.6],
    handRPos: [0.92, -0.44, 0.52],
    handRRot: [0.2, -0.55, 0.6],
    handWaveAmpL: 0.03,
    handWaveAmpR: 0.03,
  }),

  sonolento: makePose({
    headPitch: 0.16,
    headRoll: -0.07,
    swayAmp: 0.035,
    swayFreq: 0.8,
    breathAmp: 0.075,
    breathFreq: 0.95,
    upperLidL: -0.34,
    upperLidR: -0.38,
    lowerLidL: 1.16,
    lowerLidR: 1.16,
    pupilOffsetYL: -0.03,
    pupilOffsetYR: -0.03,
    browYL: 0.43,
    browYR: 0.43,
    browRotL: Math.PI * 0.26,
    browRotR: Math.PI * 0.16,
    mouthShape: "open_o",
    mouthWidth: 0.58,
    mouthHeight: 0.72,
    blush: 0.14,
    handLPos: [-0.66, -0.78, 0.42],
    handLRot: [0.5, 0.2, -0.5],
    handRPos: [0.66, -0.78, 0.42],
    handRRot: [0.5, -0.2, 0.5],
    handWaveAmpL: 0.015,
    handWaveAmpR: 0.015,
  }),

  concentrado: makePose({
    headPitch: 0.05,
    swayAmp: 0.01,
    breathAmp: 0.03,
    breathFreq: 1.4,
    upperLidL: -0.84,
    upperLidR: -0.84,
    lowerLidL: 1.08,
    lowerLidR: 1.08,
    pupilScaleL: 0.9,
    pupilScaleR: 0.9,
    browYL: 0.41,
    browYR: 0.41,
    browRotL: Math.PI * 0.14,
    browRotR: Math.PI * 0.28,
    mouthShape: "pursed",
    mouthWidth: 0.55,
    mouthTilt: 0,
    blush: 0.02,
    handLPos: [-0.54, -0.56, 0.78],
    handLRot: [0.25, 0.4, -0.35],
    handRPos: [0.54, -0.56, 0.78],
    handRRot: [0.25, -0.4, 0.35],
    handWaveAmpL: 0.02,
    handWaveAmpR: 0.02,
  }),
};

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec3(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  return [lerpNum(a[0], b[0], t), lerpNum(a[1], b[1], t), lerpNum(a[2], b[2], t)];
}

/**
 * Resolves a complete facial + body pose by optionally blending a secondary expression
 * (allowing combinable emotions, e.g. "curioso" + "feliz") and layering talking motion.
 */
export function resolveExpressionPose(
  primary: LumaMood,
  secondary?: LumaMood | null,
  blendWeight = 0.4,
): ExpressionPose {
  const baseKey = normalizeExpression(primary);
  const base = EXPRESSION_POSES[baseKey];

  if (!secondary) {
    return base;
  }

  const secKey = normalizeExpression(secondary);
  if (secKey === baseKey) {
    return base;
  }

  const sec = EXPRESSION_POSES[secKey];
  const w = Math.max(0, Math.min(1, blendWeight));

  return {
    headYaw: lerpNum(base.headYaw, sec.headYaw, w),
    headPitch: lerpNum(base.headPitch, sec.headPitch, w),
    headRoll: lerpNum(base.headRoll, sec.headRoll, w),
    swayAmp: lerpNum(base.swayAmp, sec.swayAmp, w),
    swayFreq: lerpNum(base.swayFreq, sec.swayFreq, w),
    hopAmp: lerpNum(base.hopAmp, sec.hopAmp, w),
    hopFreq: lerpNum(base.hopFreq, sec.hopFreq, w),
    breathAmp: lerpNum(base.breathAmp, sec.breathAmp, w),
    breathFreq: lerpNum(base.breathFreq, sec.breathFreq, w),
    spinImpulse: base.spinImpulse || sec.spinImpulse,
    shiverAmp: lerpNum(base.shiverAmp, sec.shiverAmp, w),
    eyeScaleL: lerpNum(base.eyeScaleL, sec.eyeScaleL, w),
    eyeScaleR: lerpNum(base.eyeScaleR, sec.eyeScaleR, w),
    pupilScaleL: lerpNum(base.pupilScaleL, sec.pupilScaleL, w),
    pupilScaleR: lerpNum(base.pupilScaleR, sec.pupilScaleR, w),
    pupilOffsetXL: lerpNum(base.pupilOffsetXL, sec.pupilOffsetXL, w),
    pupilOffsetYL: lerpNum(base.pupilOffsetYL, sec.pupilOffsetYL, w),
    pupilOffsetXR: lerpNum(base.pupilOffsetXR, sec.pupilOffsetXR, w),
    pupilOffsetYR: lerpNum(base.pupilOffsetYR, sec.pupilOffsetYR, w),
    upperLidL: lerpNum(base.upperLidL, sec.upperLidL, w),
    upperLidR: lerpNum(base.upperLidR, sec.upperLidR, w),
    lowerLidL: lerpNum(base.lowerLidL, sec.lowerLidL, w),
    lowerLidR: lerpNum(base.lowerLidR, sec.lowerLidR, w),
    browYL: lerpNum(base.browYL, sec.browYL, w),
    browYR: lerpNum(base.browYR, sec.browYR, w),
    browRotL: lerpNum(base.browRotL, sec.browRotL, w),
    browRotR: lerpNum(base.browRotR, sec.browRotR, w),
    mouthShape: w >= 0.5 ? sec.mouthShape : base.mouthShape,
    mouthWidth: lerpNum(base.mouthWidth, sec.mouthWidth, w),
    mouthHeight: lerpNum(base.mouthHeight, sec.mouthHeight, w),
    mouthTilt: lerpNum(base.mouthTilt, sec.mouthTilt, w),
    blush: lerpNum(base.blush, sec.blush, w),
    handLPos: lerpVec3(base.handLPos, sec.handLPos, w),
    handLRot: lerpVec3(base.handLRot, sec.handLRot, w),
    handRPos: lerpVec3(base.handRPos, sec.handRPos, w),
    handRRot: lerpVec3(base.handRRot, sec.handRRot, w),
    handWaveAmpL: lerpNum(base.handWaveAmpL, sec.handWaveAmpL, w),
    handWaveAmpR: lerpNum(base.handWaveAmpR, sec.handWaveAmpR, w),
  };
}

const IDLE_POOL: BentoExpression[] = [
  "curioso",
  "timido",
  "feliz",
  "pensativo",
  "travesso",
  "orgulhoso",
];

/**
 * Picks a non-repetitive spontaneous idle expression so Bento feels alive and never loops predictably.
 */
export function pickNextIdleExpression(
  current: BentoExpression,
  idleSeconds: number,
  random = Math.random,
): BentoExpression {
  if (idleSeconds > 45 && current !== "sonolento" && random() < 0.45) {
    return "sonolento";
  }
  const candidates = IDLE_POOL.filter((e) => e !== current);
  const idx = Math.floor(random() * candidates.length);
  return candidates[idx] ?? "curioso";
}
