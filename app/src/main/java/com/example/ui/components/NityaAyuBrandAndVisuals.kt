package com.example.ui.components

import androidx.annotation.DrawableRes
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.R
import com.example.ui.theme.*

/**
 * Enumerates all 20 required visual assets in the NityaAyu Image Design System.
 */
enum class NityaAyuVisualAsset(
    @DrawableRes val illustrationRes: Int,
    @DrawableRes val photoRes: Int?,
    val titleEn: String,
    val titleHi: String,
    val subtitleEn: String,
    val subtitleHi: String
) {
    PATIENT_HERO_BANNER(
        illustrationRes = R.drawable.ayuvdwar_logo_symbol,
        photoRes = R.drawable.img_patient_hero_banner,
        titleEn = "Trusted Indian Family & Home Healthcare",
        titleHi = "विश्वसनीय भारतीय पारिवारिक एवं होम हेल्थकेयर",
        subtitleEn = "Verified Doctors • NABL Labs • Staff Nurses • GDA Care • Pharmacy",
        subtitleHi = "सत्यापित डॉक्टर • लैब जांच • स्टाफ नर्स • जीडीए केयर • फार्मेसी"
    ),
    DOCTOR_SERVICES(
        illustrationRes = R.drawable.ill_service_doctor,
        photoRes = R.drawable.img_service_doctor_consult,
        titleEn = "Doctor Consultation",
        titleHi = "डॉक्टर परामर्श",
        subtitleEn = "MBBS/MD clinic & home consultation",
        subtitleHi = "एमबीबीएस/एमडी क्लिनिक व घर पर परामर्श"
    ),
    LAB_TESTING(
        illustrationRes = R.drawable.ill_service_lab,
        photoRes = R.drawable.img_service_lab_sample,
        titleEn = "Diagnostic Lab Testing",
        titleHi = "पैथोलॉजी लैब जांच",
        subtitleEn = "NABL-grade blood & pathology panels",
        subtitleHi = "प्रमाणित रक्त एवं पैथोलॉजी जांच"
    ),
    HOME_SAMPLE_COLLECTION(
        illustrationRes = R.drawable.ill_service_sample_collection,
        photoRes = R.drawable.img_service_lab_sample,
        titleEn = "Home Sample Collection",
        titleHi = "घर से सैंपल संग्रह",
        subtitleEn = "Hygienic vacutainer pickup at home",
        subtitleHi = "घर बैठे सुरक्षित रक्त व यूरिन सैंपल"
    ),
    NURSING_SERVICES(
        illustrationRes = R.drawable.ill_service_nursing,
        photoRes = R.drawable.img_service_nursing_homecare,
        titleEn = "Staff Nursing Care",
        titleHi = "स्टाफ नर्सिंग सेवा",
        subtitleEn = "GNM/BSc nurses for injections & wound care",
        subtitleHi = "इंजेक्शन, ड्रेसिंग और ड्रिप हेतु प्रशिक्षित नर्स"
    ),
    GDA_HOME_CARE(
        illustrationRes = R.drawable.ill_service_gda,
        photoRes = R.drawable.img_service_nursing_homecare,
        titleEn = "GDA Home Caregiver",
        titleHi = "जीडीए होम केयरगिवर",
        subtitleEn = "Daily elder care, mobility & hygiene support",
        subtitleHi = "बुजुर्गों की दैनिक देखभाल एवं सहायता"
    ),
    CRITICAL_CARE(
        illustrationRes = R.drawable.ill_service_critical_care,
        photoRes = R.drawable.img_service_nursing_homecare,
        titleEn = "Critical Care at Home",
        titleHi = "क्रिटिकल केयर सेवा",
        subtitleEn = "24x7 post-surgical & high-dependency nursing",
        subtitleHi = "ऑपरेशन के बाद गहन चिकित्सा एवं निगरानी"
    ),
    ICU_CARE(
        illustrationRes = R.drawable.ill_service_icu,
        photoRes = R.drawable.img_service_pharmacy_hospital,
        titleEn = "Home ICU & Telemetry",
        titleHi = "होम आईसीयू एवं मॉनिटरिंग",
        subtitleEn = "Cardiac monitor, oxygen & ICU-trained nurse",
        subtitleHi = "कार्डियक मॉनिटर, ऑक्सीजन व आईसीयू नर्स"
    ),
    PHARMACY(
        illustrationRes = R.drawable.ill_service_pharmacy,
        photoRes = R.drawable.img_service_pharmacy_hospital,
        titleEn = "Verified Pharmacy",
        titleHi = "प्रमाणित फार्मेसी",
        subtitleEn = "Genuine prescribed & wellness medicines",
        subtitleHi = "डॉक्टर के पर्चे की प्रमाणित दवाइयां"
    ),
    HOSPITAL_SERVICES(
        illustrationRes = R.drawable.ill_service_hospital,
        photoRes = R.drawable.img_service_pharmacy_hospital,
        titleEn = "Hospital & IPD Care",
        titleHi = "अस्पताल एवं भर्ती सेवा",
        subtitleEn = "Partner hospital beds, OPD & emergency coordination",
        subtitleHi = "पार्टनर अस्पताल ओपीडी, बेड व आपातकालीन समन्वय"
    ),
    MEDICINE_DELIVERY(
        illustrationRes = R.drawable.ill_service_medicine_delivery,
        photoRes = R.drawable.img_service_pharmacy_hospital,
        titleEn = "Doorstep Medicine Delivery",
        titleHi = "घर पर दवा डिलीवरी",
        subtitleEn = "Sealed pharmacy dispatch to your home",
        subtitleHi = "सील-पैक दवाइयों की घर तक सुरक्षित डिलीवरी"
    ),
    HEALTH_RECORDS(
        illustrationRes = R.drawable.ill_health_records,
        photoRes = null,
        titleEn = "Digital Health Records",
        titleHi = "डिजिटल स्वास्थ्य रिकॉर्ड",
        subtitleEn = "Prescriptions, vitals & lab reports in one vault",
        subtitleHi = "पर्चे, वाइटल्स और जांच रिपोर्ट एक सुरक्षित स्थान पर"
    ),
    APPOINTMENT_BOOKING(
        illustrationRes = R.drawable.ill_appointment_booking,
        photoRes = R.drawable.img_service_doctor_consult,
        titleEn = "Appointment & Home Visit Booking",
        titleHi = "अपॉइंटमेंट एवं होम विज़िट बुकिंग",
        subtitleEn = "OTP-verified home visits & clinic slots",
        subtitleHi = "ओटीपी-सत्यापित होम विज़िट एवं क्लिनिक स्लॉट"
    )
}

