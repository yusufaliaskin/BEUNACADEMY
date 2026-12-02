import ExpoModulesCore
import UIKit

public final class BeunLiquidGlassModule: Module {
  public func definition() -> ModuleDefinition {
    Name("BeunLiquidGlass")

    Function("isNativeGlassAvailable") { () -> Bool in
      return Self.checkNativeLiquidGlassAvailable()
    }

    View(BeunLiquidGlassView.self) {
      Prop("enabled") { (view: BeunLiquidGlassView, enabled: Bool?) in
        view.setGlassEnabled(enabled ?? true)
      }

      Prop("forceFallback") { (view: BeunLiquidGlassView, forceFallback: Bool?) in
        view.setForceFallback(forceFallback ?? false)
      }

      Prop("reduceTransparency") { (view: BeunLiquidGlassView, reduceTransparency: Bool?) in
        view.setReduceTransparency(reduceTransparency ?? false)
      }

      Prop("cornerRadius") { (view: BeunLiquidGlassView, cornerRadius: CGFloat?) in
        view.setCornerRadius(cornerRadius ?? 24)
      }

      Prop("intensity") { (view: BeunLiquidGlassView, intensity: CGFloat?) in
        view.setIntensity(intensity ?? 0.75)
      }

      Prop("theme") { (view: BeunLiquidGlassView, theme: String?) in
        view.setGlassTheme(theme ?? "light")
      }

      Prop("tintColor") { (view: BeunLiquidGlassView, tintColor: UIColor?) in
        view.setTintColor(tintColor)
      }

      Prop("edgeColor") { (view: BeunLiquidGlassView, edgeColor: UIColor?) in
        view.setEdgeColor(edgeColor)
      }

      Prop("fallbackColor") { (view: BeunLiquidGlassView, fallbackColor: UIColor?) in
        view.setFallbackColor(fallbackColor)
      }

      Prop("lensRect") { (view: BeunLiquidGlassView, lensRect: [String: Double]?) in
        if let lensRect = lensRect {
          let rect = CGRect(
            x: lensRect["x"] ?? 0,
            y: lensRect["y"] ?? 0,
            width: lensRect["width"] ?? 0,
            height: lensRect["height"] ?? 0
          )
          let radius = lensRect["cornerRadius"].map { CGFloat($0) }
          view.setLensRect(rect, radius: radius)
        } else {
          view.setLensRect(nil, radius: nil)
        }
      }
    }
  }

  static func checkNativeLiquidGlassAvailable() -> Bool {
    #if compiler(>=6.2)
    if #available(iOS 26.0, *) {
      if let requiresCompatibility = Bundle.main.infoDictionary?["UIDesignRequiresCompatibility"] as? Bool,
         requiresCompatibility {
        return false
      }
      guard let glassEffectClass = NSClassFromString("UIGlassEffect") as? NSObject.Type else {
        return false
      }
      return glassEffectClass.responds(to: Selector(("effectWithStyle:")))
    }
    #endif
    return false
  }
}
