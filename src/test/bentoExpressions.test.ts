import { describe, it, expect } from "vitest";
import {
  ALL_BENTO_EXPRESSIONS,
  EXPRESSION_POSES,
  normalizeExpression,
  pickNextIdleExpression,
  resolveExpressionPose,
} from "@/lib/bentoExpressions";

describe("bentoExpressions", () => {
  it("defines all 16 required expressions with distinct facial and body poses", () => {
    expect(ALL_BENTO_EXPRESSIONS).toHaveLength(16);
    for (const expr of ALL_BENTO_EXPRESSIONS) {
      const pose = EXPRESSION_POSES[expr];
      expect(pose).toBeDefined();
      expect(pose.handLPos).toHaveLength(3);
      expect(pose.handRPos).toHaveLength(3);
    }
  });

  it("supports independent left/right eyes and eyebrows", () => {
    const confuso = resolveExpressionPose("confuso");
    expect(confuso.eyeScaleL).not.toBe(confuso.eyeScaleR);
    expect(confuso.browYL).not.toBe(confuso.browYR);

    const travesso = resolveExpressionPose("travesso");
    expect(travesso.upperLidL).not.toBe(travesso.upperLidR);

    const pensativo = resolveExpressionPose("pensativo");
    expect(pensativo.browYL).toBeLessThan(pensativo.browYR);
  });

  it("combines two expressions smoothly via resolveExpressionPose", () => {
    const p1 = resolveExpressionPose("curioso");
    const p2 = resolveExpressionPose("feliz");
    const blended = resolveExpressionPose("curioso", "feliz", 0.5);

    expect(blended.headRoll).toBeCloseTo((p1.headRoll + p2.headRoll) / 2, 4);
    expect(blended.blush).toBeCloseTo((p1.blush + p2.blush) / 2, 4);
    expect(blended.browYL).toBeCloseTo((p1.browYL + p2.browYL) / 2, 4);
  });

  it("maps legacy aliases cleanly and varies idle expressions without immediate repetition", () => {
    expect(normalizeExpression("happy")).toBe("feliz");
    expect(normalizeExpression("pleading")).toBe("timido");
    expect(normalizeExpression("thinking")).toBe("pensativo");

    const next = pickNextIdleExpression("curioso", 10, () => 0);
    expect(next).not.toBe("curioso");

    const sleepy = pickNextIdleExpression("curioso", 60, () => 0.1);
    expect(sleepy).toBe("sonolento");
  });
});
