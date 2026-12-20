package com.example.ui.components

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.example.data.remote.BackendApiResult
import com.example.data.remote.BackendLabWorkflowRepository
import com.example.data.remote.NityaAyuBackendClient
import com.example.data.remote.RemoteLabCollectorRosterMember
import com.example.data.remote.RemoteLabEligibleBookingDto
import com.example.ui.theme.CardWhite
import com.example.ui.theme.TextMuted
import com.example.ui.theme.TealDark
import kotlinx.coroutines.launch

@Composable
fun LabCollectorAssignmentSection(
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient,
  onSessionExpired: () -> Unit
) {
  val repo = remember(backendClient) { BackendLabWorkflowRepository(backendClient) }
  val scope = rememberCoroutineScope()
  var roster by remember { mutableStateOf<List<RemoteLabCollectorRosterMember>>(emptyList()) }
  var bookings by remember { mutableStateOf<List<RemoteLabEligibleBookingDto>>(emptyList()) }
  var assignments by remember { mutableStateOf<List<com.example.data.remote.RemoteLabCollectorAssignment>>(emptyList()) }
  var selectedByBooking by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
  var staffMobile by remember { mutableStateOf("") }
  var expandedBooking by remember { mutableStateOf<String?>(null) }
  var loading by remember { mutableStateOf(false) }
  var busyBooking by remember { mutableStateOf<String?>(null) }
  var error by remember { mutableStateOf<String?>(null) }
  var notice by remember { mutableStateOf<String?>(null) }

  suspend fun refresh() {
    loading = true
    error = null
    val rosterResult = repo.listLabCollectorRoster()
    val bookingResult = repo.getEligibleBookings()
    val assignmentResult = repo.listLabCollectorAssignments()
    if (rosterResult is BackendApiResult.Success) roster = rosterResult.data
    else if (rosterResult is BackendApiResult.Unauthorized) onSessionExpired()
    if (bookingResult is BackendApiResult.Success) bookings = bookingResult.data
    else if (bookingResult is BackendApiResult.Unauthorized) onSessionExpired()
    if (assignmentResult is BackendApiResult.Success) assignments = assignmentResult.data
    else if (assignmentResult is BackendApiResult.Unauthorized) onSessionExpired()
    if (rosterResult !is BackendApiResult.Success || bookingResult !is BackendApiResult.Success || assignmentResult !is BackendApiResult.Success) {
      error = if (isHindi) "कलेक्टर की जानकारी लोड नहीं हुई। फिर प्रयास करें।" else "Could not load collector information. Please try again."
    }
    loading = false
  }

  LaunchedEffect(backendClient) { refresh() }

  Card(
    modifier = Modifier.fillMaxWidth(),
    colors = CardDefaults.cardColors(containerColor = CardWhite)
  ) {
    Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
      Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(if (isHindi) "होम कलेक्शन कलेक्टर" else "Home Collection Collectors", color = TealDark, fontWeight = FontWeight.Bold)
        TextButton(onClick = { scope.launch { refresh() } }, enabled = !loading) {
          Text(if (isHindi) "रिफ्रेश" else "Refresh")
        }
      }
      Text(
        if (isHindi) "केवल मंजूर कलेक्टर नियुक्त किए जा सकते हैं। मरीज की लोकेशन उसकी अनुमति के बाद ही साझा होगी।"
        else "Only approved collectors can be assigned. Patient location is shared only with the patient's permission.",
        color = TextMuted,
        style = MaterialTheme.typography.bodySmall
      )
      OutlinedTextField(
        value = staffMobile,
        onValueChange = { value -> staffMobile = value.filter { it.isDigit() }.take(10) },
        label = { Text(if (isHindi) "कलेक्टर का पंजीकृत मोबाइल नंबर" else "Collector registered mobile number") },
        singleLine = true,
        modifier = Modifier.fillMaxWidth()
      )
      Button(
        onClick = {
          scope.launch {
            when (val result = repo.registerLabCollector(staffMobile)) {
              is BackendApiResult.Success -> {
                staffMobile = ""
                notice = if (isHindi) "कलेक्टर का अनुरोध भेज दिया गया है। मंजूरी के बाद नियुक्त कर सकेंगे।" else "Collector request submitted. You can assign them after approval."
                refresh()
              }
              is BackendApiResult.Unauthorized -> onSessionExpired()
              else -> error = if (isHindi) "कलेक्टर अनुरोध नहीं भेजा जा सका। नंबर और खाता जाँचें।" else "Could not submit collector request. Check the number and account."
            }
          }
        },
        enabled = staffMobile.length == 10 && !loading
      ) { Text(if (isHindi) "कलेक्टर जोड़ें" else "Add collector") }
      if (roster.any { it.approvedAt == null }) {
        Text(if (isHindi) "कुछ कलेक्टर अनुरोध मंजूरी की प्रतीक्षा में हैं।" else "Some collector requests are awaiting approval.", color = TextMuted)
      }
      error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
      notice?.let { Text(it, color = TealDark) }
      if (loading && bookings.isEmpty()) LinearProgressIndicator(modifier = Modifier.fillMaxWidth())
      val approvedRoster = roster.filter { it.approvedAt != null }
      val homeBookings = bookings.filter { it.deliveryMode == "SAMPLE_PICKUP" }
      if (homeBookings.isEmpty()) {
        Text(if (isHindi) "अभी कोई होम कलेक्शन बुकिंग नहीं है।" else "No home collection bookings yet.", color = TextMuted)
      } else {
        homeBookings.forEach { booking ->
          val assignment = assignments.firstOrNull { it.bookingId == booking.bookingId }
          Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(booking.patientFullName, fontWeight = FontWeight.SemiBold)
            Text(booking.serviceTitle, color = TextMuted, style = MaterialTheme.typography.bodySmall)
            if (assignment != null) {
              Text(
                when (assignment.status) {
                  "ASSIGNED" -> if (isHindi) "कलेक्टर नियुक्त" else "Collector assigned"
                  "ACCEPTED" -> if (isHindi) "कलेक्टर ने स्वीकार किया" else "Collector accepted"
                  "EN_ROUTE" -> if (isHindi) "कलेक्टर रास्ते में है" else "Collector on the way"
                  "ARRIVED" -> if (isHindi) "कलेक्टर पहुँच गया" else "Collector arrived"
                  "SAMPLE_COLLECTED" -> if (isHindi) "सैंपल ले लिया गया" else "Sample collected"
                  else -> if (isHindi) "स्थिति अपडेट हो रही है" else "Status updating"
                }
              )
            } else if (approvedRoster.isEmpty()) {
              Text(if (isHindi) "अभी कोई मंजूर कलेक्टर उपलब्ध नहीं है।" else "No approved collectors are available.", color = TextMuted)
            } else {
              Box {
                OutlinedButton(onClick = { expandedBooking = booking.bookingId }) {
                  val selectedName = roster.firstOrNull { it.id == selectedByBooking[booking.bookingId] }?.fullName
                  Text(selectedName ?: if (isHindi) "कलेक्टर चुनें" else "Choose collector")
                }
                DropdownMenu(expanded = expandedBooking == booking.bookingId, onDismissRequest = { expandedBooking = null }) {
                  approvedRoster.forEach { member ->
                    DropdownMenuItem(
                      text = { Text(member.fullName) },
                      onClick = {
                        selectedByBooking = selectedByBooking + (booking.bookingId to member.id)
                        expandedBooking = null
                      }
                    )
                  }
                }
              }
              Button(
                onClick = {
                  val memberId = selectedByBooking[booking.bookingId]
                  if (memberId != null) scope.launch {
                    busyBooking = booking.bookingId
                    when (val result = repo.assignLabCollector(booking.bookingId, memberId)) {
                      is BackendApiResult.Success -> {
                        notice = if (isHindi) "कलेक्टर नियुक्त हो गया।" else "Collector assigned."
                        refresh()
                      }
                      is BackendApiResult.Unauthorized -> onSessionExpired()
                      else -> error = if (isHindi) "कलेक्टर नियुक्त नहीं हो सका।" else "Could not assign collector."
                    }
                    busyBooking = null
                  }
                },
                enabled = selectedByBooking[booking.bookingId] != null && busyBooking != booking.bookingId
              ) { Text(if (busyBooking == booking.bookingId) (if (isHindi) "नियुक्त हो रहा है..." else "Assigning...") else (if (isHindi) "कलेक्टर नियुक्त करें" else "Assign collector")) }
            }
          }
          HorizontalDivider()
        }
      }
    }
  }
}
