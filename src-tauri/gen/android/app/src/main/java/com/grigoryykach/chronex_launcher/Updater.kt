package com.grigoryykach.chronex_launcher

import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * The new version goes from the network straight into a system install session: there is never an APK
 * file of it. The session is committed only if the SHA-256 is the announced one; Android itself refuses
 * another signature or a lower version.
 */
object Updater {
  private const val ID = 2
  private const val CHANNEL = "update"

  @Volatile var phase = "idle" // idle, downloading, installing
  @Volatile var received = 0L
  @Volatile var error = "" // network, signature, space, refused, playing, failed
  @Volatile private var run = 0 // a cancelled download sees another number and stops

  private var activity: Activity? = null
  private var confirm: Intent? = null

  private fun prefs(context: Context) = context.getSharedPreferences("update", Context.MODE_PRIVATE)

  private fun timing(context: Context) = context.getSharedPreferences("timer", Context.MODE_PRIVATE).getLong("startedAt", 0) != 0L

  fun start(context: Context, args: UpdateArgs) {
    cancel(context)
    val mine = run
    phase = "downloading"
    received = 0
    prefs(context).edit().putString("title", args.title).putString("channel", args.channel).apply()
    Thread { download(context, args, mine) }.start()
  }

  /** Also throws away every session this app left unfinished. */
  @Synchronized
  fun cancel(context: Context) {
    run++
    phase = "idle"
    error = ""
    confirm = null
    val installer = context.packageManager.packageInstaller
    for (s in installer.mySessions) {
      try { installer.abandonSession(s.sessionId) } catch (e: Exception) { Log.w("Chronex", "abandon: $e") }
    }
  }

  @Synchronized
  private fun failed(context: Context, code: String, mine: Int) {
    if (mine != run) return
    cancel(context)
    error = code
  }

  private class Stop(val code: String) : Exception(code)

  private fun download(context: Context, args: UpdateArgs, mine: Int) {
    var connection: HttpURLConnection? = null
    try {
      val installer = context.packageManager.packageInstaller
      val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
      params.setAppPackageName(context.packageName)
      params.setSize(args.size)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
      val id = try { installer.createSession(params) } catch (e: IOException) { throw Stop("space") }
      installer.openSession(id).use { session ->
        connection = (URL(args.url).openConnection() as HttpURLConnection).apply {
          connectTimeout = 30_000
          readTimeout = 60_000
        }
        val input = try {
          connection!!.inputStream // throws for 404 and friends
        } catch (e: IOException) { throw Stop("network") }
        val out = try { session.openWrite("base.apk", 0, args.size) } catch (e: IOException) { throw Stop("space") }
        val digest = MessageDigest.getInstance("SHA-256")
        out.use {
          val buffer = ByteArray(64 * 1024)
          var count = 0L // this thread's own: a cancelled one must not count into the next download
          while (true) {
            if (mine != run) return
            val n = try { input.read(buffer) } catch (e: IOException) { throw Stop("network") }
            if (mine != run) return // cancelled while the read was waiting
            if (n < 0) break
            if (count + n > args.size) throw Stop("signature")
            try { it.write(buffer, 0, n) } catch (e: IOException) { throw Stop("space") }
            digest.update(buffer, 0, n)
            count += n
            synchronized(this) { if (mine == run) received = count }
          }
          if (count < args.size) throw Stop("network")
          session.fsync(it)
        }
        if (!digest.digest().joinToString("") { "%02x".format(it) }.equals(args.sha256, ignoreCase = true)) throw Stop("signature")
        synchronized(this) {
          if (mine != run) return
          if (timing(context)) throw Stop("playing")
          phase = "installing"
          val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
          val status = PendingIntent.getBroadcast(context, id, Intent(context, InstallReceiver::class.java), flags)
          session.commit(status.intentSender)
        }
      }
    } catch (e: Stop) {
      failed(context, e.code, mine)
    } catch (e: Exception) {
      Log.w("Chronex", "update: $e")
      failed(context, "failed", mine)
    } finally {
      connection?.disconnect()
    }
  }

  fun status(context: Context, intent: Intent) {
    val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
    Log.i("Chronex", "install: $status ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}")
    when (status) {
      PackageInstaller.STATUS_PENDING_USER_ACTION -> {
        @Suppress("DEPRECATION")
        confirm = intent.getParcelableExtra(Intent.EXTRA_INTENT)
        activity?.let { ask(it) } // else when the app is back
      }
      PackageInstaller.STATUS_SUCCESS -> {}
      else -> if (phase != "idle") failed(context, when (status) {
        PackageInstaller.STATUS_FAILURE_ABORTED -> "refused"
        PackageInstaller.STATUS_FAILURE_STORAGE -> "space"
        PackageInstaller.STATUS_FAILURE_CONFLICT, PackageInstaller.STATUS_FAILURE_INVALID -> "signature"
        else -> "failed"
      }, run)
    }
  }

  private fun ask(on: Activity) {
    val screen = confirm ?: return
    confirm = null
    on.startActivity(screen)
  }

  fun resumed(on: Activity) {
    activity = on
    ask(on)
  }

  fun paused() {
    activity = null
  }

  /** After the replacement: Android 9 and older let the app open itself, newer ones only a notification. */
  fun replaced(context: Context) {
    val kept = prefs(context)
    val title = kept.getString("title", null) ?: return
    val channel = kept.getString("channel", "Updates")
    kept.edit().clear().apply()
    val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return context.startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    val manager = context.getSystemService(NotificationManager::class.java)
    if (!manager.areNotificationsEnabled()) return
    manager.createNotificationChannel(NotificationChannel(CHANNEL, channel, NotificationManager.IMPORTANCE_DEFAULT))
    manager.notify(ID, NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.ic_timer)
      .setContentTitle(title)
      .setContentIntent(PendingIntent.getActivity(context, 1, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
      .setAutoCancel(true)
      .build())
  }
}

/** What the system says about the committed session. */
class InstallReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) = Updater.status(context, intent)
}
