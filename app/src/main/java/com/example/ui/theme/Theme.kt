package com.example.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

private val LightColorScheme = lightColorScheme(
    primary = NityaDeepEmerald,
    onPrimary = Color.White,
    primaryContainer = TealLight,
    onPrimaryContainer = NityaDeepEmerald,
    secondary = NityaEmerald,
    onSecondary = Color.White,
    secondaryContainer = NityaGoldLight,
    onSecondaryContainer = NityaDeepEmerald,
    tertiary = NityaGold,
    onTertiary = NityaDeepEmerald,
    surface = SurfaceBackground,
    onSurface = TextDark,
    surfaceVariant = TealLight,
    onSurfaceVariant = TextMuted,
    background = SurfaceBackground,
    onBackground = TextDark,
    outline = BorderMuted,
    outlineVariant = BorderMuted.copy(alpha = 0.65f),
    error = EmergencyRed,
    onError = Color.White,
    errorContainer = EmergencyBg,
    onErrorContainer = EmergencyRed
)

@Composable
fun NityaAyuTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    isHindi: Boolean = false,
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = LightColorScheme,
        typography = if (isHindi) HindiTypography else Typography,
        content = content
    )
}
