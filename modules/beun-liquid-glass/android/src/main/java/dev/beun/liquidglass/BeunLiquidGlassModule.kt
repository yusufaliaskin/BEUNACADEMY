package dev.beun.liquidglass

import android.content.Context
import android.graphics.RuntimeShader
import android.os.Build
import android.os.PowerManager
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BeunLiquidGlassModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BeunLiquidGlass")

    Function("isNativeGlassAvailable") {
      checkAgslAvailability()
    }

    View(BeunLiquidGlassView::class) {
      Prop("enabled") { view: BeunLiquidGlassView, enabled: Boolean? ->
        view.glassEnabled = enabled ?: false
      }

      Prop("forceFallback") { view: BeunLiquidGlassView, forceFallback: Boolean? ->
        view.forceFallback = forceFallback ?: false
      }

      Prop("reduceTransparency") { view: BeunLiquidGlassView, reduceTransparency: Boolean? ->
        view.reduceTransparency = reduceTransparency ?: false
      }

      Prop("cornerRadius") { view: BeunLiquidGlassView, cornerRadius: Float? ->
        view.cornerRadiusDp = cornerRadius ?: 24f
      }

      Prop("intensity") { view: BeunLiquidGlassView, intensity: Float? ->
        view.intensity = intensity ?: 0.75f
      }

      Prop("theme") { view: BeunLiquidGlassView, theme: String? ->
        view.glassTheme = theme ?: "light"
      }

      Prop("tintColor") { view: BeunLiquidGlassView, tintColor: String? ->
        view.setTintColorString(tintColor)
      }

      Prop("edgeColor") { view: BeunLiquidGlassView, edgeColor: String? ->
        view.setEdgeColorString(edgeColor)
      }

      Prop("fallbackColor") { view: BeunLiquidGlassView, fallbackColor: String? ->
        view.setFallbackColorString(fallbackColor)
      }

      Prop("lensRect") { view: BeunLiquidGlassView, rect: Map<String, Double>? ->
        if (rect == null) {
          view.lensRect = null
        } else {
          view.lensRect = LensRectRecord(
            x = (rect["x"] ?: 0.0).toFloat(),
            y = (rect["y"] ?: 0.0).toFloat(),
            width = (rect["width"] ?: 0.0).toFloat(),
            height = (rect["height"] ?: 0.0).toFloat(),
            cornerRadius = rect["cornerRadius"]?.toFloat()
          )
        }
      }
    }
  }

  private fun checkAgslAvailability(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
      return false
    }
    val reactContext = appContext.reactContext ?: return false
    val pm = reactContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
    if (pm?.isPowerSaveMode == true) {
      return false
    }
    return try {
      RuntimeShader(RefractionShaders.REFRACTION_AGSL_SHADER)
      true
    } catch (_: Throwable) {
      false
    }
  }
}
