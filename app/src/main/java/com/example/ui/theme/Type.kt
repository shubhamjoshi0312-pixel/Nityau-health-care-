package com.example.ui.theme

import android.os.Build
import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.example.R

private val isLocalRobolectricJvm: Boolean =
    Build.FINGERPRINT.equals("robolectric", ignoreCase = true)

/**
 * Primary Latin FontFamily (Plus Jakarta Sans) with strictly unique FontWeight entries.
 * Never combine two font files with the same (FontWeight, FontStyle) inside a single FontFamily,
 * as Compose's FontListFontFamily rejects duplicate weight/style pairs at runtime on Android devices.
 */
val NityaAyuFontFamily: FontFamily = if (isLocalRobolectricJvm) {
    FontFamily.Default
} else {
    FontFamily(
        Font(R.font.plus_jakarta_sans, FontWeight.Normal),
        Font(R.font.plus_jakarta_sans, FontWeight.Medium),
        Font(R.font.plus_jakarta_sans, FontWeight.SemiBold),
        Font(R.font.plus_jakarta_sans, FontWeight.Bold),
        Font(R.font.plus_jakarta_sans, FontWeight.ExtraBold)
    )
}

/**
 * Dedicated Devanagari FontFamily (Noto Sans Devanagari) for Hindi UI rendering with
 * strictly unique FontWeight entries.
 */
val AyuvdwarDevanagariFontFamily: FontFamily = if (isLocalRobolectricJvm) {
    FontFamily.Default
} else {
    FontFamily(
        Font(R.font.noto_sans_devanagari, FontWeight.Normal),
        Font(R.font.noto_sans_devanagari, FontWeight.Medium),
        Font(R.font.noto_sans_devanagari, FontWeight.SemiBold),
        Font(R.font.noto_sans_devanagari, FontWeight.Bold),
        Font(R.font.noto_sans_devanagari, FontWeight.ExtraBold)
    )
}

fun buildAyuvdwarTypography(isHindi: Boolean): Typography {
    val activeFontFamily = if (isHindi) AyuvdwarDevanagariFontFamily else NityaAyuFontFamily
    return Typography(
        displaySmall = TextStyle(
            fontFamily = activeFontFamily,
            fontWeight = FontWeight.Bold,
            fontSize = 32.sp,
            lineHeight = 40.sp,
            letterSpacing = 0.sp
        ),
        headlineMedium = TextStyle(
            fontFamily = activeFontFamily,
            fontWeight = FontWeight.Bold,
            fontSize = 26.sp,
            lineHeight = 34.sp,
            letterSpacing = 0.sp
        ),
        headlineSmall = TextStyle(
            fontFamily = activeFontFamily,
            fontWeight = FontWeight.Bold,
            fontSize = 24.sp,
            lineHeight = 32.sp,
            letterSpacing = 0.sp
        ),
        titleLarge = TextStyle(
            fontFamily = activeFontFamily,
            fontWeight = FontWeight.Bold,
            fontSize = 22.sp,
            lineHeight = 29.sp,
            letterSpacing = 0.sp
        ),
        titleMedium = TextStyle(
            fontFamily = activeFontFamily,
            fontWeight = FontWeight.SemiBold,
            fontSize = 18.sp,
            lineHeight = 25.sp,
            letterSpacing = 0.15.sp
        ),
        titleSmall = TextStyle(
            fontFamily = activeFontFamily,
            fontWeight = FontWeight.SemiBold,
            fontSize = 15.sp,
            lineHeight = 21.sp,
            letterSpacing = 0.1.sp
        ),
        bodyLarge = TextStyle(
            fontFamily = activeFontFamily,
            fontWeight = FontWeight.Normal,
            fontSize = 16.sp,
            lineHeight = 24.sp,
            letterSpacing = 0.35.sp
        ),
        bodyMedium = TextStyle(
            fontFamily = activeFontFamily,
            fontWeight = FontWeight.Normal,
            fontSize = 14.sp,
            lineHeight = 21.sp,
            letterSpacing = 0.25.sp
        ),
        bodySmall = TextStyle(
            fontFamily = activeFontFamily,
            fontWeight = FontWeight.Normal,
            fontSize = 12.sp,
            lineHeight = 18.sp,
            letterSpacing = 0.25.sp
        ),
        labelLarge = TextStyle(
            fontFamily = activeFontFamily,
            fontWeight = FontWeight.SemiBold,
            fontSize = 14.sp,
            lineHeight = 20.sp,
            letterSpacing = 0.1.sp
        ),
        labelMedium = TextStyle(
            fontFamily = activeFontFamily,
            fontWeight = FontWeight.Medium,
            fontSize = 12.sp,
            lineHeight = 17.sp,
            letterSpacing = 0.4.sp
        ),
        labelSmall = TextStyle(
            fontFamily = activeFontFamily,
            fontWeight = FontWeight.Medium,
            fontSize = 11.sp,
            lineHeight = 16.sp,
            letterSpacing = 0.4.sp
        )
    )
}

val Typography: Typography = buildAyuvdwarTypography(isHindi = false)
val HindiTypography: Typography = buildAyuvdwarTypography(isHindi = true)
