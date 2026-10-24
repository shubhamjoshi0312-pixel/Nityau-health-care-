package com.example.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val LightColorScheme = lightColorScheme(
  primary = TealPrimary,
  onPrimary = Color.White,
  primaryContainer = TealLight,
  onPrimaryContainer = TealDark,
  secondary = AyushmanOrange,
  onSecondary = Color.White,
  secondaryContainer = AyushmanOrangeLight,
  onSecondaryContainer = AyushmanOrange,
  surface = SurfaceBackground,
  onSurface = TextDark,
  background = SurfaceBackground,
  onBackground = TextDark
)

@Composable
fun NityaAyuTheme(
  darkTheme: Boolean = isSystemInDarkTheme(),
  content: @Composable () -> Unit
) {
  MaterialTheme(
    colorScheme = LightColorScheme,
    typography = Typography,
    content = content
  )
}