enum class NityaAyuUiStateIllustration(
    @DrawableRes val drawableRes: Int,
    val badgeEn: String,
    val badgeHi: String
) {
    EMPTY_BOOKINGS(R.drawable.ill_empty_bookings, "No Active Bookings", "कोई सक्रिय बुकिंग नहीं"),
    EMPTY_REPORTS(R.drawable.ill_empty_reports, "No Medical Reports Yet", "अभी कोई जांच रिपोर्ट नहीं"),
    EMPTY_NOTIFICATIONS(R.drawable.ill_empty_notifications, "All Caught Up", "कोई नई सूचना नहीं"),
    LOADING(R.drawable.ill_state_loading, "Syncing Healthcare Data", "स्वास्थ्य डेटा लोड हो रहा है"),
    SUCCESS(R.drawable.ill_state_success, "Verified & Completed", "सफलतापूर्वक संपन्न"),
    ERROR(R.drawable.ill_state_error, "Action Needs Attention", "कृपया पुनः प्रयास करें"),
    NO_INTERNET(R.drawable.ill_state_no_internet, "Offline / No Internet", "इंटरनेट कनेक्शन उपलब्ध नहीं")
}

/**
 * Full Official AYUVDWAR Brand Splash / Auth Hero Banner displaying the official full logo
 * (AYUVDWAR emblem + "AYUVDWAR" + "CARE WITH TRUST") on the signature Ivory (#F7F8F3) surface framed by Gold (#D7B66D).
 */
