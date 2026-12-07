package dev.beun.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.os.Bundle

class ContinueLearningWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    WidgetRenderer.updateProvider(context, ContinueLearningWidget::class.java)
  }

  override fun onAppWidgetOptionsChanged(
    context: Context,
    manager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle,
  ) {
    WidgetRenderer.updateProvider(context, ContinueLearningWidget::class.java)
  }
}

class LearningStatsWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    WidgetRenderer.updateProvider(context, LearningStatsWidget::class.java)
  }

  override fun onAppWidgetOptionsChanged(
    context: Context,
    manager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle,
  ) {
    WidgetRenderer.updateProvider(context, LearningStatsWidget::class.java)
  }
}

class DailyLearningWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    WidgetRenderer.updateProvider(context, DailyLearningWidget::class.java)
  }

  override fun onAppWidgetOptionsChanged(
    context: Context,
    manager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle,
  ) {
    WidgetRenderer.updateProvider(context, DailyLearningWidget::class.java)
  }
}

class QuickAccessWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    WidgetRenderer.updateProvider(context, QuickAccessWidget::class.java)
  }

  override fun onAppWidgetOptionsChanged(
    context: Context,
    manager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle,
  ) {
    WidgetRenderer.updateProvider(context, QuickAccessWidget::class.java)
  }
}
