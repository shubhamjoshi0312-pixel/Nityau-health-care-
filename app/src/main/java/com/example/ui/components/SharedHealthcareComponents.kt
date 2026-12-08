package com.example.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.ui.theme.*
import com.example.ui.theme.WarningAmber

// ==============================================================================
// 1. SECTION HEADER (Bilingual, Clear Hierarchy)
// ==============================================================================
@Composable
fun SectionHeader(title: String, subtitle: String) {
  Row(
    modifier = Modifier.fillMaxWidth(),
    horizontalArrangement = Arrangement.SpaceBetween,
    verticalAlignment = Alignment.CenterVertically
  ) {
    Text(
      text = title,
      style = MaterialTheme.typography.titleMedium.copy(
        fontWeight = FontWeight.Bold,
        color = NityaDeepEmerald,
        lineHeight = 24.sp
      ),
      modifier = Modifier.weight(1f, fill = false).padding(end = 8.dp)
    )
    if (subtitle.isNotBlank()) {
      Text(
        text = subtitle,
        style = MaterialTheme.typography.labelSmall.copy(
          color = TextMuted,
          fontSize = 11.sp,
          lineHeight = 16.sp
        ),
        textAlign = TextAlign.End
      )
    }
  }
}

// ==============================================================================
// 2. STATUS PILL (Color Coded Accessibility Tag)
// ==============================================================================
@Composable
fun StatusPill(text: String, bg: Color, textColor: Color) {
  Surface(
    shape = RoundedCornerShape(12.dp),
    color = bg
  ) {
    Text(
      text = text,
      modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
      style = MaterialTheme.typography.labelSmall.copy(
        fontWeight = FontWeight.Bold,
        color = textColor,
        fontSize = 11.sp
      )
    )
  }
}

// ==============================================================================
// 3. VITAL METRIC CARD (Large, Tactile Display)
// ==============================================================================
@Composable
fun VitalMetricCard(
  title: String,
  value: String,
  unit: String,
  status: String,
  icon: ImageVector,
  modifier: Modifier = Modifier,
  statusColor: Color = SuccessGreen
) {
  Card(
    shape = RoundedCornerShape(16.dp),
    colors = CardDefaults.cardColors(containerColor = CardWhite),
    border = BorderStroke(1.dp, BorderMuted),
    elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
    modifier = modifier
  ) {
    Column(modifier = Modifier.padding(14.dp)) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Text(
          text = title,
          style = MaterialTheme.typography.labelMedium.copy(
            color = TextMuted,
            fontSize = 12.sp
          ),
          maxLines = 2,
          overflow = TextOverflow.Ellipsis,
          modifier = Modifier.weight(1f).padding(end = 6.dp)
        )
        Icon(
          imageVector = icon,
          contentDescription = null,
          tint = TealPrimary,
          modifier = Modifier.size(18.dp)
        )
      }
      Spacer(modifier = Modifier.height(8.dp))
      Row(
        verticalAlignment = Alignment.Bottom,
        modifier = Modifier.fillMaxWidth()
      ) {
        Text(
          text = value,
          style = MaterialTheme.typography.titleLarge.copy(
            fontWeight = FontWeight.Bold,
            color = TextDark
          ),
          maxLines = 1,
          overflow = TextOverflow.Ellipsis,
          modifier = Modifier.weight(1f, fill = false)
        )
        Spacer(modifier = Modifier.width(4.dp))
        Text(
          text = unit,
          style = MaterialTheme.typography.bodySmall.copy(
            color = TextMuted,
            fontSize = 11.sp
          ),
          maxLines = 1,
          overflow = TextOverflow.Ellipsis,
          modifier = Modifier.padding(bottom = 2.dp)
        )
      }
      Spacer(modifier = Modifier.height(4.dp))
      Text(
        text = status,
        style = MaterialTheme.typography.labelSmall.copy(
          color = statusColor,
          fontWeight = FontWeight.SemiBold
        )
      )
    }
  }
}

// ==============================================================================
// 4. VOICE ASSISTANT MODAL (Truthful Bilingual Rural-Friendly Assistant)
// ==============================================================================

enum class VoiceAssistantActionType {
  OPEN_MEDICINES,
  OPEN_RECORDS,
  OPEN_EMERGENCY,
  EXPLAIN_UNAVAILABLE_STAFF_TELECONSULT
}

