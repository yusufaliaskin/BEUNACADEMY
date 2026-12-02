package dev.beun.liquidglass

/**
 * AGSL RuntimeShader source for Android API 33+ hardware-accelerated optical refraction.
 * Samples the GPU RenderNode backdrop directly — no CPU bitmap readback or external blur library.
 */
object RefractionShaders {
  const val REFRACTION_AGSL_SHADER: String = """
    uniform shader backdrop;
    uniform float2 resolution;
    uniform float4 lensRect;
    uniform float outerRadius;
    uniform float lensRadius;
    uniform float intensity;
    uniform half4 tintColor;
    uniform half4 edgeColor;
    uniform float isDark;

    float sdRoundedBox(float2 p, float2 halfSize, float radius) {
      float2 q = abs(p) - halfSize + radius;
      return min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - radius;
    }

    float2 computeNormal(float2 p, float2 halfSize, float radius) {
      const float eps = 1.5;
      float dx = sdRoundedBox(p + float2(eps, 0.0), halfSize, radius) -
                 sdRoundedBox(p - float2(eps, 0.0), halfSize, radius);
      float dy = sdRoundedBox(p + float2(0.0, eps), halfSize, radius) -
                 sdRoundedBox(p - float2(0.0, eps), halfSize, radius);
      float2 grad = float2(dx, dy);
      float len = length(grad);
      return len > 0.0001 ? grad / len : float2(0.0, -1.0);
    }

    half4 main(float2 fragCoord) {
      float2 safeRes = max(resolution, float2(2.0));
      float2 outerHalf = safeRes * 0.5;
      float2 outerP = fragCoord - outerHalf;
      float outerR = clamp(outerRadius, 0.0, min(outerHalf.x, outerHalf.y));
      float dOuter = sdRoundedBox(outerP, outerHalf, outerR);

      // Anti-aliased outer capsule clip
      float outerAlpha = 1.0 - smoothstep(-1.0, 1.0, dOuter);
      if (outerAlpha <= 0.001) {
        return half4(0.0);
      }

      // Active lens sub-rect (falls back to full outer bounds when lensRect.zw <= 0)
      bool hasSubLens = lensRect.z > 2.0 && lensRect.w > 2.0;
      float4 activeRect = hasSubLens ? lensRect : float4(0.0, 0.0, safeRes.x, safeRes.y);
      float2 lensHalf = max(activeRect.zw * 0.5, float2(1.0));
      float2 lensCenter = activeRect.xy + lensHalf;
      float2 lensP = fragCoord - lensCenter;
      float activeR = clamp(hasSubLens ? lensRadius : outerR, 0.0, min(lensHalf.x, lensHalf.y));
      float dLens = sdRoundedBox(lensP, lensHalf, activeR);

      float lensMask = 1.0 - smoothstep(-1.2, 1.2, dLens);
      float2 outerNormal = computeNormal(outerP, outerHalf, outerR);
      float2 lensNormal = computeNormal(lensP, lensHalf, activeR);

      // Outer capsule subtle rim displacement + inner lens optical bevel refraction
      float outerBevel = smoothstep(-18.0, 0.0, dOuter);
      float lensBevel = smoothstep(-24.0, 0.0, dLens);
      float lensCenterRatio = clamp(1.0 - length(lensP / lensHalf), 0.0, 1.0);

      float2 baseDisplacement = -outerNormal * (outerBevel * 7.5 + 1.5) * intensity;
      float2 lensDisplacement = (-lensNormal * (lensBevel * 18.0 + 3.0) - (lensP / lensHalf) * (lensCenterRatio * 4.5)) * intensity * lensMask;
      float2 totalOffset = baseDisplacement + lensDisplacement;

      // Subtle chromatic dispersion along refracted bevel
      float dispersion = (0.045 * lensMask + 0.015) * intensity;
      float2 maxCoord = safeRes - float2(1.0);
      float2 uvR = clamp(fragCoord + totalOffset * (1.0 + dispersion), float2(0.0), maxCoord);
      float2 uvG = clamp(fragCoord + totalOffset, float2(0.0), maxCoord);
      float2 uvB = clamp(fragCoord + totalOffset * (1.0 - dispersion), float2(0.0), maxCoord);

      half r = backdrop.eval(uvR).r;
      half g = backdrop.eval(uvG).g;
      half b = backdrop.eval(uvB).b;
      half a = backdrop.eval(uvG).a;
      half3 refracted = half3(r, g, b);

      // Adaptive luminance tinting
      half luma = dot(refracted, half3(0.299, 0.587, 0.114));
      half adaptiveWeight = mix(tintColor.a * 0.62, tintColor.a, isDark > 0.5 ? (1.0 - luma) : luma);
      half3 tinted = mix(refracted, tintColor.rgb, clamp(adaptiveWeight + lensMask * 0.10, 0.0, 0.92));

      // Fresnel edge specular reflection (outer rim + active lens rim)
      float outerRim = smoothstep(-2.6, -0.4, dOuter) * smoothstep(1.0, -0.3, dOuter);
      float lensRim = smoothstep(-2.8, -0.4, dLens) * smoothstep(1.0, -0.3, dLens) * lensMask;
      float topLight = clamp(dot(lensMask > 0.5 ? lensNormal : outerNormal, normalize(float2(-0.55, -0.83))) * 0.5 + 0.5, 0.0, 1.0);
      half3 specular = edgeColor.rgb * half(clamp((outerRim * 0.55 + lensRim * 0.9) * (0.45 + 0.55 * topLight) * (0.35 + 0.65 * intensity), 0.0, 1.0));

      half3 finalRgb = clamp(tinted + specular, 0.0, 1.0);
      half finalAlpha = max(a, half(0.85)) * half(outerAlpha);
      return half4(finalRgb * finalAlpha, finalAlpha);
    }
  """
}