@Composable
fun NityaAyuOfficialBrandHeroCard(
    isHindi: Boolean,
    modifier: Modifier = Modifier,
    subtitleEn: String = "Official Integrated Healthcare Platform • Patient, Doctor, Nurse, Lab & Hospital",
    subtitleHi: String = "आधिकारिक एकीकृत स्वास्थ्य मंच • रोगी, डॉक्टर, नर्स, लैब एवं अस्पताल"
) {
    Card(
        shape = RoundedCornerShape(22.dp),
        colors = CardDefaults.cardColors(containerColor = NityaIvory),
        border = BorderStroke(1.5.dp, NityaGold),
        elevation = CardDefaults.cardElevation(defaultElevation = 3.dp),
        modifier = modifier
            .fillMaxWidth()
            .testTag("nityaayu_official_brand_hero")
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 18.dp, vertical = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Surface(
                shape = RoundedCornerShape(18.dp),
                color = NityaIvory,
                border = BorderStroke(1.dp, NityaGold.copy(alpha = 0.55f)),
                modifier = Modifier.size(136.dp)
            ) {
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(6.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Image(
                        painter = painterResource(id = R.drawable.ayuvdwar_logo_symbol),
                        contentDescription = "AYUVDWAR Healthcare Emblem",
                        contentScale = ContentScale.Fit,
                        modifier = Modifier
                            .size(76.dp)
                            .testTag("ayuvdwar_logo_symbol")
                    )
                    Text(
                        text = "AYUVDWAR",
                        color = NityaDeepEmerald,
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 15.sp,
                        letterSpacing = 1.sp
                    )
                    Text(
                        text = "CARE WITH TRUST",
                        color = NityaDeepEmerald,
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 7.sp,
                        letterSpacing = 0.7.sp
                    )
                }
            }
            Spacer(modifier = Modifier.height(10.dp))
            Surface(
                shape = RoundedCornerShape(50),
                color = NityaDeepEmerald.copy(alpha = 0.08f),
                border = BorderStroke(1.dp, NityaGold.copy(alpha = 0.7f))
            ) {
                Text(
                    text = if (isHindi) "आयुव्द्वार • CARE WITH TRUST" else "AYUVDWAR HEALTHCARE • CARE WITH TRUST",
                    color = NityaDeepEmerald,
                    fontWeight = FontWeight.Bold,
                    fontSize = 11.sp,
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 4.dp)
                )
            }
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = if (isHindi) subtitleHi else subtitleEn,
                color = TextMuted,
                fontSize = 12.sp,
                textAlign = TextAlign.Center,
                lineHeight = 16.sp
            )
        }
    }
}

/**
 * Compact circular Official AYUVDWAR Emblem Badge for Portal Top Bars
 * (Patient, Doctor, Nurse, GDA, Lab, Pharmacy, Hospital, and Admin portals).
 */
@Composable
fun NityaAyuPortalLogoEmblem(
    size: Dp = 42.dp,
    modifier: Modifier = Modifier
) {
    Surface(
        shape = CircleShape,
        color = NityaIvory,
        border = BorderStroke(1.5.dp, NityaGold),
        shadowElevation = 2.dp,
        modifier = modifier
            .size(size)
            .testTag("nityaayu_portal_logo_emblem")
    ) {
        Image(
            painter = painterResource(id = R.drawable.img_nityaayu_logo_symbol),
            contentDescription = "AYUVDWAR Healthcare Emblem",
            contentScale = ContentScale.Crop,
            modifier = Modifier
                .fillMaxSize()
                .padding(2.dp)
                .clip(CircleShape)
        )
    }
}

/**
 * Patient Dashboard Hero Banner (Asset #1) combining authentic Indian clinical photography,
 * Deep Emerald gradient overlay, official AYUVDWAR symbol emblem, and Gold accents.
 */
