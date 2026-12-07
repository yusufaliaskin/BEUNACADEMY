package dev.beun.widgets

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.RemoteViews

object WidgetRenderer {
  internal fun resolveScheme(packageName: String): String = when {
    packageName.endsWith(".qa") -> "beunacademy-qa"
    packageName.endsWith(".dev") -> "beunacademy-dev"
    else -> "beunacademy"
  }

  fun providers(context: Context): List<Class<out AppWidgetProvider>> = listOf(
    ContinueLearningWidget::class.java,
    LearningStatsWidget::class.java,
    DailyLearningWidget::class.java,
    QuickAccessWidget::class.java,
  )

  fun providerFor(kind: String): Class<out AppWidgetProvider>? = when (kind) {
    "continue" -> ContinueLearningWidget::class.java
    "stats" -> LearningStatsWidget::class.java
    "daily" -> DailyLearningWidget::class.java
    "quick" -> QuickAccessWidget::class.java
    else -> null
  }

  fun updateAll(context: Context) {
    val manager = AppWidgetManager.getInstance(context)
    providers(context).forEach { provider ->
      val ids = manager.getAppWidgetIds(ComponentName(context, provider))
      if (ids.isNotEmpty()) update(context, manager, provider, ids)
    }
  }

  fun updateProvider(context: Context, provider: Class<out AppWidgetProvider>) {
    val manager = AppWidgetManager.getInstance(context)
    val ids = manager.getAppWidgetIds(ComponentName(context, provider))
    if (ids.isNotEmpty()) update(context, manager, provider, ids)
  }

  private fun update(
    context: Context,
    manager: AppWidgetManager,
    provider: Class<out AppWidgetProvider>,
    ids: IntArray,
  ) {
    val snapshot = WidgetStore.read(context)
    ids.forEach { id ->
      val views = when (provider) {
        ContinueLearningWidget::class.java -> continueViews(context, snapshot)
        LearningStatsWidget::class.java -> statsViews(context, snapshot)
        DailyLearningWidget::class.java -> dailyViews(context, snapshot)
        QuickAccessWidget::class.java -> quickViews(context, snapshot)
        else -> null
      } ?: return@forEach
      manager.updateAppWidget(id, views)
    }
  }

  private fun continueViews(context: Context, snapshot: WidgetSnapshot): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.widget_continue)
    if (snapshot.authed && snapshot.courseTitle != null) {
      views.setTextViewText(R.id.widget_course_title, snapshot.courseTitle)
      views.setTextViewText(
        R.id.widget_lesson_title,
        snapshot.lessonTitle ?: "Kaldığınız yerden devam edin",
      )
      views.setProgressBar(R.id.widget_progress, 100, snapshot.progressPercent, false)
      views.setTextViewText(R.id.widget_progress_label, "%${snapshot.progressPercent} tamamlandı")
      val path = when {
        snapshot.lessonId != null -> "/lesson/${snapshot.lessonId}"
        snapshot.courseId != null -> "/course-preview/${snapshot.courseId}"
        else -> "/explore"
      }
      views.setOnClickPendingIntent(R.id.widget_root, deepLink(context, path, 101))
    } else {
      views.setTextViewText(R.id.widget_course_title, "BEÜN Academy")
      views.setTextViewText(R.id.widget_lesson_title, "Başlamak için dokunun")
      views.setProgressBar(R.id.widget_progress, 100, 0, false)
      views.setTextViewText(R.id.widget_progress_label, "Eğitimleri keşfedin")
      views.setOnClickPendingIntent(R.id.widget_root, deepLink(context, "/explore", 101))
    }
    return views
  }

  private fun statsViews(context: Context, snapshot: WidgetSnapshot): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.widget_stats)
    if (snapshot.authed) {
      views.setTextViewText(R.id.widget_active_courses, snapshot.activeCourses.toString())
      views.setTextViewText(R.id.widget_completed_lessons, snapshot.completedLessons.toString())
      views.setOnClickPendingIntent(R.id.widget_root, deepLink(context, "/my-learning", 102))
    } else {
      views.setTextViewText(R.id.widget_active_courses, "0")
      views.setTextViewText(R.id.widget_completed_lessons, "0")
      views.setOnClickPendingIntent(R.id.widget_root, deepLink(context, "/explore", 102))
    }
    return views
  }

  private fun dailyViews(context: Context, snapshot: WidgetSnapshot): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.widget_daily)
    if (snapshot.authed && snapshot.dailyGoalMinutes > 0) {
      views.setTextViewText(
        R.id.widget_daily_value,
        "${snapshot.todayMinutes} / ${snapshot.dailyGoalMinutes} dk",
      )
      views.setTextViewText(
        R.id.widget_daily_hint,
        if (snapshot.todayMinutes >= snapshot.dailyGoalMinutes) "Günlük hedef tamamlandı"
        else "Bugünkü hedefiniz için dokunun",
      )
    } else {
      views.setTextViewText(R.id.widget_daily_value, "Hedef belirleyin")
      views.setTextViewText(R.id.widget_daily_hint, "Günlük öğrenme hedefi için dokunun")
    }
    val targetPath = if (snapshot.authed) "/settings/learning" else "/explore"
    views.setOnClickPendingIntent(R.id.widget_root, deepLink(context, targetPath, 103))
    return views
  }

  private fun quickViews(context: Context, snapshot: WidgetSnapshot): RemoteViews {
    val views = RemoteViews(context.packageName, R.layout.widget_quick)
    views.setOnClickPendingIntent(R.id.widget_action_explore, deepLink(context, "/explore", 104))
    views.setOnClickPendingIntent(R.id.widget_action_learning, deepLink(context, "/my-learning", 105))
    views.setOnClickPendingIntent(R.id.widget_action_saved, deepLink(context, "/saved", 106))
    val continuePath = if (snapshot.authed && snapshot.lessonId != null) {
      "/lesson/${snapshot.lessonId}"
    } else if (snapshot.authed && snapshot.courseId != null) {
      "/course-preview/${snapshot.courseId}"
    } else {
      "/home"
    }
    views.setOnClickPendingIntent(R.id.widget_action_continue, deepLink(context, continuePath, 107))
    return views
  }

  private fun deepLink(context: Context, path: String, requestCode: Int): PendingIntent {
    val scheme = resolveScheme(context.packageName)
    val normalizedPath = if (path.startsWith("/")) path else "/$path"
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse("$scheme://$normalizedPath")).apply {
      setPackage(context.packageName)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    }
    return PendingIntent.getActivity(
      context,
      requestCode,
      intent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
  }
}
