package com.example.notification

import android.content.Context
import android.media.AudioAttributes
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Speaks a short, privacy-preserving medication reminder.
 * Medication names and dosage are deliberately never spoken aloud.
 */
internal object MedicineReminderSpeech {
  fun message(isHindi: Boolean): String =
    if (isHindi) "दवाई लेने का समय हो गया है" else "It is time to take your medicine"

  fun speak(context: Context, isHindi: Boolean, onFinished: () -> Unit) {
    val mainHandler = Handler(Looper.getMainLooper())
    val finished = AtomicBoolean(false)
    var engine: TextToSpeech? = null

    fun finish() {
      if (finished.compareAndSet(false, true)) {
        mainHandler.removeCallbacksAndMessages(null)
        engine?.shutdown()
        onFinished()
      }
    }

    // A receiver must not keep the process alive indefinitely if a device has no TTS engine.
    mainHandler.postDelayed({ finish() }, 12_000L)

    try {
      engine = TextToSpeech(context) { status ->
        if (status != TextToSpeech.SUCCESS || finished.get()) {
          finish()
          return@TextToSpeech
        }

        val requestedLocale = if (isHindi) Locale("hi", "IN") else Locale.US
        val requestedResult = engine?.setLanguage(requestedLocale)
        val actualMessage = if (
          requestedResult == TextToSpeech.LANG_MISSING_DATA ||
          requestedResult == TextToSpeech.LANG_NOT_SUPPORTED
        ) {
          engine?.setLanguage(Locale.US)
          message(false)
        } else {
          message(isHindi)
        }

        engine?.setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
        )
        engine?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
          override fun onStart(utteranceId: String?) = Unit
          override fun onDone(utteranceId: String?) = finish()
          @Deprecated("Deprecated in Java")
          override fun onError(utteranceId: String?) = finish()
          override fun onError(utteranceId: String?, errorCode: Int) = finish()
        })
        val params = Bundle().apply {
          putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, 1.0f)
        }
        val result = engine?.speak(
          actualMessage,
          TextToSpeech.QUEUE_FLUSH,
          params,
          "ayuvdwar_medicine_reminder"
        ) ?: TextToSpeech.ERROR
        if (result == TextToSpeech.ERROR) finish()
      }
    } catch (_: Exception) {
      finish()
    }
  }
}
