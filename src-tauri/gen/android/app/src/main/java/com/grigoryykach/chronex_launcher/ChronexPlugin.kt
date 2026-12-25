package com.grigoryykach.chronex_launcher

import android.Manifest
import android.accounts.Account
import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Log
import android.webkit.MimeTypeMap
import androidx.activity.result.ActivityResult
import androidx.activity.result.IntentSenderRequest
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.FileProvider
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.JSArray
import app.tauri.plugin.Plugin
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.auth.api.identity.RevokeAccessRequest
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.Scope
import java.io.File

@InvokeArg
class AuthorizeArgs {
  var interactive: Boolean = false
  var email: String? = null
}

@InvokeArg
class TextArgs {
  var token: String? = null
  var email: String? = null
  var url: String? = null
  var path: String? = null
  var color: Int = 0
}

@InvokeArg
class UpdateArgs {
  var url: String = ""
  var size: Long = 0
  var sha256: String = ""
  var title: String = ""
  var channel: String = ""
}

@InvokeArg
class TimerArgs {
  var startedAt: Long = 0
  var title: String = ""
  var text: String = ""
  var stop: String = ""
  var channel: String = ""
  var dir: String = ""
}

/** What the Rust side (`phone.rs`) asks Android for. The errors are codes. */
@TauriPlugin
class ChronexPlugin(private val activity: Activity) : Plugin(activity) {
  // Same scopes as the website and the desktop launcher.
  private val scopes = listOf(
    "https://www.googleapis.com/auth/drive.appdata",
    "https://www.googleapis.com/auth/userinfo.profile",
    "https://www.googleapis.com/auth/userinfo.email",
  ).map { Scope(it) }

  private val auth get() = Identity.getAuthorizationClient(activity)

  private fun account(email: String) = Account(email, "com.google")

  /** The file being saved while the system's "save as" is open. */
  private var saving: File? = null

  // ───────── Google ─────────

  @Command
  fun authorize(invoke: Invoke) {
    val args = invoke.parseArgs(AuthorizeArgs::class.java)
    val request = AuthorizationRequest.builder().setRequestedScopes(scopes)
    args.email?.takeIf { it.isNotEmpty() }?.let { request.setAccount(account(it)) }
    auth.authorize(request.build())
      .addOnSuccessListener { result ->
        val screen = result.pendingIntent
        when {
          !result.hasResolution() -> granted(invoke, result)
          !args.interactive || screen == null -> invoke.reject("consent needed", "needs_consent")
          else -> startIntentSenderForResult(invoke, IntentSenderRequest.Builder(screen.intentSender).build(), "authorized")
        }
      }
      .addOnFailureListener { fail(invoke, it) }
  }

  @ActivityCallback
  fun authorized(invoke: Invoke, result: ActivityResult) {
    try {
      // Also after "cancel": the intent says why.
      granted(invoke, auth.getAuthorizationResultFromIntent(result.data))
    } catch (e: Exception) {
      if (result.data == null) invoke.reject("cancelled", "cancelled") else fail(invoke, e)
    }
  }

  private fun granted(invoke: Invoke, result: AuthorizationResult) {
    val token = result.accessToken ?: return invoke.reject("no token", "failed")
    val answer = JSObject()
    answer.put("token", token)
    answer.put("scopes", JSArray.from(result.grantedScopes.toTypedArray()))
    invoke.resolve(answer)
  }

  private fun fail(invoke: Invoke, e: Exception) {
    val status = (e as? ApiException)?.statusCode
    val message = e.message ?: ""
    Log.w("Chronex", "authorization failed: $status $message")
    val code = when {
      // No OAuth client of type Android for this package name and signing key.
      status == 10 || "28444" in message || "Developer console" in message -> "no_client"
      status == 16 || status == 12501 -> "cancelled"
      status == 7 -> "offline"
      else -> "failed"
    }
    invoke.reject(message, code)
  }

  @Command
  fun clearToken(invoke: Invoke) {
    val token = invoke.parseArgs(TextArgs::class.java).token ?: return invoke.resolve()
    auth.clearToken(ClearTokenRequest.builder().setToken(token).build()).addOnCompleteListener { invoke.resolve() }
  }

  @Command
  fun revoke(invoke: Invoke) {
    val email = invoke.parseArgs(TextArgs::class.java).email ?: return invoke.resolve()
    val request = RevokeAccessRequest.builder().setAccount(account(email)).setScopes(scopes).build()
    // Best effort, as on the desktop: signed out here either way.
    auth.revokeAccess(request).addOnCompleteListener { invoke.resolve() }
  }

  // ───────── links and files ─────────

  @Command
  fun openUrl(invoke: Invoke) {
    val url = Uri.parse(invoke.parseArgs(TextArgs::class.java).url ?: "")
    if (url.scheme != "https") return invoke.reject("not a link", "failed")
    try {
      activity.startActivity(Intent(Intent.ACTION_VIEW, url))
      invoke.resolve()
    } catch (e: Exception) {
      invoke.reject(e.message, "failed")
    }
  }

  @Command
  fun openDocument(invoke: Invoke) {
    val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
    startActivityForResult(invoke, intent, "opened")
  }

