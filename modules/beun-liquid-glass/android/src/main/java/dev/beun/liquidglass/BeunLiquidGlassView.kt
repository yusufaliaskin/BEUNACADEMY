package dev.beun.liquidglass

import android.app.Activity
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.os.Build
import android.os.PowerManager
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.ViewTreeObserver
import android.view.WindowManager
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

data class LensRectRecord(
  val x: Float,
  val y: Float,
  val width: Float,
  val height: Float,
  val cornerRadius: Float? = null
)

/**
 * Hardware-accelerated GPU scene-sampling Liquid Glass view for Android API 33+.
 * - Uses RenderNode + RenderEffect.createRuntimeShaderEffect(RuntimeShader, "backdrop").
 * - Guards against recursive self-capture, SurfaceView overlap, FLAG_SECURE, PowerSaveMode, and GPU failures.
 * - Zero CPU PixelCopy/bitmap readback and zero external blur library usage.
 */
class BeunLiquidGlassView(
  context: Context,
  appContext: AppContext
) : ExpoView(context, appContext) {

  var glassEnabled: Boolean = false
    set(value) {
      if (field != value) {
        field = value
        invalidateBackdrop()
      }
    }

  var forceFallback: Boolean = false
    set(value) {
      if (field != value) {
        field = value
        invalidateBackdrop()
      }
    }

  var reduceTransparency: Boolean = false
    set(value) {
      if (field != value) {
        field = value
        invalidateBackdrop()
      }
    }

  var cornerRadiusDp: Float = 24f
    set(value) {
      if (field != value) {
        field = value.coerceAtLeast(0f)
        invalidateOutline()
        invalidateBackdrop()
      }
    }

  var intensity: Float = 0.75f
    set(value) {
      val clamped = value.coerceIn(0f, 1f)
      if (field != clamped) {
        field = clamped
        invalidateBackdrop()
      }
    }

  var glassTheme: String = "light"
    set(value) {
      if (field != value) {
        field = value
        invalidateBackdrop()
      }
    }

  var lensRect: LensRectRecord? = null
    set(value) {
      if (field != value) {
        field = value
        invalidateBackdrop()
      }
    }

  private var tintColorInt: Int = Color.argb(184, 255, 255, 255)
  private var edgeColorInt: Int = Color.argb(56, 0, 174, 199)
  private var fallbackColorInt: Int = Color.WHITE

  private val fallbackFillPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.FILL
    color = fallbackColorInt
  }

  private val fallbackStrokePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    style = Paint.Style.STROKE
    strokeWidth = resources.displayMetrics.density * 1f
    color = edgeColorInt
  }

  private var backdropNode: RenderNode? = null
  private var runtimeShader: RuntimeShader? = null
  private var gpuFailed: Boolean = false
  private var isCapturingBackdrop: Boolean = false
  private var isFrameFromSelf: Boolean = false
  private var listenersAttached: Boolean = false

  private val preDrawListener = ViewTreeObserver.OnPreDrawListener {
    if (!isFrameFromSelf && isAttachedToWindow && visibility == View.VISIBLE && shouldAttemptHardwareShader()) {
      isFrameFromSelf = true
      invalidate()
    }
    true
  }

  private val scrollChangedListener = ViewTreeObserver.OnScrollChangedListener {
    if (isAttachedToWindow && visibility == View.VISIBLE && shouldAttemptHardwareShader()) {
      invalidateBackdrop()
    }
  }

  init {
    setWillNotDraw(false)
    clipToOutline = true
    outlineProvider = object : ViewOutlineProvider() {
      override fun getOutline(view: View, outline: Outline) {
        val maxRadius = minOf(view.width, view.height) * 0.5f
        val radiusPx = (cornerRadiusDp * resources.displayMetrics.density).coerceIn(0f, maxRadius)
        outline.setRoundRect(0, 0, view.width, view.height, radiusPx)
      }
    }
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    setMeasuredDimension(
      MeasureSpec.getSize(widthMeasureSpec),
      MeasureSpec.getSize(heightMeasureSpec)
    )
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    // No-op: React Native Yoga/Fabric lays out child views directly.
    // Delegating to LinearLayout.onLayout would displace overlaid RN children
    // horizontally and clip them outside clipToOutline bounds.
  }

  fun setTintColorString(raw: String?) {
    tintColorInt = parseCssOrHexColor(raw, Color.argb(184, 255, 255, 255))
    invalidateBackdrop()
  }

  fun setEdgeColorString(raw: String?) {
    edgeColorInt = parseCssOrHexColor(raw, Color.argb(56, 0, 174, 199))
    fallbackStrokePaint.color = edgeColorInt
    invalidateBackdrop()
  }

  fun setFallbackColorString(raw: String?) {
    fallbackColorInt = parseCssOrHexColor(raw, Color.WHITE)
    fallbackFillPaint.color = fallbackColorInt
    invalidate()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    attachObserversIfNeeded()
  }

  override fun onDetachedFromWindow() {
    detachObservers()
    releaseHardwareResources()
    super.onDetachedFromWindow()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    invalidateOutline()
  }

  override fun draw(canvas: Canvas) {
    if (isCapturingBackdrop) {
      // Prevent recursive self-capture while recording the host backdrop tree.
      return
    }
    super.draw(canvas)
  }

  override fun dispatchDraw(canvas: Canvas) {
    if (isCapturingBackdrop) {
      return
    }
    super.dispatchDraw(canvas)
  }

  override fun onDraw(canvas: Canvas) {
    if (isCapturingBackdrop) {
      return
    }
    isFrameFromSelf = false

    if (width <= 0 || height <= 0) {
      return
    }

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
      canvas.isHardwareAccelerated &&
      shouldAttemptHardwareShader()
    ) {
      val rendered = drawWithAgslRefraction(canvas)
      if (rendered) {
        return
      }
    }

    drawOpaqueFallback(canvas)
  }

  private fun shouldAttemptHardwareShader(): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return false
    if (!glassEnabled || forceFallback || reduceTransparency || gpuFailed) return false
    if (isPowerSaveMode()) return false
    if (hasSecureWindowFlag()) return false
    return true
  }

  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private fun drawWithAgslRefraction(canvas: Canvas): Boolean {
    val targetRoot = findBackdropTargetView() ?: return false
    if (hasOverlappingSurfaceView(targetRoot)) {
      return false
    }

    return try {
      val shader = runtimeShader ?: RuntimeShader(RefractionShaders.REFRACTION_AGSL_SHADER).also {
        runtimeShader = it
      }
      val node = backdropNode ?: RenderNode("BeunLiquidGlassBackdrop").also {
        backdropNode = it
      }

      val density = resources.displayMetrics.density
      val w = width
      val h = height

      val myLoc = IntArray(2)
      val rootLoc = IntArray(2)
      getLocationInWindow(myLoc)
      targetRoot.getLocationInWindow(rootLoc)

      node.setPosition(0, 0, w, h)
      node.setClipToBounds(true)

      val recCanvas = node.beginRecording(w, h)
      isCapturingBackdrop = true
      try {
        recCanvas.translate((rootLoc[0] - myLoc[0]).toFloat(), (rootLoc[1] - myLoc[1]).toFloat())
        targetRoot.draw(recCanvas)
      } finally {
        isCapturingBackdrop = false
        node.endRecording()
      }

      shader.setFloatUniform("resolution", w.toFloat(), h.toFloat())
      val activeLens = lensRect
      if (activeLens != null && activeLens.width > 0f && activeLens.height > 0f) {
        shader.setFloatUniform(
          "lensRect",
          activeLens.x * density,
          activeLens.y * density,
          activeLens.width * density,
          activeLens.height * density
        )
        shader.setFloatUniform(
          "lensRadius",
          (activeLens.cornerRadius ?: cornerRadiusDp) * density
        )
      } else {
        shader.setFloatUniform("lensRect", 0f, 0f, 0f, 0f)
        shader.setFloatUniform("lensRadius", cornerRadiusDp * density)
      }
      shader.setFloatUniform("outerRadius", cornerRadiusDp * density)
      shader.setFloatUniform("intensity", intensity)
      shader.setFloatUniform(
        "tintColor",
        Color.red(tintColorInt) / 255f,
        Color.green(tintColorInt) / 255f,
        Color.blue(tintColorInt) / 255f,
        Color.alpha(tintColorInt) / 255f
      )
      shader.setFloatUniform(
        "edgeColor",
        Color.red(edgeColorInt) / 255f,
        Color.green(edgeColorInt) / 255f,
        Color.blue(edgeColorInt) / 255f,
        Color.alpha(edgeColorInt) / 255f
      )
      shader.setFloatUniform("isDark", if (glassTheme == "dark") 1f else 0f)

      node.setRenderEffect(RenderEffect.createRuntimeShaderEffect(shader, "backdrop"))
      canvas.drawRenderNode(node)
      true
    } catch (_: Throwable) {
      gpuFailed = true
      releaseHardwareResources()
      false
    }
  }

  private fun drawOpaqueFallback(canvas: Canvas) {
    val maxRadius = minOf(width, height) * 0.5f
    val radiusPx = (cornerRadiusDp * resources.displayMetrics.density).coerceIn(0f, maxRadius)
    val halfStroke = fallbackStrokePaint.strokeWidth * 0.5f
    canvas.drawRoundRect(0f, 0f, width.toFloat(), height.toFloat(), radiusPx, radiusPx, fallbackFillPaint)
    canvas.drawRoundRect(
      halfStroke,
      halfStroke,
      (width - halfStroke).coerceAtLeast(halfStroke),
      (height - halfStroke).coerceAtLeast(halfStroke),
      radiusPx,
      radiusPx,
      fallbackStrokePaint
    )
  }

  private fun findBackdropTargetView(): View? {
    val activity = appContext.currentActivity
    val contentRoot = activity?.findViewById<View>(android.R.id.content)
    if (contentRoot != null && contentRoot !== this) {
      return contentRoot
    }
    return rootView?.takeIf { it !== this }
  }

  private fun hasSecureWindowFlag(): Boolean {
    val activity: Activity = appContext.currentActivity ?: return false
    val flags = activity.window?.attributes?.flags ?: 0
    return (flags and WindowManager.LayoutParams.FLAG_SECURE) != 0
  }

  private fun isPowerSaveMode(): Boolean {
    val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return false
    return pm.isPowerSaveMode
  }

  private fun hasOverlappingSurfaceView(root: View): Boolean {
    val myRect = Rect()
    if (!getGlobalVisibleRect(myRect)) {
      return false
    }
    return scanForOverlappingSurfaceView(root, myRect)
  }

  private fun scanForOverlappingSurfaceView(node: View, targetRect: Rect): Boolean {
    if (node === this || node.visibility != View.VISIBLE) {
      return false
    }
    if (node is SurfaceView) {
      val nodeRect = Rect()
      if (node.getGlobalVisibleRect(nodeRect) && Rect.intersects(targetRect, nodeRect)) {
        return true
      }
      return false
    }
    if (node is ViewGroup) {
      for (i in 0 until node.childCount) {
        if (scanForOverlappingSurfaceView(node.getChildAt(i), targetRect)) {
          return true
        }
      }
    }
    return false
  }

  private fun attachObserversIfNeeded() {
    if (listenersAttached) return
    val observer = viewTreeObserver
    if (observer.isAlive) {
      observer.addOnPreDrawListener(preDrawListener)
      observer.addOnScrollChangedListener(scrollChangedListener)
      listenersAttached = true
    }
  }

  private fun detachObservers() {
    if (!listenersAttached) return
    val observer = viewTreeObserver
    if (observer.isAlive) {
      observer.removeOnPreDrawListener(preDrawListener)
      observer.removeOnScrollChangedListener(scrollChangedListener)
    }
    listenersAttached = false
  }

  private fun invalidateBackdrop() {
    isFrameFromSelf = true
    invalidate()
  }

  private fun releaseHardwareResources() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      backdropNode?.setRenderEffect(null)
      backdropNode?.discardDisplayList()
    }
    backdropNode = null
    runtimeShader = null
  }

  private fun parseCssOrHexColor(raw: String?, fallback: Int): Int {
    if (raw.isNullOrBlank()) return fallback
    val trimmed = raw.trim()
    if (trimmed.startsWith("#")) {
      return try {
        Color.parseColor(trimmed)
      } catch (_: IllegalArgumentException) {
        fallback
      }
    }
    if (trimmed.startsWith("rgba(", ignoreCase = true) || trimmed.startsWith("rgb(", ignoreCase = true)) {
      return try {
        val inner = trimmed.substringAfter("(").substringBeforeLast(")")
        val parts = inner.split(",").map { it.trim() }
        if (parts.size >= 3) {
          val r = parts[0].toFloat().toInt().coerceIn(0, 255)
          val g = parts[1].toFloat().toInt().coerceIn(0, 255)
          val b = parts[2].toFloat().toInt().coerceIn(0, 255)
          val a = if (parts.size >= 4) (parts[3].toFloat().coerceIn(0f, 1f) * 255f).toInt() else 255
          Color.argb(a, r, g, b)
        } else {
          fallback
        }
      } catch (_: Throwable) {
        fallback
      }
    }
    return fallback
  }
}
