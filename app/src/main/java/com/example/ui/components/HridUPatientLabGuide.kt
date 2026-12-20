package com.example.ui.components

import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag

enum class HridUQuickDestination { MEDICINES, EMERGENCY, RECORDS }

data class HridUGuideStep(
  val id: String,
  val titleHi: String,
  val titleEn: String,
  val bodyHi: String,
  val bodyEn: String
)

object HridUPatientLabGuide {
  val steps = listOf(
    HridUGuideStep(
      "open-labs",
      "लैब जाँच खोलें",
      "Open lab tests",
      "लैब टेस्टिंग सूची खोलें। केवल AYUVDWAR में उपलब्ध और सत्यापित लैब देखें।",
      "Open the lab testing list. Choose only a lab shown as verified and available in AYUVDWAR."
    ),
    HridUGuideStep(
      "choose-test",
      "जाँच चुनें",
      "Choose a test",
      "CBC, LFT या उपलब्ध जाँच का नाम और विवरण ध्यान से देखें। HridU उपलब्ध न होने वाली जाँच नहीं बनाएगा।",
      "Review the name and details of CBC, LFT, or another listed test. HridU will not invent unavailable tests."
    ),
    HridUGuideStep(
      "collection-mode",
      "सैंपल लेने का तरीका चुनें",
      "Choose collection mode",
      "लैब जाकर जाँच या घर से सैंपल कलेक्शन में से चुनें। घर से कलेक्शन के लिए सही पता और लोकेशन जाँचें।",
      "Choose a lab visit or home sample collection. For home collection, verify your address and location."
    ),
    HridUGuideStep(
      "slot-and-review",
      "स्लॉट और शुल्क जाँचें",
      "Review slot and charges",
      "उपलब्ध स्लॉट, पता, यात्रा शुल्क और कुल राशि ध्यान से जाँचें। गलत जानकारी हो तो आगे न बढ़ें।",
      "Carefully review the available slot, address, travel charge, and total. Do not continue if anything is incorrect."
    ),
    HridUGuideStep(
      "submit-and-track",
      "बुकिंग स्वयं सबमिट करें और स्थिति देखें",
      "Submit and check status yourself",
      "बुकिंग आप स्वयं सबमिट करें। बाद में मेरी बुकिंग में Backend की वास्तविक स्थिति देखें। HridU बुकिंग या भुगतान पूरा नहीं करता।",
      "Submit the booking yourself. Later, check the real backend status in My Bookings. HridU does not complete bookings or payments."
    )
  )

  fun firstStep(): Int = 0
  fun next(stepIndex: Int): Int = (stepIndex + 1).coerceAtMost(steps.size)
  fun back(stepIndex: Int): Int = (stepIndex - 1).coerceAtLeast(0)
  fun restart(): Int = firstStep()
  fun isComplete(stepIndex: Int): Boolean = stepIndex >= steps.size
  fun current(stepIndex: Int): HridUGuideStep? = steps.getOrNull(stepIndex.coerceAtLeast(0))
}

@Composable
fun HridUPatientLabGuideDialog(
  isHindi: Boolean,
  stepIndex: Int,
  onStepChange: (Int) -> Unit,
  onOpenLabDirectory: () -> Unit,
  onQuickNavigate: (HridUQuickDestination) -> Unit,
  onDismiss: () -> Unit
) {
  val step = HridUPatientLabGuide.current(stepIndex)
  val completed = step == null
  val hindi = isHindi
  AlertDialog(
    modifier = Modifier.testTag("hridu_patient_lab_guide"),
    onDismissRequest = onDismiss,
    title = {
      Text(if (hindi) "HridU • आपकी सहायता" else "HridU • Your guide")
    },
    text = {
      if (completed) {
        Text(
          if (hindi) "मार्गदर्शन पूरा हुआ। बुकिंग और भुगतान की वास्तविक स्थिति केवल AYUVDWAR की संबंधित स्क्रीन पर जाँचें।"
          else "Guide completed. Check the actual booking and payment status only in the relevant AYUVDWAR screen."
        )
      } else {
        androidx.compose.foundation.layout.Column {
          Text(
            if (hindi) "चरण ${stepIndex + 1} / ${HridUPatientLabGuide.steps.size}"
            else "Step ${stepIndex + 1} / ${HridUPatientLabGuide.steps.size}"
          )
          Text(if (hindi) step!!.titleHi else step!!.titleEn)
          Text(if (hindi) step!!.bodyHi else step!!.bodyEn)
          Text(
            if (hindi) "यह ऐप चलाने की सहायता है, चिकित्सा सलाह नहीं। आपात स्थिति में 108 एम्बुलेंस या 112 पर संपर्क करें।"
            else "This is app navigation help, not medical advice. In an emergency, contact 108 ambulance or 112."
          )
          Text(if (hindi) "अन्य सहायता" else "Other help")
          TextButton(onClick = { onQuickNavigate(HridUQuickDestination.MEDICINES) }) {
            Text(if (hindi) "दवा रिमाइंडर खोलें" else "Open medicine reminders")
          }
          TextButton(onClick = { onQuickNavigate(HridUQuickDestination.EMERGENCY) }) {
            Text(if (hindi) "आपातकालीन सहायता खोलें" else "Open emergency support")
          }
          TextButton(onClick = { onQuickNavigate(HridUQuickDestination.RECORDS) }) {
            Text(if (hindi) "स्वास्थ्य रिकॉर्ड खोलें" else "Open health records")
          }
        }
      }
    },
    confirmButton = {
      if (completed) {
        TextButton(onClick = { onStepChange(HridUPatientLabGuide.restart()) }) {
          Text(if (hindi) "फिर से शुरू करें" else "Restart")
        }
      } else {
        Button(
          modifier = Modifier.testTag("hridu_guide_confirm"),
          onClick = { onStepChange(HridUPatientLabGuide.next(stepIndex)) }
        ) {
          Text(if (hindi) "देख लिया • आगे बढ़ें" else "Viewed • Continue")
        }
      }
    },
    dismissButton = {
      androidx.compose.foundation.layout.Column {
        TextButton(
          enabled = stepIndex > 0,
          onClick = { onStepChange(HridUPatientLabGuide.back(stepIndex)) }
        ) {
          Text(if (hindi) "पीछे" else "Back")
        }
        if (!completed && stepIndex == 0) {
          TextButton(
            modifier = Modifier.testTag("hridu_open_lab_directory"),
            onClick = onOpenLabDirectory
          ) {
            Text(if (hindi) "लैब सूची खोलें" else "Open lab list")
          }
        } else if (!completed) {
          TextButton(onClick = { onStepChange(HridUPatientLabGuide.restart()) }) {
            Text(if (hindi) "रीस्टार्ट" else "Restart")
          }
        }
        TextButton(onClick = onDismiss) {
          Text(if (hindi) "बंद करें" else "Close")
        }
      }
    }
  )
}
