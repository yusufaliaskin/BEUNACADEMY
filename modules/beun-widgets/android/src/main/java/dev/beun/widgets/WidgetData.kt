package dev.beun.widgets

import android.content.Context
import org.json.JSONObject

data class WidgetSnapshot(
  val authed: Boolean = false,
  val courseId: String? = null,
  val courseTitle: String? = null,
  val lessonId: String? = null,
  val lessonTitle: String? = null,
  val progressPercent: Int = 0,
  val activeCourses: Int = 0,
  val completedLessons: Int = 0,
  val dailyGoalMinutes: Int = 0,
  val todayMinutes: Int = 0,
) {
  companion object {
    fun fromJson(raw: String?): WidgetSnapshot {
      if (raw.isNullOrBlank()) return WidgetSnapshot()
      return try {
        val json = JSONObject(raw)
        WidgetSnapshot(
          authed = json.optBoolean("authed", false),
          courseId = json.optString("courseId").takeIf { it.isNotBlank() },
          courseTitle = json.optString("courseTitle").takeIf { it.isNotBlank() },
          lessonId = json.optString("lessonId").takeIf { it.isNotBlank() },
          lessonTitle = json.optString("lessonTitle").takeIf { it.isNotBlank() },
          progressPercent = json.optInt("progressPercent", 0).coerceIn(0, 100),
          activeCourses = json.optInt("activeCourses", 0).coerceAtLeast(0),
          completedLessons = json.optInt("completedLessons", 0).coerceAtLeast(0),
          dailyGoalMinutes = json.optInt("dailyGoalMinutes", 0).coerceAtLeast(0),
          todayMinutes = json.optInt("todayMinutes", 0).coerceAtLeast(0),
        )
      } catch (_: Exception) {
        WidgetSnapshot()
      }
    }
  }
}

/** Private, non-secret snapshot shared with the widgets. No tokens or identifiers. */
object WidgetStore {
  private const val PREFS = "beun_widgets"
  private const val KEY = "snapshot"

  fun write(context: Context, raw: String) {
    context.applicationContext
      .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit()
      .putString(KEY, raw)
      .apply()
  }

  fun read(context: Context): WidgetSnapshot =
    WidgetSnapshot.fromJson(
      context.applicationContext
        .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        .getString(KEY, null)
    )

  fun clear(context: Context) {
    context.applicationContext
      .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
      .edit()
      .remove(KEY)
      .apply()
  }
}