@Composable
fun NityaAyuPatientDashboardHeroBanner(
    isHindi: Boolean,
    patientName: String?,
    onExploreServicesClick: () -> Unit,
    onBookHomeCareClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    Card(
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(1.5.dp, NityaGold.copy(alpha = 0.85f)),
        elevation = CardDefaults.cardElevation(defaultElevation = 3.dp),
        modifier = modifier
            .fillMaxWidth()
            .testTag("patient_dashboard_hero_banner")
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 198.dp)
        ) {
            Image(
                painter = painterResource(id = R.drawable.img_patient_hero_banner),
                contentDescription = if (isHindi) "आयुव्द्वार परिवार स्वास्थ्य सेवा" else "AYUVDWAR Family Healthcare Banner",
                contentScale = ContentScale.Crop,
                modifier = Modifier.matchParentSize()
            )
            Box(
                modifier = Modifier
                    .matchParentSize()
                    .background(
                        Brush.horizontalGradient(
                            colors = listOf(
                                NityaDeepEmerald.copy(alpha = 0.93f),
                                NityaDeepEmerald.copy(alpha = 0.78f),
                                NityaDeepEmerald.copy(alpha = 0.35f)
                            )
                        )
                    )
            )
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = 198.dp)
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    NityaAyuPortalLogoEmblem(size = 38.dp)
                    Column {
                        Text(
                            text = if (isHindi) "आयुव्द्वार • CARE WITH TRUST" else "AYUVDWAR • CARE WITH TRUST",
                            color = NityaGold,
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 12.sp
                        )
                        Text(
                            text = if (!patientName.isNullOrBlank()) {
                                if (isHindi) "नमस्ते, $patientName" else "Welcome, $patientName"
                            } else {
                                if (isHindi) "विश्वसनीय भारतीय स्वास्थ्य सेवाएं" else "Trusted Indian Healthcare at Home & Clinic"
                            },
                            color = Color.White,
                            fontWeight = FontWeight.Bold,
                            fontSize = 17.sp,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                }

                Text(
                    text = if (isHindi)
                        "डॉक्टर परामर्श, पैथोलॉजी लैब सैंपल, स्टाफ नर्स, जीडीए होम केयर, आईसीयू और फार्मेसी डिलीवरी।"
                    else
                        "Verified Doctors, Home Sample Collection, Staff Nurses, GDA Care, Home ICU & Pharmacy Delivery.",
                    color = NityaIvory,
                    fontSize = 12.sp,
                    lineHeight = 16.sp
                )

                Row(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Button(
                        onClick = onExploreServicesClick,
                        colors = ButtonDefaults.buttonColors(
                            containerColor = NityaGold,
                            contentColor = NityaDeepEmerald
                        ),
                        shape = RoundedCornerShape(10.dp),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                        modifier = Modifier
                            .heightIn(min = 48.dp)
                            .minimumInteractiveComponentSize()
                            .testTag("hero_explore_services_btn")
                    ) {
                        Text(
                            text = if (isHindi) "सेवाएं बुक करें" else "Book Healthcare",
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 12.sp
                        )
                    }
                    OutlinedButton(
                        onClick = onBookHomeCareClick,
                        border = BorderStroke(1.dp, NityaIvory),
                        colors = ButtonDefaults.outlinedButtonColors(contentColor = NityaIvory),
                        shape = RoundedCornerShape(10.dp),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
                        modifier = Modifier
                            .heightIn(min = 48.dp)
                            .minimumInteractiveComponentSize()
                            .testTag("hero_book_home_care_btn")
                    ) {
                        Text(
                            text = if (isHindi) "होम केयर विज़िट" else "Home Care Visit",
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 12.sp
                        )
                    }
                }
            }
        }
    }
}

/**
 * Horizontal visual strip showcasing the 12 AYUVDWAR Healthcare service domains
 * (Assets #2 through #13) with both clinical photography and custom vector badges.
 */
