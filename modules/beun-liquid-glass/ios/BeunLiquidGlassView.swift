import ExpoModulesCore
import UIKit

/// Native iOS Liquid Glass view:
/// - iOS 26.0+: Uses system `UIGlassEffect` inside `UIVisualEffectView` with runtime availability verification.
/// - Older iOS / `UIAccessibility.isReduceTransparencyEnabled` / disabled: Uses accessible opaque fallback surface
///   (never `UIBlurEffect` or software blur fallback).
public final class BeunLiquidGlassView: ExpoView {
  private let glassEffectView = UIVisualEffectView()
  private let fallbackView = UIView()
  private var glassEffect: Any?
  private var isMounted = false
  private var visibilityLink: CADisplayLink?
  private var reduceTransparencyObserver: NSObjectProtocol?

  private var glassEnabled: Bool = true
  private var forceFallback: Bool = false
  private var propReduceTransparency: Bool = false
  private var cornerRadiusValue: CGFloat = 24
  private var intensityValue: CGFloat = 0.75
  private var glassTheme: String = "light"
  private var tintColorValue: UIColor?
  private var edgeColorValue: UIColor?
  private var fallbackColorValue: UIColor = .systemBackground
  private var lensRectValue: CGRect?
  private var lensCornerRadiusValue: CGFloat?

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = true

    fallbackView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    fallbackView.frame = bounds
    fallbackView.layer.borderWidth = 1

    glassEffectView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    glassEffectView.frame = bounds

    addSubview(fallbackView)
    addSubview(glassEffectView)

    reduceTransparencyObserver = NotificationCenter.default.addObserver(
      forName: UIAccessibility.reduceTransparencyStatusDidChangeNotification,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      self?.refreshSurface()
    }

    refreshSurface()
  }

  deinit {
    stopWaitingForVisibility()
    if let observer = reduceTransparencyObserver {
      NotificationCenter.default.removeObserver(observer)
      reduceTransparencyObserver = nil
    }
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    fallbackView.frame = bounds
    glassEffectView.frame = bounds
    applyCornerRadius()

    if !isMounted && shouldUseNativeGlass() {
      if isEffectRenderable {
        isMounted = true
        stopWaitingForVisibility()
        glassEffectView.effect = UIVisualEffect()
        applyNativeGlassEffect()
      } else {
        waitForVisibility()
      }
    }
  }

  public override func willMove(toWindow newWindow: UIWindow?) {
    super.willMove(toWindow: newWindow)
    if newWindow == nil {
      glassEffectView.effect = UIVisualEffect()
    }
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      isMounted = false
      stopWaitingForVisibility()
    } else {
      setNeedsLayout()
    }
  }

  public override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    glassEffectView.contentView.insertSubview(childComponentView, at: index)
  }

  public override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    childComponentView.removeFromSuperview()
  }

  // MARK: - Props

  func setGlassEnabled(_ enabled: Bool) {
    glassEnabled = enabled
    refreshSurface()
  }

  func setForceFallback(_ fallback: Bool) {
    forceFallback = fallback
    refreshSurface()
  }

  func setReduceTransparency(_ reduce: Bool) {
    propReduceTransparency = reduce
    refreshSurface()
  }

  func setCornerRadius(_ radius: CGFloat) {
    cornerRadiusValue = max(0, radius)
    applyCornerRadius()
  }

  func setIntensity(_ intensity: CGFloat) {
    intensityValue = min(1, max(0, intensity))
    refreshSurface()
  }

  func setGlassTheme(_ theme: String) {
    glassTheme = theme
    refreshSurface()
  }

  func setTintColor(_ color: UIColor?) {
    tintColorValue = color
    refreshSurface()
  }

  func setEdgeColor(_ color: UIColor?) {
    edgeColorValue = color
    refreshSurface()
  }

  func setFallbackColor(_ color: UIColor?) {
    fallbackColorValue = color ?? .systemBackground
    refreshSurface()
  }

  func setLensRect(_ rect: CGRect?, radius: CGFloat?) {
    lensRectValue = rect
    lensCornerRadiusValue = radius
    applyCornerRadius()
  }

  // MARK: - Surface Management

  private func shouldUseNativeGlass() -> Bool {
    guard glassEnabled, !forceFallback, !propReduceTransparency else {
      return false
    }
    guard !UIAccessibility.isReduceTransparencyEnabled else {
      return false
    }
    return BeunLiquidGlassModule.checkNativeLiquidGlassAvailable()
  }

  private var isEffectRenderable: Bool {
    guard window != nil else { return false }
    var opacity: CGFloat = 1
    var current: UIView? = self
    while let view = current {
      if view.isHidden { return false }
      opacity *= view.alpha
      current = view.superview
    }
    return opacity > 0.02
  }

  private func refreshSurface() {
    applyCornerRadius()
    if shouldUseNativeGlass() {
      fallbackView.isHidden = true
      glassEffectView.isHidden = false
      if isMounted {
        applyNativeGlassEffect()
      } else {
        setNeedsLayout()
      }
    } else {
      // Accessible opaque fallback (no UIBlurEffect)
      glassEffectView.effect = UIVisualEffect()
      glassEffect = nil
      fallbackView.isHidden = false
      fallbackView.backgroundColor = fallbackColorValue
      fallbackView.layer.borderColor = (edgeColorValue ?? UIColor.separator).cgColor
    }
  }

  private func applyNativeGlassEffect() {
    #if compiler(>=6.2)
    if #available(iOS 26.0, *) {
      let effect = (glassEffect as? UIGlassEffect) ?? UIGlassEffect(style: .regular)
      effect.tintColor = tintColorValue?.withAlphaComponent(max(0.12, intensityValue * 0.45))
      effect.isInteractive = true
      glassEffect = effect
      glassEffectView.overrideUserInterfaceStyle = glassTheme == "dark" ? .dark : .light
      glassEffectView.effect = effect
      return
    }
    #endif
    fallbackView.isHidden = false
    fallbackView.backgroundColor = fallbackColorValue
  }

  private func applyCornerRadius() {
    layer.cornerRadius = cornerRadiusValue
    fallbackView.layer.cornerRadius = cornerRadiusValue
    #if compiler(>=6.2)
    if #available(iOS 26.0, *) {
      let r = UICornerRadius(floatLiteral: cornerRadiusValue)
      glassEffectView.cornerConfiguration = .corners(
        topLeftRadius: r,
        topRightRadius: r,
        bottomLeftRadius: r,
        bottomRightRadius: r
      )
      return
    }
    #endif
    glassEffectView.layer.cornerRadius = cornerRadiusValue
    glassEffectView.layer.masksToBounds = true
  }

  private func waitForVisibility() {
    guard visibilityLink == nil else { return }
    let link = CADisplayLink(target: WeakDisplayLinkProxy(self), selector: #selector(WeakDisplayLinkProxy.tick))
    link.add(to: .main, forMode: .common)
    visibilityLink = link
  }

  fileprivate func onVisibilityTick() {
    if isEffectRenderable {
      setNeedsLayout()
    }
  }

  private func stopWaitingForVisibility() {
    visibilityLink?.invalidate()
    visibilityLink = nil
  }
}

private final class WeakDisplayLinkProxy: NSObject {
  private weak var view: BeunLiquidGlassView?

  init(_ view: BeunLiquidGlassView) {
    self.view = view
  }

  @objc func tick() {
    view?.onVisibilityTick()
  }
}
