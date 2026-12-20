package com.example

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.test.core.app.ApplicationProvider
import com.example.data.preferences.AppPreferencesRepository
import com.example.data.preferences.AppPreferencesRepository.Companion.PREF_IS_HINDI
import com.example.data.preferences.AppPreferencesRepository.Companion.PREF_PREFERRED_LOCALE
import com.example.data.preferences.appPreferencesDataStore
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LanguagePreferencePersistenceTest {
  private lateinit var context: Context
  private lateinit var repository: AppPreferencesRepository

  @Before
  fun setUp() = runBlocking {
    context = ApplicationProvider.getApplicationContext()
    context.appPreferencesDataStore.edit { it.clear() }
    repository = AppPreferencesRepository.getInstance(context)
  }

  @After
  fun tearDown() {
    runBlocking {
      context.appPreferencesDataStore.edit { it.clear() }
    }
  }

  @Test
  fun legacyHindiFlagMigratesAndExplicitLocalePersistsAcrossRepositoryReads() = runBlocking {
    // Existing installations that only stored the legacy flag retain their choice.
    context.appPreferencesDataStore.edit { it[PREF_IS_HINDI] = false }
    var saved = repository.preferencesFlow.first()
    assertEquals("en-IN", saved.preferredLocale)
    assertFalse(saved.isHindi)

    context.appPreferencesDataStore.edit { it[PREF_IS_HINDI] = true }
    saved = repository.preferencesFlow.first()
    assertEquals("hi-IN", saved.preferredLocale)
    assertTrue(saved.isHindi)

    // An explicit account locale takes precedence over the legacy boolean.
    repository.setPreferredLocale("mr-IN")
    saved = repository.preferencesFlow.first()
    assertEquals("mr-IN", saved.preferredLocale)
    assertFalse(saved.isHindi)
    assertEquals("mr-IN", context.appPreferencesDataStore.data.first()[PREF_PREFERRED_LOCALE])
  }

  @Test
  fun unsupportedLocaleIsRejectedWithoutOverwritingSavedPreference() = runBlocking {
    repository.setPreferredLocale("en-IN")

    assertThrows(IllegalArgumentException::class.java) {
      runBlocking { repository.setPreferredLocale("xx-XX") }
    }

    assertEquals("en-IN", repository.preferencesFlow.first().preferredLocale)
  }
}