data class VoiceAssistantContextSummary(
  val activeRemindersCount: Int = 0,
  val nextReminderSummary: String? = null,
  val emergencyContactsCount: Int = 0,
  val selfReportedVitalsCount: Int = 0,
  val hasProfileSaved: Boolean = false,
  val isBackendConnected: Boolean = false
)

data class VoicePromptOption(
  val id: String,
  val queryHi: String,
  val queryEn: String,
  val replyHi: String,
  val replyEn: String,
  val actionType: VoiceAssistantActionType,
  val actionButtonLabelHi: String? = null,
  val actionButtonLabelEn: String? = null
)

object VoiceAssistantHelper {
  fun buildPrompts(summary: VoiceAssistantContextSummary): List<VoicePromptOption> {
    val medReplyHi = if (summary.activeRemindersCount > 0) {
      val nextPart = summary.nextReminderSummary?.let { " (अगला अनुस्मारक: $it)" } ?: ""
      "आपके खाते में ${summary.activeRemindersCount} स्थानीय दवा अनुस्मारक सुरक्षित हैं$nextPart। आप दवा अनुस्मारक स्क्रीन में इन्हें देख या प्रबंधित कर सकते हैं।"
    } else {
      "आपके खाते में अभी कोई दवा अनुस्मारक दर्ज नहीं है। कोई काल्पनिक दवा नहीं दिखाई जाती। नया अलार्म जोड़ने के लिए दवा अनुस्मारक खोलें।"
    }

    val medReplyEn = if (summary.activeRemindersCount > 0) {
      val nextPart = summary.nextReminderSummary?.let { " (Next: $it)" } ?: ""
      "You have ${summary.activeRemindersCount} local medicine reminder(s) saved$nextPart. Opening Medicine Reminders to view or manage your doses."
    } else {
      "No medicine reminders are saved for your account yet. No fabricated medicines are shown. Open Medicine Reminders to schedule a dose alarm."
    }

    val vitalsReplyHi = if (summary.selfReportedVitalsCount > 0 || summary.hasProfileSaved) {
      "आपके खाते में ${summary.selfReportedVitalsCount} रोगी द्वारा स्वयं दर्ज स्वास्थ्य संकेत (Vitals) सुरक्षित हैं (चिकित्सक द्वारा सत्यापित नहीं)। आप अपने रिकॉर्ड या प्रोफ़ाइल में इन्हें देख सकते हैं।"
    } else {
      "अभी कोई स्वास्थ्य संकेत (BP, पल्स, SpO2, शुगर) या प्रोफ़ाइल विवरण दर्ज नहीं है। आप होम स्क्रीन पर अपने स्वयं के माप दर्ज कर सकते हैं।"
    }

    val vitalsReplyEn = if (summary.selfReportedVitalsCount > 0 || summary.hasProfileSaved) {
      "You have ${summary.selfReportedVitalsCount} patient self-reported vital entry(s) stored locally (not clinician-verified). You can review or update them in your dashboard and records."
    } else {
      "No self-reported vitals (BP, pulse, SpO2, glucose) or profile details are recorded yet. You can log your own readings on the Home screen."
    }

    val staffTeleconsultReplyHi = if (summary.isBackendConnected) {
      "अस्पताल सर्वर से कोई सक्रिय नर्स ड्यूटी या डॉक्टर टेली-परामर्श अपॉइंटमेंट प्राप्त नहीं हुआ है।"
    } else {
      "यह कार्य पूरा नहीं किया जा सकता: लाइव नर्स उपलब्धता और डॉक्टर टेली-परामर्श के लिए अस्पताल के सर्वर से कनेक्शन आवश्यक है। वर्तमान में ऐप लोकल ऑफ़लाइन डेवलपमेंट मोड में है और कोई नर्स विज़िट या डॉक्टर अपॉइंटमेंट निर्धारित नहीं है।"
    }

    val staffTeleconsultReplyEn = if (summary.isBackendConnected) {
      "No active nurse duty shift or scheduled doctor teleconsultation was found on the server."
    } else {
      "Action cannot be completed: Live nurse availability and doctor teleconsultation require a configured hospital backend server. The app is currently in Local Offline Development Mode with no scheduled nurse visits or doctor appointments."
    }

    val emergencyReplyHi =
      "आपके पास ${summary.emergencyContactsCount} आपातकालीन संपर्क स्थानीय रूप से सुरक्षित हैं। 108 एम्बुलेंस या अपने संपर्कों को कॉल करने के लिए आपातकालीन SOS स्क्रीन खोलें—आपकी पुष्टि के बिना कोई भी कॉल स्वतः नहीं लगाई जाती।"

    val emergencyReplyEn =
      "You have ${summary.emergencyContactsCount} emergency contact(s) saved locally. Open the Emergency SOS screen to launch your phone dialer for 108 Ambulance or family contacts—calls are never placed automatically without your action."

    return listOf(
      VoicePromptOption(
        id = "prompt_medicines",
        queryHi = "मेरी दवा अनुस्मारक (Reminders) की स्थिति क्या है?",
        queryEn = "Check my saved medicine reminders",
        replyHi = medReplyHi,
        replyEn = medReplyEn,
        actionType = VoiceAssistantActionType.OPEN_MEDICINES,
        actionButtonLabelHi = "दवा अनुस्मारक खोलें",
        actionButtonLabelEn = "Open Medicine Reminders"
      ),
      VoicePromptOption(
        id = "prompt_vitals_profile",
        queryHi = "मेरे स्वयं दर्ज स्वास्थ्य संकेत (Vitals) और प्रोफ़ाइल देखें",
        queryEn = "Check my self-reported vitals & profile",
        replyHi = vitalsReplyHi,
        replyEn = vitalsReplyEn,
        actionType = VoiceAssistantActionType.OPEN_RECORDS,
        actionButtonLabelHi = "स्वास्थ्य रिकॉर्ड खोलें",
        actionButtonLabelEn = "Open Health Records"
      ),
      VoicePromptOption(
        id = "prompt_staff_teleconsult",
        queryHi = "नर्स विज़िट और डॉक्टर परामर्श की स्थिति जानें",
        queryEn = "Nurse availability & doctor teleconsultation status",
        replyHi = staffTeleconsultReplyHi,
        replyEn = staffTeleconsultReplyEn,
        actionType = VoiceAssistantActionType.EXPLAIN_UNAVAILABLE_STAFF_TELECONSULT,
        actionButtonLabelHi = null,
        actionButtonLabelEn = null
      ),
      VoicePromptOption(
        id = "prompt_emergency_sos",
        queryHi = "108 एम्बुलेंस और आपातकालीन संपर्क सहायता खोलें",
        queryEn = "Open 108 Ambulance & Emergency SOS screen",
        replyHi = emergencyReplyHi,
        replyEn = emergencyReplyEn,
        actionType = VoiceAssistantActionType.OPEN_EMERGENCY,
        actionButtonLabelHi = "आपातकालीन SOS खोलें",
        actionButtonLabelEn = "Open Emergency SOS"
      )
    )
  }
}

