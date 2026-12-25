package com.grigoryykach.chronex_launcher

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat

/**
 * The running timer in the notification shade: the system counts the time itself, so nothing of the app
 * has to stay alive. What it shows is kept, to put it up again after a restart of the phone.
 */
object TimerNotification {
  private const val ID = 1
  private const val CHANNEL = "timer"

  private fun prefs(context: Context) = context.getSharedPreferences("timer", Context.MODE_PRIVATE)

  fun keep(context: Context, args: TimerArgs) {
    prefs(context).edit()
      .putLong("startedAt", args.startedAt).putString("title", args.title).putString("text", args.text)
      .putString("stop", args.stop).putString("channel", args.channel).putString("dir", args.dir)
      .apply()
  }

  fun show(context: Context) {
    val kept = prefs(context)
    val startedAt = kept.getLong("startedAt", 0)
    if (startedAt == 0L) return
    val manager = context.getSystemService(NotificationManager::class.java)
    if (!manager.areNotificationsEnabled()) return
    manager.createNotificationChannel(NotificationChannel(CHANNEL, kept.getString("channel", "Timer"), NotificationManager.IMPORTANCE_LOW))
    val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    val open = PendingIntent.getActivity(context, 0, context.packageManager.getLaunchIntentForPackage(context.packageName), flags)
    val stop = PendingIntent.getBroadcast(context, 0, Intent(context, StopReceiver::class.java).putExtra("dir", kept.getString("dir", null)), flags)
    val notification = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.ic_timer)
      .setContentTitle(kept.getString("title", ""))
      .setContentText(kept.getString("text", ""))
      .setWhen(startedAt).setShowWhen(true).setUsesChronometer(true)
      .setOngoing(true).setOnlyAlertOnce(true).setSilent(true)
      .setCategory(Notification.CATEGORY_STOPWATCH)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setContentIntent(open)
      .addAction(0, kept.getString("stop", "Stop"), stop)
      .build()
    manager.notify(ID, notification)
  }

  fun clear(context: Context) {
    prefs(context).edit().clear().apply()
    context.getSystemService(NotificationManager::class.java).cancel(ID)
  }
}

/** "Stop" in the notification: the Rust side writes the session, whether the app is open or not. */
class StopReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val dir = intent.getStringExtra("dir") ?: return
    System.loadLibrary("chronex_launcher_lib")
    stopTimer(dir)
    TimerNotification.clear(context)
  }

  private external fun stopTimer(dir: String)
}

/** A restart of the phone or an update of the app takes notifications down; the timer goes on. */
class RestoreReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) TimerNotification.show(context)
    if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) Updater.replaced(context)
  }
}
