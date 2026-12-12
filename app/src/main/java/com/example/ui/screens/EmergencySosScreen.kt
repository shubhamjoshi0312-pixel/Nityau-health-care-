package com.example.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.local.NityaAyuDatabase
import com.example.data.local.entity.EmergencyContactEntity
import com.example.ui.components.NityaAyuPortalLogoEmblem
import com.example.ui.components.SectionHeader
import com.example.ui.components.StatusPill
import com.example.ui.theme.*
import kotlinx.coroutines.launch
import java.util.UUID

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun EmergencySosScreen(
  patientId: String,
  isHindi: Boolean,
  onBack: () -> Unit,
  isReadOnlyGuest: Boolean = false
) {
  val context = LocalContext.current
  val coroutineScope = rememberCoroutineScope()
  val db = remember { NityaAyuDatabase.getInstance(context) }
  val contactDao = remember { db.emergencyContactDao() }

  // Reactive Room Flow observing the active patient's emergency contacts
  val contacts by contactDao.getContactsForPatient(patientId).collectAsState(initial = emptyList())

  var showAddDialog by remember { mutableStateOf(false) }
  var dialFallbackNotice by remember { mutableStateOf<String?>(null) }

  fun launchDialerSafely(rawNumber: String) {
    val cleanNumber = rawNumber.trim()
    val dialIntent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$cleanNumber"))
    try {
      context.startActivity(dialIntent)
      dialFallbackNotice = null
    } catch (_: Exception) {
      dialFallbackNotice = if (isHindi) {
        "इस डिवाइस में फ़ोन डायलर ऐप उपलब्ध नहीं है। कृपया किसी अन्य फ़ोन से $cleanNumber पर कॉल करें।"
      } else {
        "No phone dialer app is available on this device. Please dial $cleanNumber from a phone."
      }
    }
  }

  Scaffold(
    topBar = {
      TopAppBar(
        title = {
          Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
          ) {
            NityaAyuPortalLogoEmblem(size = 36.dp)
            Column(modifier = Modifier.weight(1f, fill = false)) {
              Text(
                text = if (isHindi) "आपातकालीन सहायता (Emergency SOS)" else "Emergency SOS",
                style = MaterialTheme.typography.titleMedium.copy(
                  fontWeight = FontWeight.Bold,
                  color = NityaDeepEmerald
                ),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
              )
              Text(
                text = if (isHindi) "त्वरित एम्बुलेंस एवं व्यक्तिगत सहायता" else "Quick Ambulances & Care Network",
                style = MaterialTheme.typography.bodySmall.copy(color = TextMuted, fontSize = 12.sp),
                maxLines = 1,
                overflow = TextOverflow.Ellipsis
              )
            }
          }
        },
        navigationIcon = {
          IconButton(onClick = onBack, modifier = Modifier.testTag("sos_back_button")) {
            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
          }
        },
        actions = {
          if (!isReadOnlyGuest) {
            IconButton(
              onClick = { showAddDialog = true },
              modifier = Modifier.testTag("sos_add_button")
            ) {
              Icon(Icons.Filled.PersonAdd, contentDescription = "Add Contact", tint = EmergencyRed)
            }
          }
        },
        colors = TopAppBarDefaults.topAppBarColors(containerColor = CardWhite)
      )
    },
    floatingActionButton = {
      if (!isReadOnlyGuest) {
        ExtendedFloatingActionButton(
          onClick = { showAddDialog = true },
          containerColor = EmergencyRed,
          contentColor = Color.White,
          modifier = Modifier.testTag("sos_fab_add")
        ) {
          Icon(Icons.Filled.Phone, contentDescription = null)
          Spacer(modifier = Modifier.width(8.dp))
          Text(if (isHindi) "नया संपर्क जोड़ें" else "Add Contact")
        }
      }
    },
    containerColor = SurfaceBackground
  ) { padding ->
    LazyColumn(
      modifier = Modifier
        .fillMaxSize()
        .padding(padding)
        .padding(horizontal = 16.dp, vertical = 12.dp),
      verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
      if (isReadOnlyGuest) {
        item {
          Card(
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = WarningLight),
            border = BorderStroke(1.dp, WarningAmber.copy(alpha = 0.35f)),
            modifier = Modifier.fillMaxWidth().testTag("sos_guest_readonly_banner")
          ) {
            Row(
              modifier = Modifier.padding(12.dp),
              verticalAlignment = Alignment.CenterVertically
            ) {
              Icon(Icons.Filled.Lock, contentDescription = null, tint = WarningAmber, modifier = Modifier.size(20.dp))
              Spacer(modifier = Modifier.width(10.dp))
              Text(
                text = if (isHindi)
                  "अतिथि पूर्वावलोकन (केवल पढ़ने के लिए): आपातकालीन हेल्पलाइन (108/102/112/14416) सक्रिय हैं, परंतु व्यक्तिगत संपर्क जोड़ना या हटाना बंद है।"
                else
                  "Guest Preview (Read-Only): Emergency helplines (108/102/112/14416) remain active, while adding or deleting personal contacts is disabled.",
                fontSize = 11.sp,
                fontWeight = FontWeight.SemiBold,
                color = TextDark
              )
            }
          }
        }
      }

      if (dialFallbackNotice != null) {
        item {
          Card(
            shape = RoundedCornerShape(12.dp),
            colors = CardDefaults.cardColors(containerColor = EmergencyBg),
            border = BorderStroke(1.dp, EmergencyRed.copy(alpha = 0.35f)),
            modifier = Modifier.fillMaxWidth().testTag("sos_dial_fallback_banner")
          ) {
            Row(
              modifier = Modifier.padding(12.dp),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.SpaceBetween
            ) {
              Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                Icon(Icons.Filled.WarningAmber, contentDescription = null, tint = EmergencyRed, modifier = Modifier.size(20.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                  text = dialFallbackNotice.orEmpty(),
                  fontSize = 12.sp,
                  fontWeight = FontWeight.SemiBold,
                  color = EmergencyRed
                )
              }
              IconButton(
                onClick = { dialFallbackNotice = null },
                modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp)
              ) {
                Icon(Icons.Filled.Close, contentDescription = if (isHindi) "बंद करें" else "Dismiss", tint = EmergencyRed)
              }
            }
          }
        }
      }

      // Emergency Banner (108 Direct Dial)
      item {
        Card(
          shape = RoundedCornerShape(16.dp),
          colors = CardDefaults.cardColors(containerColor = EmergencyRed),
          elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
          modifier = Modifier.fillMaxWidth().testTag("sos_108_card")
        ) {
          Row(
            modifier = Modifier.padding(18.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
          ) {
            Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
              Text(
                text = if (isHindi) "108 राष्ट्रीय एम्बुलेंस सेवा" else "108 National Ambulance",
                fontWeight = FontWeight.Bold,
                fontSize = 18.sp,
                color = Color.White
              )
              Spacer(modifier = Modifier.height(4.dp))
              Text(
                text = if (isHindi)
                  "आपातकालीन जीवन रक्षक चिकित्सा सहायता • 24x7 निःशुल्क"
                else
                  "Immediate Life Support & Emergency Transport • 24x7 Toll Free",
                fontSize = 12.sp,
                color = Color.White.copy(alpha = 0.92f)
              )
            }
            Button(
              onClick = { launchDialerSafely("108") },
              colors = ButtonDefaults.buttonColors(containerColor = Color.White),
              shape = RoundedCornerShape(12.dp),
              modifier = Modifier.heightIn(min = 48.dp).testTag("dial_108_btn")
            ) {
              Icon(Icons.Filled.Call, contentDescription = null, tint = EmergencyRed, modifier = Modifier.size(18.dp))
              Spacer(modifier = Modifier.width(6.dp))
              Text("108", color = EmergencyRed, fontWeight = FontWeight.Bold)
            }
          }
        }
      }

      // Quick Government Helplines
      item {
        SectionHeader(
          title = if (isHindi) "राष्ट्रीय आपातकालीन हेल्पलाइन" else "National Emergency Helplines",
          subtitle = if (isHindi) "सरकारी सहायता" else "Government Support"
        )
      }

      item {
        val helplines = listOf(
          Triple("102", if (isHindi) "जननी शिशु सुरक्षा (गर्भवती एवं नवजात)" else "Pregnant Women & Infant Transport", "102"),
          Triple("112", if (isHindi) "अखिल भारतीय आपातकालीन नंबर (पुलिस/फायर)" else "All-in-One National Emergency", "112"),
          Triple("14416", if (isHindi) "टेली-मानस (मानसिक स्वास्थ्य हेल्पलाइन)" else "Tele-MANAS Mental Health Support", "14416")
        )

        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
          helplines.forEach { (number, title, tel) ->
            Card(
              shape = RoundedCornerShape(12.dp),
              colors = CardDefaults.cardColors(containerColor = CardWhite),
              border = BorderStroke(1.dp, BorderMuted),
              elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
              modifier = Modifier.fillMaxWidth()
            ) {
              Row(
                modifier = Modifier.padding(14.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
              ) {
                Column(modifier = Modifier.weight(1f).padding(end = 10.dp)) {
                  Text(text = title, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = TextDark)
                  Text(
                    text = if (isHindi) "निःशुल्क हेल्पलाइन (Toll Free): $number" else "Toll Free: $number",
                    fontSize = 12.sp,
                    color = TextMuted
                  )
                }
                FilledTonalButton(
                  onClick = { launchDialerSafely(tel) },
                  shape = RoundedCornerShape(10.dp),
                  modifier = Modifier.heightIn(min = 48.dp).testTag("dial_helpline_$tel")
                ) {
                  Icon(Icons.Filled.Phone, contentDescription = null, modifier = Modifier.size(16.dp))
                  Spacer(modifier = Modifier.width(6.dp))
                  Text(number, fontWeight = FontWeight.Bold)
                }
              }
            }
          }
        }
      }

      // Persisted Personal Emergency Contacts
      item {
        Spacer(modifier = Modifier.height(4.dp))
        SectionHeader(
          title = if (isHindi) "व्यक्तिगत आपातकालीन संपर्क" else "Personal Emergency Contacts",
          subtitle = if (isHindi) "सक्रिय मरीज आईडी: $patientId" else "Active Patient ID: $patientId"
        )
      }

      if (contacts.isEmpty()) {
        item {
          Card(
            shape = RoundedCornerShape(14.dp),
            colors = CardDefaults.cardColors(containerColor = CardWhite),
            border = BorderStroke(1.dp, BorderMuted),
            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp)
          ) {
            Column(
              modifier = Modifier.padding(24.dp).fillMaxWidth(),
              horizontalAlignment = Alignment.CenterHorizontally
            ) {
              Icon(Icons.Filled.ContactPhone, contentDescription = null, tint = TextMuted, modifier = Modifier.size(40.dp))
              Spacer(modifier = Modifier.height(8.dp))
              Text(
                text = if (isHindi) "कोई व्यक्तिगत संपर्क सुरक्षित नहीं है" else "No Personal Contacts Saved",
                fontWeight = FontWeight.Bold,
                fontSize = 14.sp,
                color = TextDark
              )
              Text(
                text = if (isHindi)
                  "अपने परिवार, पड़ोसी या नजदीकी डॉक्टर का नंबर जोड़ने के लिए ऊपर '+' पर टैप करें।"
                else
                  "Add family, caregiver, or local ASHA worker contacts for one-tap emergency calling.",
                fontSize = 12.sp,
                color = TextMuted
              )
            }
          }
        }
      }

      items(contacts, key = { it.id }) { contact ->
        Card(
          shape = RoundedCornerShape(14.dp),
          colors = CardDefaults.cardColors(containerColor = CardWhite),
          border = BorderStroke(1.dp, BorderMuted),
          elevation = CardDefaults.cardElevation(defaultElevation = 1.dp),
          modifier = Modifier.fillMaxWidth().testTag("sos_contact_${contact.id}")
        ) {
          Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
          ) {
            Row(
              verticalAlignment = Alignment.CenterVertically,
              modifier = Modifier.weight(1f).padding(end = 8.dp)
            ) {
              Box(
                modifier = Modifier
                  .size(40.dp)
                  .clip(CircleShape)
                  .background(TealLight),
                contentAlignment = Alignment.Center
              ) {
                Icon(Icons.Filled.Person, contentDescription = null, tint = TealPrimary)
              }
              Spacer(modifier = Modifier.width(12.dp))
              Column {
                Text(
                  text = contact.name,
                  fontWeight = FontWeight.Bold,
                  fontSize = 15.sp,
                  color = TextDark
                )
                Text(
                  text = "${if (isHindi) contact.relationOrRoleHi else contact.relationOrRoleEn} • ${contact.phoneNumber}",
                  fontSize = 12.sp,
                  color = TextMuted
                )
              }
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
              IconButton(
                onClick = { launchDialerSafely(contact.phoneNumber) },
                modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp).testTag("dial_contact_${contact.id}")
              ) {
                Icon(Icons.Filled.Call, contentDescription = "Call", tint = SuccessGreen)
              }

              if (!isReadOnlyGuest) {
                IconButton(
                  onClick = {
                    if (isReadOnlyGuest) return@IconButton
                    coroutineScope.launch {
                      contactDao.delete(patientId, contact.id)
                    }
                  },
                  modifier = Modifier.testTag("delete_contact_${contact.id}")
                ) {
                  Icon(Icons.Filled.DeleteOutline, contentDescription = "Delete", tint = TextMuted)
                }
              }
            }
          }
        }
      }

      item {
        Spacer(modifier = Modifier.height(72.dp))
      }
    }
  }

  // Add Contact Modal
  if (showAddDialog && !isReadOnlyGuest) {
    var name by remember { mutableStateOf("") }
    var relation by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    val commonRelations = listOf(
      "Father (पिता)", "Mother (माता)", "Spouse (जीवनसाथी)",
      "Son/Daughter (बेटा/बेटी)", "Neighbor (पड़ोसी)", "ASHA Worker (आशा कार्यकर्ता)"
    )

    AlertDialog(
      onDismissRequest = { showAddDialog = false },
      title = {
        Text(
          text = if (isHindi) "आपातकालीन संपर्क जोड़ें" else "Add Emergency Contact",
          fontWeight = FontWeight.Bold,
          fontSize = 18.sp
        )
      },
      text = {
        Column(
          modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .imePadding(),
          verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
          OutlinedTextField(
            value = name,
            onValueChange = { name = it },
            label = { Text(if (isHindi) "नाम" else "Contact Name") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("add_contact_name")
          )
          OutlinedTextField(
            value = phone,
            onValueChange = { if (it.length <= 10 && it.all { c -> c.isDigit() }) phone = it },
            label = { Text(if (isHindi) "मोबाइल नंबर (10 अंक)" else "Phone Number (10 digits)") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("add_contact_phone")
          )
          OutlinedTextField(
            value = relation,
            onValueChange = { relation = it },
            label = { Text(if (isHindi) "संबंध (उदा. बेटा, पड़ोसी, आशा दीदी)" else "Relation / Role") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth().testTag("add_contact_relation")
          )
          FlowRow(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
          ) {
            commonRelations.forEach { preset ->
              FilterChip(
                selected = relation == preset,
                onClick = { relation = preset },
                label = { Text(preset, fontSize = 11.sp) }
              )
            }
          }
        }
      },
      confirmButton = {
        Button(
          onClick = {
            if (isReadOnlyGuest) return@Button
            if (name.isNotBlank() && phone.length >= 10) {
              val newContact = EmergencyContactEntity(
                id = "contact_${UUID.randomUUID().toString().substring(0, 8)}",
                patientId = patientId,
                name = name.trim(),
                relationOrRoleEn = relation.ifBlank { "Emergency Contact" },
                relationOrRoleHi = relation.ifBlank { "आपातकालीन संपर्क" },
                phoneNumber = phone.trim(),
                category = "FAMILY",
                isUserProvided = true
              )
              coroutineScope.launch {
                contactDao.insert(newContact)
                showAddDialog = false
              }
            }
          },
          colors = ButtonDefaults.buttonColors(containerColor = EmergencyRed),
          modifier = Modifier.heightIn(min = 48.dp).testTag("add_contact_confirm")
        ) {
          Text(if (isHindi) "सुरक्षित करें" else "Save Contact")
        }
      },
      dismissButton = {
        TextButton(
          onClick = { showAddDialog = false },
          modifier = Modifier.heightIn(min = 48.dp)
        ) {
          Text(if (isHindi) "रद्द करें" else "Cancel")
        }
      }
    )
  }
}