@Composable
fun VoiceAssistantDialog(
  isHindi: Boolean,
  contextSummary: VoiceAssistantContextSummary = VoiceAssistantContextSummary(),
  onDismiss: () -> Unit,
  onAction: (String) -> Unit = {},
  onNavigateAction: (VoiceAssistantActionType) -> Unit = {}
) {
  val prompts = remember(contextSummary) { VoiceAssistantHelper.buildPrompts(contextSummary) }
  var selectedPrompt by remember { mutableStateOf<VoicePromptOption?>(null) }

  val currentResponseText = selectedPrompt?.let {
    if (isHindi) it.replyHi else it.replyEn
  } ?: if (isHindi) {
    "नमस्ते! मैं आयुव्द्वार सहायक हूँ। नीचे दिए गए विकल्पों को चुनकर अपने वास्तविक स्थानीय अनुस्मारक, स्वयं दर्ज स्वास्थ्य संकेत या आपातकालीन SOS खोलें। कोई भी काल्पनिक चिकित्सीय सलाह नहीं दी जाती।"
  } else {
    "Hello! I am the AYUVDWAR Assistant. Tap an option below to check your real local reminders, self-reported vitals, or open Emergency SOS. No fabricated clinical data is shown."
  }

  AlertDialog(
    onDismissRequest = onDismiss,
    confirmButton = {
      TextButton(
        onClick = onDismiss,
        modifier = Modifier.heightIn(min = 48.dp)
      ) {
        Text(if (isHindi) "बंद करें" else "Close", color = TealPrimary, fontWeight = FontWeight.SemiBold)
      }
    },
    title = {
      Row(verticalAlignment = Alignment.CenterVertically) {
        Box(
          modifier = Modifier
            .size(36.dp)
            .clip(CircleShape)
            .background(TealLight),
          contentAlignment = Alignment.Center
        ) {
          Icon(Icons.Filled.Mic, contentDescription = null, tint = TealPrimary)
        }
        Spacer(modifier = Modifier.width(10.dp))
        Column {
          Text(
            text = if (isHindi) "आयुव्द्वार वाणी सहायक" else "AYUVDWAR Voice Assistant",
            fontWeight = FontWeight.Bold,
            fontSize = 16.sp
          )
          Text(
            text = if (isHindi)
              "सत्यापित स्थानीय जानकारी • हिंदी / English"
            else
              "Truthful Local Status & Actions • Hindi / English",
            fontSize = 11.sp,
            color = TextMuted
          )
        }
      }
    },
    text = {
      Column(
        modifier = Modifier
          .fillMaxWidth()
          .verticalScroll(rememberScrollState()),
        verticalArrangement = Arrangement.spacedBy(10.dp)
      ) {
        // Assistant Status Bubble
        Card(
          shape = RoundedCornerShape(12.dp),
          colors = CardDefaults.cardColors(containerColor = TealLight),
          border = BorderStroke(1.dp, TealPrimary.copy(alpha = 0.25f)),
          modifier = Modifier.fillMaxWidth()
        ) {
          Column(modifier = Modifier.padding(12.dp)) {
            Row(verticalAlignment = Alignment.Top) {
              Icon(
                Icons.AutoMirrored.Filled.VolumeUp,
                contentDescription = null,
                tint = TealPrimary,
                modifier = Modifier.size(20.dp)
              )
              Spacer(modifier = Modifier.width(8.dp))
              Text(
                text = currentResponseText,
                fontSize = 13.sp,
                color = TealDark,
                lineHeight = 19.sp
              )
            }

            val activePrompt = selectedPrompt
            val actionLabel = if (isHindi) activePrompt?.actionButtonLabelHi else activePrompt?.actionButtonLabelEn
            if (activePrompt != null && actionLabel != null) {
              Spacer(modifier = Modifier.height(10.dp))
              Button(
                onClick = {
                  onNavigateAction(activePrompt.actionType)
                  onDismiss()
                },
                colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier
                  .fillMaxWidth()
                  .heightIn(min = 48.dp)
              ) {
                Text(text = actionLabel, fontSize = 12.sp, fontWeight = FontWeight.Bold)
              }
            }
          }
        }

        Text(
          text = if (isHindi)
            "त्वरित कार्य एवं स्थिति (Quick Actions & Status):"
          else
            "Quick Actions & Real Status:",
          fontWeight = FontWeight.SemiBold,
          fontSize = 12.sp,
          color = TextDark
        )

        prompts.forEach { prompt ->
          val queryLabel = if (isHindi) {
            "${prompt.queryHi} (${prompt.queryEn})"
          } else {
            "${prompt.queryEn} (${prompt.queryHi})"
          }
          val replyText = if (isHindi) prompt.replyHi else prompt.replyEn

          Surface(
            shape = RoundedCornerShape(10.dp),
            color = SurfaceBackground,
            border = BorderStroke(1.dp, BorderMuted),
            modifier = Modifier
              .fillMaxWidth()
              .heightIn(min = 48.dp)
              .clickable {
                selectedPrompt = prompt
                onAction(replyText)
              }
          ) {
            Row(
              modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
              verticalAlignment = Alignment.CenterVertically
            ) {
              Icon(
                Icons.Filled.RecordVoiceOver,
                contentDescription = null,
                tint = TealPrimary,
                modifier = Modifier.size(16.dp)
              )
              Spacer(modifier = Modifier.width(8.dp))
              Text(
                text = queryLabel,
                fontSize = 12.sp,
                fontWeight = FontWeight.Medium,
                color = TextDark,
                lineHeight = 17.sp
              )
            }
          }
        }
      }
    }
  )
}
