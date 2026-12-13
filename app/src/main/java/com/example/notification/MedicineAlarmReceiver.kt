package com.example.notification

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.core.app.NotificationCompat
import android.Manifest
import android.content.pm.PackageManager
import androidx.core.content.ContextCompat
import com.example.MainActivity
import com.example.data.preferences.AppPreferencesRepository
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

class MedicineAlarmReceiver : BroadcastReceiver() {

  companion object {
    // Versioned channel: Android does not allow apps to change the sound of an existing channel.
    const val CHANNEL_ID = "nitya_ayu_med_reminders_v2"
    const val ACTION_OPEN_MEDICINE_REMINDER_NOTIFICATION =
      "com.example.ACTION_OPEN_MEDICINE_REMINDER_NOTIFICATION"
    const val EXTRA_NOTIFICATION_EVENT_ID = "EXTRA_NOTIFICATION_EVENT_ID"
  }

  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action != MedicineAlarmScheduler.ACTION_MEDICINE_REMINDER) return

    val reminderId = intent.getStringExtra(MedicineAlarmScheduler.EXTRA_REMINDER_ID) ?: return
    val patientId = intent.getStringExtra(MedicineAlarmScheduler.EXTRA_PATIENT_ID) ?: ""
    val medName = intent.getStringExtra(MedicineAlarmScheduler.EXTRA_MEDICINE_NAME) ?: "Prescribed Medication"
    val dosage = intent.getStringExtra(MedicineAlarmScheduler.EXTRA_DOSAGE) ?: "Scheduled Dose"

    val notificationManager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return

    // Runtime permission guard for Android 13+ (API 33+).
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val hasPermission = ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.POST_NOTIFICATIONS
      ) == PackageManager.PERMISSION_GRANTED
      if (!hasPermission) return
    }

    // A new channel ID is required because Android preserves the user's settings for old channels.
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val alarmSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
      val alarmAudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()
      val channel = NotificationChannel(
        CHANNEL_ID,
        "Medication Alarm & Voice (दवा अलार्म और आवाज़)",
        NotificationManager.IMPORTANCE_HIGH
      ).apply {
        description = "Audible and vibrating scheduled medication reminders"
        enableVibration(true)
        setSound(alarmSound, alarmAudioAttributes)
      }
      notificationManager.createNotificationChannel(channel)
    }

    // Tapping the alert opens the relevant reminder without exposing health details on the lock screen.
    val notificationEventId =
      "med_evt_${reminderId}_${System.currentTimeMillis()}_${java.util.UUID.randomUUID()}"
    val tapIntent = Intent(context, MainActivity::class.java).apply {
      action = ACTION_OPEN_MEDICINE_REMINDER_NOTIFICATION
      data = android.net.Uri.Builder()
        .scheme("nityaayu")
        .authority("medicine_reminder_tap")
        .appendPath(patientId)
        .appendPath(reminderId)
        .build()
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
      putExtra("EXTRA_OPEN_MEDICINE_REMINDERS", true)
      putExtra("EXTRA_PATIENT_ID", patientId)
      putExtra("EXTRA_REMINDER_ID", reminderId)
      putExtra(EXTRA_NOTIFICATION_EVENT_ID, notificationEventId)
    }
    val contentPendingIntent = PendingIntent.getActivity(
      context,
      reminderId.hashCode(),
      tapIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    // Read the user's language and audio preference together.
    val (audioAlertsEnabled, isHindi) = try {
      runBlocking {
        val preferences = AppPreferencesRepository.getInstance(context).preferencesFlow.first()
        preferences.audioAlertsEnabled to preferences.isHindi
      }
    } catch (_: Exception) {
      true to false
    }

    val brandAccentColor = 0xFF087A55.toInt()
    val publicNotification = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(com.example.R.drawable.ic_stat_ayuvdwar_reminder)
      .setColor(brandAccentColor)
      .setContentTitle("AYUVDWAR: Health Reminder")
      .setContentText("A scheduled dose alert is due now.")
      .setAutoCancel(true)
      .build()

    val notificationTitle = if (isHindi) "AYUVDWAR: दवा लेने का समय" else "AYUVDWAR: Medicine Time"
    val notificationText = if (isHindi) {
      "दवाई लेने का समय हो गया है। कृपया अपनी निर्धारित दवाई लें।"
    } else {
      "It is time to take your medicine. Please take your prescribed dose."
    }
    val notificationBuilder = NotificationCompat.Builder(context, CHANNEL_ID)
      .setSmallIcon(com.example.R.drawable.ic_stat_ayuvdwar_reminder)
      .setColor(brandAccentColor)
      .setContentTitle(notificationTitle)
      .setContentText(notificationText)
      .setStyle(NotificationCompat.BigTextStyle().bigText(notificationText))
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
      .setPublicVersion(publicNotification)
      .setContentIntent(contentPendingIntent)
      .setAutoCancel(true)
      .setSilent(!audioAlertsEnabled)

    // Pre-O devices need explicit default sound/vibration flags; O+ uses the channel above.
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O && audioAlertsEnabled) {
      notificationBuilder.setDefaults(NotificationCompat.DEFAULT_SOUND or NotificationCompat.DEFAULT_VIBRATE)
    }

    notificationManager.notify(reminderId, reminderId.hashCode(), notificationBuilder.build())

    // Speak the reminder in the selected language. goAsync keeps the receiver alive until TTS completes.
    if (audioAlertsEnabled) {
      speakReminder(context.applicationContext, isHindi)
    }
  }

  private fun speakReminder(context: Context, isHindi: Boolean) {
    val pendingResult = goAsync()
    val finished = AtomicBoolean(false)
    var textToSpeech: TextToSpeech? = null

    fun finish() {
      if (finished.compareAndSet(false, true)) {
        runCatching { textToSpeech?.stop() }
        runCatching { textToSpeech?.shutdown() }
        pendingResult.finish()
      }
    }

    try {
      textToSpeech = TextToSpeech(context) { status ->
        if (status != TextToSpeech.SUCCESS) {
          finish()
          return@TextToSpeech
        }

        val engine = textToSpeech ?: run {
          finish()
          return@TextToSpeech
        }
        val preferredLocale = if (isHindi) Locale("hi", "IN") else Locale.US
        val languageResult = runCatching { engine.setLanguage(preferredLocale) }
          .getOrDefault(TextToSpeech.LANG_NOT_SUPPORTED)
        val speechText = if (isHindi && languageResult >= TextToSpeech.LANG_AVAILABLE) {
          "दवाई लेने का समय हो गया है। कृपया अपनी निर्धारित दवाई लें।"
        } else {
          "It is time to take your medicine. Please take your prescribed dose."
        }

        engine.setSpeechRate(0.95f)
        engine.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
          override fun onStart(utteranceId: String?) = Unit
          override fun onDone(utteranceId: String?) = finish()
          @Deprecated("Deprecated by Android")
          override fun onError(utteranceId: String?) = finish()
          override fun onError(utteranceId: String?, errorCode: Int) = finish()
        })

        val result = engine.speak(
          speechText,
          TextToSpeech.QUEUE_FLUSH,
          Bundle(),
          "medicine_reminder_${System.currentTimeMillis()}"
        )
        if (result == TextToSpeech.ERROR) finish()
      }
    } catch (_: Exception) {
      finish()
    }
  }
}
