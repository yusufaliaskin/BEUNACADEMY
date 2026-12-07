package dev.beun.widgets

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BeunWidgetsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BeunWidgets")

    Function("isSupported") { true }

    Function("setSnapshot") { json: String ->
      val context = appContext.reactContext ?: return@Function false
      WidgetStore.write(context, json)
      WidgetRenderer.updateAll(context)
      true
    }

    Function("clear") {
      val context = appContext.reactContext ?: return@Function false
      WidgetStore.clear(context)
      WidgetRenderer.updateAll(context)
      true
    }

    Function("requestPin") { kind: String ->
      val context = appContext.reactContext ?: return@Function false
      val activity = appContext.currentActivity ?: return@Function false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@Function false
      val provider = WidgetRenderer.providerFor(kind) ?: return@Function false
      val manager = AppWidgetManager.getInstance(context)
      if (!manager.isRequestPinAppWidgetSupported) return@Function false
      activity.runOnUiThread {
        try {
          manager.requestPinAppWidget(ComponentName(context, provider), null, null)
        } catch (_: Exception) {
          // Some launchers reject pin requests despite advertising support.
        }
      }
      true
    }
  }
}
