package com.example

import com.example.notification.MedicineReminderSpeech
import org.junit.Assert.assertEquals
import org.junit.Test

class MedicineReminderSpeechTest {
  @Test
  fun hindiReminderUsesRequestedHindiPhrase() {
    assertEquals("दवाई लेने का समय हो गया है", MedicineReminderSpeech.message(true))
  }

  @Test
  fun englishReminderUsesEnglishPhrase() {
    assertEquals("It is time to take your medicine", MedicineReminderSpeech.message(false))
  }
}