  @ActivityCallback
  fun opened(invoke: Invoke, result: ActivityResult) {
    val uri = result.data?.data ?: return invoke.resolve()
    // Not on the main thread: the provider may be a cloud one.
    Thread {
      try {
        val copy = File(activity.cacheDir, "in").apply { mkdirs() }.resolve("backup.json")
        activity.contentResolver.openInputStream(uri)!!.use { from -> copy.outputStream().use { from.copyTo(it) } }
        invoke.resolve(JSObject().put("path", copy.absolutePath))
      } catch (e: Exception) {
        invoke.reject(e.message, "failed")
      }
    }.start()
  }

  private fun mime(file: File) = MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension) ?: "application/octet-stream"

  private fun named(name: String) = JSObject().put("name", name)

  @Command
  fun saveDocument(invoke: Invoke) {
    val file = File(invoke.parseArgs(TextArgs::class.java).path!!)
    saving = file
    val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime(file)).putExtra(Intent.EXTRA_TITLE, file.name)
    startActivityForResult(invoke, intent, "saved")
  }

  @ActivityCallback
  fun saved(invoke: Invoke, result: ActivityResult) {
    val file = saving
    saving = null
    val uri = result.data?.data ?: return invoke.resolve(named(""))
    if (file == null) return invoke.reject("lost", "failed")
    Thread {
      try {
        write(file, uri)
        val name = activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
          ?.use { if (it.moveToFirst()) it.getString(0) else null }
        invoke.resolve(named(name ?: file.name))
      } catch (e: Exception) {
        invoke.reject(e.message, "failed")
      }
    }.start()
  }

  private fun write(file: File, uri: Uri) {
    activity.contentResolver.openOutputStream(uri, "wt")!!.use { to -> file.inputStream().use { it.copyTo(to) } }
  }

  /** Into Pictures without any permission; Android 8 and 9 would want one, so they get "save as". */
  @Command
  fun savePicture(invoke: Invoke) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return saveDocument(invoke)
    val file = File(invoke.parseArgs(TextArgs::class.java).path!!)
    try {
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, file.name)
        put(MediaStore.MediaColumns.MIME_TYPE, mime(file))
        put(MediaStore.MediaColumns.RELATIVE_PATH, "Pictures/Chronex")
      }
      val uri = activity.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)!!
      try { write(file, uri) } catch (e: Exception) { activity.contentResolver.delete(uri, null, null); throw e } // no empty picture left behind
      invoke.resolve(named(file.name))
    } catch (e: Exception) {
      invoke.reject(e.message, "failed")
    }
  }

  @Command
  fun share(invoke: Invoke) {
    val file = File(invoke.parseArgs(TextArgs::class.java).path!!)
    try {
      val copy = File(activity.cacheDir, "share").apply { mkdirs() }.resolve(file.name)
      file.copyTo(copy, overwrite = true)
      val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", copy)
      val send = Intent(Intent.ACTION_SEND).setType(mime(copy)).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      send.clipData = android.content.ClipData.newRawUri(null, uri) // the preview in the sheet
      activity.startActivity(Intent.createChooser(send, null).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
      invoke.resolve(named(file.name))
    } catch (e: Exception) {
      invoke.reject(e.message, "failed")
    }
  }

  // ───────── self-update ─────────

  private var update: UpdateArgs? = null

  @Command
  fun canInstall(invoke: Invoke) = invoke.resolve(JSObject().put("ok", activity.packageManager.canRequestPackageInstalls()))

  @Command
  fun installUpdate(invoke: Invoke) {
    val args = invoke.parseArgs(UpdateArgs::class.java)
    if (activity.packageManager.canRequestPackageInstalls()) return begin(invoke, args)
    update = args
    val screen = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${activity.packageName}"))
    startActivityForResult(invoke, screen, "allowed")
  }

  @ActivityCallback
  fun allowed(invoke: Invoke, result: ActivityResult) {
    val args = update
    update = null
    if (args != null && activity.packageManager.canRequestPackageInstalls()) begin(invoke, args) else invoke.reject("not allowed", "refused")
  }

  private fun begin(invoke: Invoke, args: UpdateArgs) {
    Updater.start(activity.applicationContext, args)
    invoke.resolve()
  }

  @Command
  fun updateProgress(invoke: Invoke) =
    invoke.resolve(JSObject().put("phase", Updater.phase).put("received", Updater.received).put("error", Updater.error))

  @Command
  fun cancelUpdate(invoke: Invoke) {
    Updater.cancel(activity.applicationContext)
    invoke.resolve()
  }

  // ───────── window and notification ─────────

  @Command
  fun setBackground(invoke: Invoke) {
    activity.window.decorView.setBackgroundColor(invoke.parseArgs(TextArgs::class.java).color)
    invoke.resolve()
  }

  @Command
  fun timer(invoke: Invoke) {
    val args = invoke.parseArgs(TimerArgs::class.java)
    if (args.startedAt == 0L) {
      TimerNotification.clear(activity)
      return invoke.resolve()
    }
    TimerNotification.keep(activity, args)
    TimerNotification.show(activity)
    askOnce()
    invoke.resolve()
  }

  /** At the first timer only. Refused: the timer runs all the same, without a notification. */
  private fun askOnce() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return
    if (activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return
    val prefs = activity.getSharedPreferences("asked", Activity.MODE_PRIVATE)
    if (prefs.getBoolean("notifications", false)) return
    prefs.edit().putBoolean("notifications", true).apply()
    ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
  }

  override fun onPause(activity: AppCompatActivity) {
    Updater.paused()
  }

  /** The permission window has closed, or the person swiped the notification away. */
  override fun onResume(activity: AppCompatActivity) {
    Updater.resumed(activity)
    TimerNotification.show(activity)
  }
}
