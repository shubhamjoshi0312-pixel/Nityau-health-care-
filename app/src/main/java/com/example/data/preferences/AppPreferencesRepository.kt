package com.example.data.preferences

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.*
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.map
import java.io.IOException

// Application-scoped single DataStore instance
val Context.appPreferencesDataStore: DataStore<Preferences> by preferencesDataStore(name = "nitya_ayu_user_preferences")

data class AppUserPreferences(
  val isHindi: Boolean = false,
  val largeFontMode: Boolean = false,
  val audioAlertsEnabled: Boolean = true
)

class AppPreferencesRepository(
  private val dataStore: DataStore<Preferences>
) {

  companion object {
    val PREF_IS_HINDI = booleanPreferencesKey("pref_is_hindi")
    val PREF_LARGE_FONT_MODE = booleanPreferencesKey("pref_large_font_mode")
    val PREF_AUDIO_ALERTS = booleanPreferencesKey("pref_audio_alerts_enabled")

    @Volatile
    private var INSTANCE: AppPreferencesRepository? = null

    fun getInstance(context: Context): AppPreferencesRepository {
      return INSTANCE ?: synchronized(this) {
        INSTANCE ?: AppPreferencesRepository(context.applicationContext.appPreferencesDataStore).also {
          INSTANCE = it
        }
      }
    }
  }

  val preferencesFlow: Flow<AppUserPreferences> = dataStore.data
    .catch { exception ->
      if (exception is IOException) {
        emit(emptyPreferences())
      } else {
        throw exception
      }
    }
    .map { preferences ->
      AppUserPreferences(
        isHindi = preferences[PREF_IS_HINDI] ?: false,
        largeFontMode = preferences[PREF_LARGE_FONT_MODE] ?: false,
        audioAlertsEnabled = preferences[PREF_AUDIO_ALERTS] ?: true
      )
    }

  suspend fun setLanguage(isHindi: Boolean) {
    dataStore.edit { preferences ->
      preferences[PREF_IS_HINDI] = isHindi
    }
  }

  suspend fun setLargeFontMode(enabled: Boolean) {
    dataStore.edit { preferences ->
      preferences[PREF_LARGE_FONT_MODE] = enabled
    }
  }

  suspend fun setAudioAlertsEnabled(enabled: Boolean) {
    dataStore.edit { preferences ->
      preferences[PREF_AUDIO_ALERTS] = enabled
    }
  }
}