@Composable
fun NityaAyuServiceVisualGalleryStrip(
    isHindi: Boolean,
    onServiceSelected: (NityaAyuVisualAsset) -> Unit = {},
    modifier: Modifier = Modifier
) {
    val services = listOf(
        NityaAyuVisualAsset.DOCTOR_SERVICES,
        NityaAyuVisualAsset.LAB_TESTING,
        NityaAyuVisualAsset.HOME_SAMPLE_COLLECTION,
        NityaAyuVisualAsset.NURSING_SERVICES,
        NityaAyuVisualAsset.GDA_HOME_CARE,
        NityaAyuVisualAsset.CRITICAL_CARE,
        NityaAyuVisualAsset.ICU_CARE,
        NityaAyuVisualAsset.PHARMACY,
        NityaAyuVisualAsset.HOSPITAL_SERVICES,
        NityaAyuVisualAsset.MEDICINE_DELIVERY,
        NityaAyuVisualAsset.HEALTH_RECORDS,
        NityaAyuVisualAsset.APPOINTMENT_BOOKING
    )

    Column(
        modifier = modifier
            .fillMaxWidth()
            .testTag("nityaayu_service_visual_gallery"),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                text = if (isHindi) "आयुव्द्वार स्वास्थ्य सेवाएं (12 श्रेणियां)" else "AYUVDWAR Healthcare Services (12 Specialties)",
                fontWeight = FontWeight.Bold,
                fontSize = 14.sp,
                color = NityaDeepEmerald
            )
            Text(
                text = if (isHindi) "स्वाइप करें →" else "Swipe →",
                fontSize = 12.sp,
                color = NityaEmerald,
                fontWeight = FontWeight.SemiBold
            )
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            services.forEach { asset ->
                Card(
                    shape = RoundedCornerShape(16.dp),
                    colors = CardDefaults.cardColors(containerColor = CardWhite),
                    border = BorderStroke(1.dp, BorderMuted),
                    elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
                    modifier = Modifier
                        .width(178.dp)
                        .clickable { onServiceSelected(asset) }
                        .testTag("service_visual_card_${asset.name.lowercase()}")
                ) {
                    Column {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(92.dp)
                                .background(NityaIvory)
                        ) {
                            if (asset.photoRes != null) {
                                Image(
                                    painter = painterResource(id = asset.photoRes),
                                    contentDescription = if (isHindi) asset.titleHi else asset.titleEn,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.fillMaxSize()
                                )
                                Box(
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .background(
                                            Brush.verticalGradient(
                                                colors = listOf(
                                                    Color.Transparent,
                                                    NityaDeepEmerald.copy(alpha = 0.65f)
                                                )
                                            )
                                        )
                                )
                            }
                            Surface(
                                shape = CircleShape,
                                color = NityaIvory,
                                border = BorderStroke(1.dp, NityaGold),
                                modifier = Modifier
                                    .align(if (asset.photoRes != null) Alignment.BottomEnd else Alignment.Center)
                                    .padding(8.dp)
                                    .size(if (asset.photoRes != null) 40.dp else 64.dp)
                            ) {
                                Image(
                                    painter = painterResource(id = asset.illustrationRes),
                                    contentDescription = null,
                                    contentScale = ContentScale.Fit,
                                    modifier = Modifier.padding(4.dp)
                                )
                            }
                        }

                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(12.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text(
                                text = if (isHindi) asset.titleHi else asset.titleEn,
                                fontWeight = FontWeight.Bold,
                                fontSize = 13.sp,
                                lineHeight = 19.sp,
                                color = NityaDeepEmerald,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                text = if (isHindi) asset.subtitleHi else asset.subtitleEn,
                                fontSize = 12.sp,
                                color = TextMuted,
                                lineHeight = 17.sp,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                            Spacer(modifier = Modifier.height(2.dp))
                            Surface(
                                shape = RoundedCornerShape(8.dp),
                                color = TealLight,
                                border = BorderStroke(0.8.dp, NityaEmerald.copy(alpha = 0.35f))
                            ) {
                                Text(
                                    text = if (isHindi) "सेवा पेज खोलें →" else "Open Service →",
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = NityaDeepEmerald,
                                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

/**
 * Resolves the appropriate vector illustration for a partner category or booking type string.
 */
@DrawableRes
fun resolveNityaAyuCategoryIllustration(categoryOrType: String?): Int {
    val normalized = categoryOrType?.trim()?.uppercase() ?: ""
    return when {
        normalized.contains("DOCTOR") || normalized.contains("CONSULT") -> R.drawable.ill_service_doctor
        normalized.contains("SAMPLE") -> R.drawable.ill_service_sample_collection
        normalized.contains("LAB") || normalized.contains("DIAGNOSTIC") || normalized.contains("PATHOLOGY") -> R.drawable.ill_service_lab
        normalized.contains("ICU") -> R.drawable.ill_service_icu
        normalized.contains("CRITICAL") -> R.drawable.ill_service_critical_care
        normalized.contains("GDA") || normalized.contains("CAREGIVER") || normalized.contains("ATTENDANT") -> R.drawable.ill_service_gda
        normalized.contains("NURS") -> R.drawable.ill_service_nursing
        normalized.contains("DELIVERY") -> R.drawable.ill_service_medicine_delivery
        normalized.contains("PHARMACY") || normalized.contains("MEDICINE") -> R.drawable.ill_service_pharmacy
        normalized.contains("HOSPITAL") || normalized.contains("IPD") -> R.drawable.ill_service_hospital
        normalized.contains("RECORD") || normalized.contains("REPORT") -> R.drawable.ill_health_records
        else -> R.drawable.ill_appointment_booking
    }
}

/**
 * Illustrated State Card for Empty Bookings (#14), Empty Reports (#15), Empty Notifications (#16),
 * Loading (#17), Success (#18), Error (#19), and No Internet (#20).
 */
@Composable
fun NityaAyuIllustratedStateCard(
    stateType: NityaAyuUiStateIllustration,
    isHindi: Boolean,
    titleEn: String,
    titleHi: String,
    messageEn: String,
    messageHi: String,
    modifier: Modifier = Modifier,
    actionLabelEn: String? = null,
    actionLabelHi: String? = null,
    onActionClick: (() -> Unit)? = null
) {
    val borderColor = when (stateType) {
        NityaAyuUiStateIllustration.ERROR -> EmergencyRed.copy(alpha = 0.45f)
        NityaAyuUiStateIllustration.NO_INTERNET -> WarningAmber.copy(alpha = 0.55f)
        NityaAyuUiStateIllustration.SUCCESS -> NityaEmerald.copy(alpha = 0.55f)
        else -> NityaGold.copy(alpha = 0.7f)
    }
    val containerColor = when (stateType) {
        NityaAyuUiStateIllustration.ERROR -> EmergencyBg
        NityaAyuUiStateIllustration.NO_INTERNET -> NityaGoldLight
        NityaAyuUiStateIllustration.SUCCESS -> TealLight
        else -> NityaIvory
    }

    Card(
        shape = RoundedCornerShape(16.dp),
        colors = CardDefaults.cardColors(containerColor = containerColor),
        border = BorderStroke(1.dp, borderColor),
        modifier = modifier
            .fillMaxWidth()
            .testTag("nityaayu_state_card_${stateType.name.lowercase()}")
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(16.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Image(
                painter = painterResource(id = stateType.drawableRes),
                contentDescription = if (isHindi) stateType.badgeHi else stateType.badgeEn,
                contentScale = ContentScale.Fit,
                modifier = Modifier.size(68.dp)
            )
            Spacer(modifier = Modifier.height(8.dp))
            Surface(
                shape = RoundedCornerShape(50),
                color = NityaDeepEmerald.copy(alpha = 0.08f)
            ) {
                Text(
                    text = if (isHindi) stateType.badgeHi else stateType.badgeEn,
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = NityaDeepEmerald,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp)
                )
            }
            Spacer(modifier = Modifier.height(6.dp))
            Text(
                text = if (isHindi) titleHi else titleEn,
                fontWeight = FontWeight.Bold,
                fontSize = 14.sp,
                color = TextDark,
                textAlign = TextAlign.Center
            )
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = if (isHindi) messageHi else messageEn,
                fontSize = 12.sp,
                color = TextMuted,
                textAlign = TextAlign.Center,
                lineHeight = 16.sp
            )
            if (onActionClick != null && (actionLabelEn != null || actionLabelHi != null)) {
                Spacer(modifier = Modifier.height(10.dp))
                OutlinedButton(
                    onClick = onActionClick,
                    border = BorderStroke(1.dp, NityaDeepEmerald),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = NityaDeepEmerald),
                    shape = RoundedCornerShape(10.dp)
                ) {
                    Text(
                        text = if (isHindi) (actionLabelHi ?: actionLabelEn ?: "") else (actionLabelEn ?: actionLabelHi ?: ""),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }
    }
}
