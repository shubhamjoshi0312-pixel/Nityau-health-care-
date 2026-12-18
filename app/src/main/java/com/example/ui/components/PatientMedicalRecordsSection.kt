package com.example.ui.components

import android.content.Intent
import android.app.Activity
import android.content.ContextWrapper
import android.net.Uri
import android.provider.OpenableColumns
import android.view.WindowManager
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.example.data.remote.*
import com.example.ui.theme.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun PatientMedicalRecordsSection(
  patientId: String,
  isGuest: Boolean,
  isHindi: Boolean,
  backendClient: NityaAyuBackendClient = NityaAyuBackendClient.sharedInstance,
  appSessionState: AppSessionState = AppSessionState.LOCAL_DEBUG_DEMO,
  onSessionExpiredOrRevoked: () -> Unit = {}
) {
  val context = LocalContext.current
  val activity = remember(context) {
    generateSequence(context) { (it as? ContextWrapper)?.baseContext }
      .filterIsInstance<Activity>()
      .firstOrNull()
  }
  DisposableEffect(activity) {
    val window = activity?.window
    val wasSecure = window?.let {
      (it.attributes.flags and WindowManager.LayoutParams.FLAG_SECURE) != 0
    } ?: false
    window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    onDispose {
      if (!wasSecure) window?.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
    }
  }
  val coroutineScope = rememberCoroutineScope()
  val repository = remember(backendClient) { BackendMedicalRecordsRepository(backendClient) }

  var activeTab by remember { mutableStateOf("RECORDS") } // RECORDS | UPLOAD | LAB_REPORTS | SHARING
  var overview by remember { mutableStateOf<RemotePatientMedicalRecordsOverview?>(null) }
  var verifiedProviders by remember { mutableStateOf<List<RemoteVerifiedHealthcareProvider>>(emptyList()) }
  var sharesOverview by remember { mutableStateOf<RemotePatientSharesAndLogsOverview?>(null) }

  var isLoading by remember { mutableStateOf(false) }
  var isSubmitting by remember { mutableStateOf(false) }
  var feedbackBanner by remember { mutableStateOf<Pair<Boolean, String>?>(null) }
  var lastDownloadedFile by remember { mutableStateOf<Pair<File, String>?>(null) }

  fun sanitizeDownloadFileName(rawName: String, mimeType: String): String {
    val clean = rawName.trim().replace(Regex("[^A-Za-z0-9._-]"), "_")
    if (clean.isNotBlank() && clean != "." && clean != "..") return clean
    val ext = when {
      mimeType.contains("pdf", ignoreCase = true) -> "pdf"
      mimeType.contains("png", ignoreCase = true) -> "png"
      else -> "jpg"
    }
    return "ayuvdwar_report_${System.currentTimeMillis()}.$ext"
  }

  fun openPrivateMedicalFile(file: File, mimeType: String) {
    try {
      val contentUri = FileProvider.getUriForFile(
        context,
        "${context.packageName}.fileprovider",
        file
      )
      val viewIntent = Intent(Intent.ACTION_VIEW).apply {
        setDataAndType(contentUri, mimeType.ifBlank { "application/pdf" })
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      }
      context.startActivity(viewIntent)
    } catch (_: Exception) {
      feedbackBanner = false to (
        if (isHindi)
          "फ़ाइल खोलने के लिए इस डिवाइस में कोई PDF/इमेज व्यूअर ऐप उपलब्ध नहीं है (${file.name})।"
        else
          "No PDF or image viewer app is installed on this device to open ${file.name}."
        )
    }
  }

  fun downloadAndSaveMedicalRecord(doc: RemoteMedicalDocument, isLabReport: Boolean) {
    isSubmitting = true
    coroutineScope.launch {
      val res = repository.downloadPatientMedicalRecord(doc.id)
      isSubmitting = false
      when (res) {
        is BackendApiResult.Success -> {
          val bytes = Base64.decode(res.data.fileContentBase64, Base64.DEFAULT)
          val safeName = sanitizeDownloadFileName(res.data.fileName, res.data.mimeType)
          val savedFile = withContext(Dispatchers.IO) {
            val dir = File(context.cacheDir, "nityaayu_private_medical_records").apply { mkdirs() }
            val uniqueName = "${doc.id}_${java.util.UUID.randomUUID()}_$safeName"
            val outFile = File(dir, uniqueName)
            outFile.writeBytes(bytes)
            outFile
          }
          lastDownloadedFile = savedFile to res.data.mimeType
          feedbackBanner = true to (
            if (isLabReport) {
              if (isHindi)
                "सत्यापित लैब रिपोर्ट सुरक्षित रूप से डाउनलोड की गई: ${savedFile.name} (${BackendMedicalRecordsRepository.formatFileSize(res.data.fileSizeBytes)})"
              else
                "Verified lab report downloaded securely: ${savedFile.name} (${BackendMedicalRecordsRepository.formatFileSize(res.data.fileSizeBytes)})"
            } else {
              if (isHindi)
                "सुरक्षित रूप से डाउनलोड किया गया: ${savedFile.name} (${BackendMedicalRecordsRepository.formatFileSize(res.data.fileSizeBytes)})"
              else
                "Downloaded securely to app-private cache: ${savedFile.name} (${BackendMedicalRecordsRepository.formatFileSize(res.data.fileSizeBytes)})"
            }
          )
        }
        is BackendApiResult.Unauthorized -> {
          onSessionExpiredOrRevoked()
        }
        is BackendApiResult.ApiError -> {
          feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
        }
        is BackendApiResult.NetworkError -> {
          feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
        }
        else -> Unit
      }
    }
  }

  // Filter State
  var selectedCategoryFilter by remember { mutableStateOf("") }
  var searchQuery by remember { mutableStateOf("") }

  // Upload Form State
  var uploadTitle by remember { mutableStateOf("") }
  var uploadCategory by remember { mutableStateOf(MedicalRecordCategoryOption.PRESCRIPTION) }
  var uploadHospitalOrLab by remember { mutableStateOf("") }
  var uploadDoctorName by remember { mutableStateOf("") }
  var uploadReportDate by remember {
    mutableStateOf(SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date()))
  }
  var uploadNotes by remember { mutableStateOf("") }
  var pickedFileName by remember { mutableStateOf("") }
  var pickedMimeType by remember { mutableStateOf("application/pdf") }
  var pickedFileBase64 by remember { mutableStateOf("") }
  var pickedFileSizeBytes by remember { mutableStateOf(0) }
  var grantCareConsent by remember { mutableStateOf(true) }

  // Share Dialog State
  var documentToShare by remember { mutableStateOf<RemoteMedicalDocument?>(null) }
  var selectedRecipientId by remember { mutableStateOf("") }
  var sharePurpose by remember { mutableStateOf("Follow-up doctor consultation & report review") }
  var shareExpiryHours by remember { mutableStateOf(72) }
  var explicitShareConsentChecked by remember { mutableStateOf(false) }

  // Detail & Delete Confirmation State
  var selectedDetailDoc by remember { mutableStateOf<RemoteMedicalDocument?>(null) }
  var documentToDelete by remember { mutableStateOf<RemoteMedicalDocument?>(null) }

  // Zero-permission Android document picker (complies with Google Play Storage Policy)
  val documentPickerLauncher = rememberLauncherForActivityResult(
    contract = ActivityResultContracts.OpenDocument()
  ) { uri: Uri? ->
    if (uri != null) {
      coroutineScope.launch {
        try {
          val resolver = context.contentResolver
          val resolvedMime = resolver.getType(uri) ?: "application/pdf"
          if (resolvedMime !in setOf("application/pdf", "image/png", "image/jpeg")) {
            feedbackBanner = false to (
              if (isHindi)
                "केवल PDF, PNG या JPEG स्वास्थ्य दस्तावेज़ चुने जा सकते हैं।"
              else
                "Only PDF, PNG, or JPEG medical documents are allowed."
              )
            return@launch
          }

          var displayName = "medical_report.${if (resolvedMime == "application/pdf") "pdf" else if (resolvedMime == "image/png") "png" else "jpg"}"
          resolver.query(uri, null, null, null, null)?.use { cursor ->
            val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
            if (nameIdx >= 0 && cursor.moveToFirst()) {
              displayName = cursor.getString(nameIdx) ?: displayName
            }
          }

          val bytes = withContext(Dispatchers.IO) {
            resolver.openInputStream(uri)?.use { it.readBytes() }
          }

          if (bytes == null || bytes.isEmpty()) {
            feedbackBanner = false to (
              if (isHindi) "चयनित फ़ाइल खाली है।" else "Selected file is empty."
              )
            return@launch
          }

          if (bytes.size > 10 * 1024 * 1024) {
            feedbackBanner = false to (
              if (isHindi)
                "फ़ाइल का आकार 10 MB से अधिक नहीं हो सकता।"
              else
                "File size cannot exceed 10 MB."
              )
            return@launch
          }

          pickedFileName = displayName
          pickedMimeType = resolvedMime
          pickedFileSizeBytes = bytes.size
          pickedFileBase64 = Base64.encodeToString(bytes, Base64.NO_WRAP)
          feedbackBanner = true to (
            if (isHindi)
              "फ़ाइल चुनी गई: $displayName (${BackendMedicalRecordsRepository.formatFileSize(bytes.size)})"
            else
              "Selected file: $displayName (${BackendMedicalRecordsRepository.formatFileSize(bytes.size)})"
            )
        } catch (ex: Exception) {
          feedbackBanner = false to (
            if (isHindi) "फ़ाइल पढ़ने में त्रुटि हुई।" else "Unable to read selected document."
            )
        }
      }
    }
  }

  fun refreshMedicalRecords() {
    if (isGuest || !backendClient.isBackendConfigured || !backendClient.hasActiveSessionToken()) {
      return
    }
    isLoading = true
    coroutineScope.launch {
      val listRes = repository.listMyMedicalRecords(
        category = selectedCategoryFilter.takeIf { it.isNotBlank() },
        search = searchQuery.takeIf { it.isNotBlank() }
      )
      val providersRes = repository.listVerifiedProvidersForSharing()
      val sharesRes = repository.listMySharesAndAccessHistory()
      isLoading = false

      when (listRes) {
        is BackendApiResult.Success -> {
          overview = listRes.data
        }
        is BackendApiResult.Unauthorized -> {
          onSessionExpiredOrRevoked()
        }
        is BackendApiResult.ApiError -> {
          feedbackBanner = false to (if (isHindi) listRes.messageHi else listRes.messageEn)
        }
        else -> Unit
      }

      if (providersRes is BackendApiResult.Success) {
        verifiedProviders = providersRes.data
        if (selectedRecipientId.isBlank() && providersRes.data.isNotEmpty()) {
          selectedRecipientId = providersRes.data.first().partnerProfileId
        }
      }

      if (sharesRes is BackendApiResult.Success) {
        sharesOverview = sharesRes.data
      }
    }
  }

  LaunchedEffect(
    backendClient.isBackendConfigured,
    appSessionState,
    selectedCategoryFilter,
    searchQuery
  ) {
    refreshMedicalRecords()
  }

  Card(
    shape = RoundedCornerShape(18.dp),
    colors = CardDefaults.cardColors(containerColor = CardWhite),
    border = BorderStroke(1.dp, BorderMuted),
    elevation = CardDefaults.cardElevation(defaultElevation = 2.dp),
    modifier = Modifier
      .fillMaxWidth()
      .testTag("patient_medical_records_section_card")
  ) {
    Column(
      modifier = Modifier.padding(18.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
      // Header Row
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Row(
          verticalAlignment = Alignment.CenterVertically,
          modifier = Modifier.weight(1f)
        ) {
          Icon(
            imageVector = Icons.Filled.FolderShared,
            contentDescription = null,
            tint = TealPrimary,
            modifier = Modifier.size(26.dp)
          )
          Spacer(modifier = Modifier.width(10.dp))
          Column {
            Text(
              text = if (isHindi)
                "निजी मेडिकल रिकॉर्ड एवं लैब रिपोर्ट वॉल्ट"
              else
                "Private Medical Records & Lab Reports Vault",
              fontWeight = FontWeight.Bold,
              fontSize = 16.sp,
              color = TextDark
            )
            Text(
              text = if (isHindi)
                "DPDP सहमति-आधारित निजी स्टोरेज • डॉक्टर साझाकरण और ऑडिट लॉग"
              else
                "DPDP Consented Private Vault • Doctor Sharing & Access Audit",
              fontSize = 12.sp,
              color = TextMuted
            )
          }
        }

        if (backendClient.isBackendConfigured && backendClient.hasActiveSessionToken()) {
          IconButton(
            onClick = { refreshMedicalRecords() },
            modifier = Modifier.testTag("refresh_medical_records_btn")
          ) {
            Icon(
              imageVector = Icons.Filled.Refresh,
              contentDescription = if (isHindi) "रीफ्रेश करें" else "Refresh Medical Records",
              tint = TealPrimary
            )
          }
        }
      }

      // Mode Banner when Offline or Guest
      if (isGuest || !backendClient.isBackendConfigured || !backendClient.hasActiveSessionToken()) {
        Surface(
          shape = RoundedCornerShape(12.dp),
          color = TealLight,
          border = BorderStroke(1.dp, BorderMuted),
          modifier = Modifier.fillMaxWidth().testTag("medical_records_offline_notice")
        ) {
          Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(
              text = if (isHindi)
                "केंद्रीय मेडिकल रिकॉर्ड वॉल्ट के लिए प्रमाणित सर्वर सत्र आवश्यक है"
              else
                "Authenticated Server Session Required for Central Medical Records Vault",
              fontWeight = FontWeight.Bold,
              fontSize = 13.sp,
              color = TealDark
            )
            Text(
              text = if (isHindi)
                "आपके मेडिकल दस्तावेज़ और सत्यापित लैब रिपोर्ट कभी भी नकली या डमी डेटा से नहीं भरे जाते। अपने निजी क्लाउड वॉल्ट से रिपोर्ट अपलोड करने, डाउनलोड करने या डॉक्टर के साथ साझा करने के लिए अपने पंजीकृत खाते से लॉगिन करें।"
              else
                "Your medical records and verified lab reports are never populated with dummy or mock data. Sign in with your authenticated patient account to upload PDFs, view verified lab reports, or manage doctor sharing permissions.",
              fontSize = 12.sp,
              color = TextDark,
              lineHeight = 17.sp
            )
          }
        }
      }

      // Feedback Banner
      feedbackBanner?.let { (isSuccess, msg) ->
        Surface(
          shape = RoundedCornerShape(10.dp),
          color = if (isSuccess) SuccessLight else EmergencyBg,
          modifier = Modifier.fillMaxWidth().testTag("medical_records_feedback_banner")
        ) {
          Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.SpaceBetween,
              modifier = Modifier.fillMaxWidth()
            ) {
              Text(
                text = msg,
                fontSize = 12.sp,
                color = if (isSuccess) SuccessGreen else EmergencyRed,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.weight(1f)
              )
              IconButton(
                onClick = {
                  feedbackBanner = null
                  lastDownloadedFile = null
                },
                modifier = Modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp)
              ) {
                Icon(
                  imageVector = Icons.Filled.Close,
                  contentDescription = if (isHindi) "बंद करें" else "Dismiss",
                  tint = if (isSuccess) SuccessGreen else EmergencyRed,
                  modifier = Modifier.size(18.dp)
                )
              }
            }
            if (isSuccess && lastDownloadedFile != null) {
              val (fileToOpen, mimeToOpen) = lastDownloadedFile!!
              OutlinedButton(
                onClick = { openPrivateMedicalFile(fileToOpen, mimeToOpen) },
                shape = RoundedCornerShape(8.dp),
                border = BorderStroke(1.dp, SuccessGreen),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = SuccessGreen),
                modifier = Modifier.heightIn(min = 48.dp).testTag("open_downloaded_medical_file_btn")
              ) {
                Icon(Icons.Filled.OpenInNew, contentDescription = null, modifier = Modifier.size(16.dp))
                Spacer(modifier = Modifier.width(6.dp))
                Text(
                  text = if (isHindi) "रिपोर्ट खोलें / देखें" else "Open / View Report",
                  fontWeight = FontWeight.Bold,
                  fontSize = 12.sp
                )
              }
            }
          }
        }
      }

      // Navigation Pills
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(6.dp)
      ) {
        val tabs = listOf(
          "RECORDS" to (if (isHindi) "रिकॉर्ड (${overview?.totalCount ?: 0})" else "Records (${overview?.totalCount ?: 0})"),
          "UPLOAD" to (if (isHindi) "+ अपलोड" else "+ Upload"),
          "LAB_REPORTS" to (if (isHindi) "लैब (${overview?.labReportCount ?: 0})" else "Lab (${overview?.labReportCount ?: 0})"),
          "SHARING" to (if (isHindi) "साझाकरण" else "Sharing")
        )
        tabs.forEach { (tabKey, label) ->
          val selected = activeTab == tabKey
          OutlinedButton(
            onClick = { activeTab = tabKey },
            shape = RoundedCornerShape(10.dp),
            colors = ButtonDefaults.outlinedButtonColors(
              containerColor = if (selected) TealPrimary else Color.Transparent,
              contentColor = if (selected) Color.White else TealDark
            ),
            border = BorderStroke(1.dp, if (selected) TealPrimary else BorderMuted),
            contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
            modifier = Modifier
              .weight(1f)
              .heightIn(min = 48.dp)
              .testTag("medical_records_tab_$tabKey")
          ) {
            Text(
              text = label,
              fontSize = 11.sp,
              fontWeight = FontWeight.Bold,
              maxLines = 1
            )
          }
        }
      }

      // TAB 1: ALL RECORDS + FILTERS
      if (activeTab == "RECORDS") {
        OutlinedTextField(
          value = searchQuery,
          onValueChange = { searchQuery = it },
          label = {
            Text(
              if (isHindi) "शीर्षक, डॉक्टर या अस्पताल/लैब खोजें" else "Search title, doctor, or hospital/lab",
              fontSize = 12.sp
            )
          },
          leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
          singleLine = true,
          modifier = Modifier.fillMaxWidth().testTag("medical_records_search_input")
        )

        // Category Filter Row
        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
          val quickFilters = listOf(
            "" to (if (isHindi) "सभी" else "All"),
            "PRESCRIPTION" to (if (isHindi) "पर्चे" else "Rx"),
            "LAB_REPORT" to (if (isHindi) "लैब" else "Lab"),
            "IMAGING_SCAN" to (if (isHindi) "स्कैन" else "Scans")
          )
          quickFilters.forEach { (code, title) ->
            FilterChip(
              selected = selectedCategoryFilter == code,
              onClick = { selectedCategoryFilter = code },
              label = { Text(title, fontSize = 11.sp) },
              modifier = Modifier.testTag("medical_records_filter_chip_${if (code.isEmpty()) "ALL" else code}")
            )
          }
        }

        val docItems = overview?.items.orEmpty()
        if (isLoading) {
          Box(modifier = Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) {
            CircularProgressIndicator(color = TealPrimary, modifier = Modifier.size(28.dp))
          }
        } else if (docItems.isEmpty()) {
          Surface(
            shape = RoundedCornerShape(12.dp),
            color = SurfaceBackground,
            modifier = Modifier.fillMaxWidth().testTag("medical_records_list_empty")
          ) {
            Column(
              modifier = Modifier.padding(18.dp),
              horizontalAlignment = Alignment.CenterHorizontally
            ) {
              Icon(
                imageVector = Icons.Filled.Description,
                contentDescription = null,
                tint = TextMuted,
                modifier = Modifier.size(34.dp)
              )
              Spacer(modifier = Modifier.height(6.dp))
              Text(
                text = if (isHindi)
                  "कोई मेडिकल दस्तावेज़ या लैब रिपोर्ट उपलब्ध नहीं है"
                else
                  "No Medical Documents or Lab Reports Found",
                fontWeight = FontWeight.Bold,
                fontSize = 13.sp,
                color = TextDark,
                textAlign = TextAlign.Center
              )
              Spacer(modifier = Modifier.height(4.dp))
              Text(
                text = if (isHindi)
                  "अपना पहला डॉक्टर पर्चा या जांच रिपोर्ट PDF अपलोड करने के लिए '+ अपलोड' टैब चुनें।"
                else
                  "Tap the '+ Upload' tab to upload your first doctor prescription or diagnostic report PDF.",
                fontSize = 12.sp,
                color = TextMuted,
                textAlign = TextAlign.Center
              )
            }
          }
        } else {
          docItems.forEach { doc ->
            MedicalRecordItemCard(
              doc = doc,
              isHindi = isHindi,
              isSubmitting = isSubmitting,
              onDownload = {
                downloadAndSaveMedicalRecord(doc, isLabReport = doc.isLabVerifiedReport)
              },
              onShare = {
                documentToShare = doc
                explicitShareConsentChecked = false
              },
              onDetails = {
                selectedDetailDoc = doc
              },
              onDelete = {
                documentToDelete = doc
              }
            )
          }
        }
      }

      // TAB 2: UPLOAD MEDICAL RECORD
      if (activeTab == "UPLOAD") {
        Text(
          text = if (isHindi)
            "नया मेडिकल दस्तावेज़ अपलोड करें (PDF, PNG, JPEG • अधिकतम 10 MB)"
          else
            "Upload Medical Document (PDF, PNG, JPEG • Max 10 MB)",
          fontWeight = FontWeight.Bold,
          fontSize = 14.sp,
          color = TealDark
        )

        OutlinedTextField(
          value = uploadTitle,
          onValueChange = { uploadTitle = it },
          label = { Text(if (isHindi) "दस्तावेज़ का शीर्षक *" else "Document Title *", fontSize = 12.sp) },
          singleLine = true,
          modifier = Modifier.fillMaxWidth().testTag("upload_record_title_input")
        )

        // Category Selection Chips
        Text(
          text = if (isHindi) "दस्तावेज़ श्रेणी चुनें:" else "Select Document Category:",
          fontSize = 12.sp,
          fontWeight = FontWeight.SemiBold,
          color = TextDark
        )
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
          MedicalRecordCategoryOption.entries.chunked(2).forEach { rowItems ->
            Row(
              modifier = Modifier.fillMaxWidth(),
              horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
              rowItems.forEach { catOption ->
                val isSelected = uploadCategory == catOption
                FilterChip(
                  selected = isSelected,
                  onClick = { uploadCategory = catOption },
                  label = {
                    Text(
                      if (isHindi) catOption.labelHi else catOption.labelEn,
                      fontSize = 11.sp
                    )
                  },
                  modifier = Modifier
                    .weight(1f)
                    .testTag("upload_category_chip_${catOption.apiCode}")
                )
              }
            }
          }
        }

        OutlinedTextField(
          value = uploadHospitalOrLab,
          onValueChange = { uploadHospitalOrLab = it },
          label = { Text(if (isHindi) "अस्पताल / लैब का नाम" else "Hospital or Lab Name", fontSize = 12.sp) },
          singleLine = true,
          modifier = Modifier.fillMaxWidth().testTag("upload_record_hospital_input")
        )

        Row(
          modifier = Modifier.fillMaxWidth(),
          horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
          OutlinedTextField(
            value = uploadDoctorName,
            onValueChange = { uploadDoctorName = it },
            label = { Text(if (isHindi) "डॉक्टर का नाम" else "Doctor Name", fontSize = 12.sp) },
            singleLine = true,
            modifier = Modifier.weight(1f).testTag("upload_record_doctor_input")
          )
          OutlinedTextField(
            value = uploadReportDate,
            onValueChange = { uploadReportDate = it },
            label = { Text(if (isHindi) "तिथि (YYYY-MM-DD) *" else "Report Date *", fontSize = 12.sp) },
            singleLine = true,
            modifier = Modifier.weight(1f).testTag("upload_record_date_input")
          )
        }

        OutlinedTextField(
          value = uploadNotes,
          onValueChange = { uploadNotes = it },
          label = { Text(if (isHindi) "वैकल्पिक क्लिनिकल नोट्स" else "Optional Clinical Notes", fontSize = 12.sp) },
          modifier = Modifier.fillMaxWidth().testTag("upload_record_notes_input")
        )

        // File Picker Button (Zero-permission Android Document Picker)
        OutlinedButton(
          onClick = {
            documentPickerLauncher.launch(
              arrayOf("application/pdf", "image/png", "image/jpeg")
            )
          },
          shape = RoundedCornerShape(12.dp),
          border = BorderStroke(1.dp, TealPrimary),
          modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .testTag("pick_medical_document_file_btn")
        ) {
          Icon(Icons.Filled.AttachFile, contentDescription = null, tint = TealPrimary)
          Spacer(modifier = Modifier.width(8.dp))
          Text(
            text = if (pickedFileName.isNotBlank())
              "$pickedFileName (${BackendMedicalRecordsRepository.formatFileSize(pickedFileSizeBytes)})"
            else if (isHindi)
              "PDF / PNG / JPEG फ़ाइल चुनें (अधिकतम 10 MB)"
            else
              "Choose PDF / PNG / JPEG File (Max 10 MB)",
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            color = TealDark
          )
        }

        Row(
          verticalAlignment = Alignment.CenterVertically,
          modifier = Modifier.fillMaxWidth()
        ) {
          Checkbox(
            checked = grantCareConsent,
            onCheckedChange = { grantCareConsent = it },
            modifier = Modifier.testTag("upload_care_consent_checkbox")
          )
          Text(
            text = if (isHindi)
              "मैं इस दस्तावेज़ को निजी एन्क्रिप्टेड स्टोरेज में रखने की DPDP सहमति (CARE_RECORD_PROCESSING) देता/देती हूँ।"
            else
              "I grant DPDP Care Record Processing consent (CARE_RECORD_PROCESSING) to store this medical document privately.",
            fontSize = 11.sp,
            color = TextDark
          )
        }

        Button(
          onClick = {
            if (uploadTitle.isBlank() || pickedFileBase64.isBlank()) {
              feedbackBanner = false to (
                if (isHindi)
                  "कृपया दस्तावेज़ का शीर्षक दर्ज करें और वैध PDF/छवि फ़ाइल चुनें।"
                else
                  "Please enter a document title and choose a valid PDF or image file."
                )
              return@Button
            }
            isSubmitting = true
            coroutineScope.launch {
              val res = repository.uploadPatientMedicalRecord(
                title = uploadTitle,
                category = uploadCategory.apiCode,
                hospitalOrLabName = uploadHospitalOrLab,
                doctorName = uploadDoctorName,
                reportDate = uploadReportDate,
                notes = uploadNotes,
                fileName = pickedFileName,
                mimeType = pickedMimeType,
                fileContentBase64 = pickedFileBase64,
                grantCareRecordConsent = grantCareConsent
              )
              isSubmitting = false
              when (res) {
                is BackendApiResult.Success -> {
                  uploadTitle = ""
                  uploadHospitalOrLab = ""
                  uploadDoctorName = ""
                  uploadNotes = ""
                  pickedFileName = ""
                  pickedFileBase64 = ""
                  pickedFileSizeBytes = 0
                  feedbackBanner = true to (
                    if (isHindi)
                      "मेडिकल दस्तावेज़ निजी वॉल्ट में सफलतापूर्वक अपलोड किया गया।"
                    else
                      "Medical document uploaded securely to your private vault."
                    )
                  activeTab = "RECORDS"
                  refreshMedicalRecords()
                }
                is BackendApiResult.ValidationError -> {
                  feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                }
                is BackendApiResult.ApiError -> {
                  feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                }
                else -> Unit
              }
            }
          },
          enabled = !isSubmitting && backendClient.isBackendConfigured && backendClient.hasActiveSessionToken(),
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .testTag("submit_upload_medical_record_btn")
        ) {
          Text(
            text = if (isSubmitting)
              (if (isHindi) "अपलोड हो रहा है..." else "Uploading securely...")
            else
              (if (isHindi) "निजी वॉल्ट में अपलोड करें" else "Upload to Private Vault"),
            fontWeight = FontWeight.Bold,
            fontSize = 13.sp
          )
        }
      }

      // TAB 3: VERIFIED LAB REPORTS
      if (activeTab == "LAB_REPORTS") {
        val labReports = overview?.items.orEmpty().filter { it.isLabVerifiedReport }
        if (labReports.isEmpty()) {
          Text(
            text = if (isHindi)
              "अभी तक किसी सत्यापित लैब पार्टनर द्वारा आपके खाते में कोई रिपोर्ट अपलोड नहीं की गई है।"
            else
              "No laboratory reports have been uploaded by verified AYUVDWAR lab partners for your bookings yet.",
            fontSize = 12.sp,
            color = TextMuted,
            modifier = Modifier.testTag("lab_reports_tab_empty")
          )
        } else {
          labReports.forEach { doc ->
            MedicalRecordItemCard(
              doc = doc,
              isHindi = isHindi,
              isSubmitting = isSubmitting,
              onDownload = {
                downloadAndSaveMedicalRecord(doc, isLabReport = true)
              },
              onShare = {
                documentToShare = doc
                explicitShareConsentChecked = false
              },
              onDetails = { selectedDetailDoc = doc },
              onDelete = {}
            )
          }
        }
      }

      // TAB 4: DOCTOR SHARING & ACCESS AUDIT LOG
      if (activeTab == "SHARING") {
        Text(
          text = if (isHindi)
            "सक्रिय एवं पूर्व डॉक्टर साझाकरण (एक टैप में रद्द करें)"
          else
            "Active & Past Doctor Sharing Permissions (One-Tap Revoke)",
          fontWeight = FontWeight.Bold,
          fontSize = 13.sp,
          color = TealDark
        )

        val allShares = sharesOverview?.shares.orEmpty()
        if (allShares.isEmpty()) {
          Text(
            text = if (isHindi)
              "आपने अभी तक कोई मेडिकल रिकॉर्ड किसी डॉक्टर के साथ साझा नहीं किया है।"
            else
              "You have not shared any medical documents with a healthcare provider yet.",
            fontSize = 12.sp,
            color = TextMuted
          )
        } else {
          allShares.forEach { s ->
            Surface(
              shape = RoundedCornerShape(12.dp),
              color = SurfaceBackground,
              border = BorderStroke(1.dp, BorderMuted),
              modifier = Modifier
                .fillMaxWidth()
                .testTag("patient_share_row_${s.id}")
            ) {
              Column(
                modifier = Modifier.padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
              ) {
                Row(
                  modifier = Modifier.fillMaxWidth(),
                  horizontalArrangement = Arrangement.SpaceBetween,
                  verticalAlignment = Alignment.CenterVertically
                ) {
                  Text(
                    text = s.documentTitle,
                    fontWeight = FontWeight.Bold,
                    fontSize = 13.sp,
                    color = TextDark
                  )
                  StatusPill(
                    text = s.status,
                    bg = if (s.status == "ACTIVE") SuccessLight else WarningLight,
                    textColor = if (s.status == "ACTIVE") SuccessGreen else WarningAmber
                  )
                }
                Text(
                  text = if (isHindi)
                    "प्राप्तकर्ता: ${s.recipientDisplayName} (${s.recipientCategory})\nउद्देश्य: ${s.purpose}\nसमाप्ति: ${s.expiresAt.take(16)} • एक्सेस संख्या: ${s.accessCount}"
                  else
                    "Recipient: ${s.recipientDisplayName} (${s.recipientCategory})\nPurpose: ${s.purpose}\nExpires: ${s.expiresAt.take(16)} • Access Count: ${s.accessCount}",
                  fontSize = 11.sp,
                  color = TextDark,
                  lineHeight = 16.sp
                )
                if (s.status == "ACTIVE") {
                  OutlinedButton(
                    onClick = {
                      isSubmitting = true
                      coroutineScope.launch {
                        val res = repository.revokeMedicalDocumentShare(s.id)
                        isSubmitting = false
                        if (res is BackendApiResult.Success) {
                          feedbackBanner = true to (
                            if (isHindi)
                              "साझा पहुँच तुरंत रद्द कर दी गई है।"
                            else
                              "Shared access revoked immediately."
                            )
                          refreshMedicalRecords()
                        } else if (res is BackendApiResult.ApiError) {
                          feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
                        }
                      }
                    },
                    enabled = !isSubmitting,
                    border = BorderStroke(1.dp, EmergencyRed),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = EmergencyRed),
                    modifier = Modifier
                      .fillMaxWidth()
                      .heightIn(min = 48.dp)
                      .testTag("revoke_share_btn_${s.id}")
                  ) {
                    Text(
                      if (isHindi) "पहुँच तुरंत रद्द करें (Revoke Access)" else "Revoke Access Immediately",
                      fontSize = 12.sp,
                      fontWeight = FontWeight.Bold
                    )
                  }
                }
              }
            }
          }
        }

        HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
        Text(
          text = if (isHindi)
            "एक्सेस ऑडिट लॉग (किसने कब देखा)"
          else
            "Access Audit Log (Who Accessed & When)",
          fontWeight = FontWeight.Bold,
          fontSize = 13.sp,
          color = TealDark
        )
        val logs = sharesOverview?.accessLogs.orEmpty()
        if (logs.isEmpty()) {
          Text(
            text = if (isHindi) "कोई ऑडिट लॉग नहीं।" else "No access audit events recorded yet.",
            fontSize = 12.sp,
            color = TextMuted
          )
        } else {
          logs.take(12).forEach { log ->
            Text(
              text = "• ${log.actionType} — ${log.documentTitle} (${log.accessorName ?: log.accessorRole}) • ${log.createdAt.take(16)}",
              fontSize = 11.sp,
              color = TextDark
            )
          }
        }
      }
    }
  }

  // SHARE DIALOG
  documentToShare?.let { doc ->
    AlertDialog(
      onDismissRequest = { documentToShare = null },
      title = {
        Text(
          text = if (isHindi)
            "सत्यापित डॉक्टर के साथ साझा करें: ${doc.title}"
          else
            "Share with Verified Provider: ${doc.title}",
          fontWeight = FontWeight.Bold,
          fontSize = 15.sp
        )
      },
      text = {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
          if (verifiedProviders.isEmpty()) {
            Text(
              text = if (isHindi)
                "वर्तमान में कोई VERIFIED_APPROVED डॉक्टर/प्रदाता उपलब्ध नहीं है।"
              else
                "No VERIFIED_APPROVED healthcare providers are currently available for sharing.",
              fontSize = 12.sp
            )
          } else {
            Text(
              text = if (isHindi) "सत्यापित प्राप्तकर्ता चुनें:" else "Select Verified Recipient:",
              fontSize = 12.sp,
              fontWeight = FontWeight.SemiBold
            )
            verifiedProviders.take(4).forEach { provider ->
              FilterChip(
                selected = selectedRecipientId == provider.partnerProfileId,
                onClick = { selectedRecipientId = provider.partnerProfileId },
                label = {
                  Text("${provider.displayName} (${provider.partnerCategory})", fontSize = 11.sp)
                },
                modifier = Modifier.fillMaxWidth()
              )
            }

            OutlinedTextField(
              value = sharePurpose,
              onValueChange = { sharePurpose = it },
              label = { Text(if (isHindi) "साझा करने का उद्देश्य *" else "Purpose *", fontSize = 12.sp) },
              singleLine = true,
              modifier = Modifier.fillMaxWidth()
            )

            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
              listOf(24 to "24h", 72 to "3d", 168 to "7d").forEach { (hrs, lbl) ->
                FilterChip(
                  selected = shareExpiryHours == hrs,
                  onClick = { shareExpiryHours = hrs },
                  label = { Text(lbl, fontSize = 11.sp) }
                )
              }
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
              Checkbox(
                checked = explicitShareConsentChecked,
                onCheckedChange = { explicitShareConsentChecked = it },
                modifier = Modifier.testTag("confirm_share_consent_checkbox")
              )
              Text(
                text = if (isHindi)
                  "मैं इस दस्तावेज़ को चुने गए प्रदाता के साथ सीमित समय के लिए साझा करने की स्पष्ट सहमति देता/देती हूँ।"
                else
                  "I explicitly consent to share this medical document with the selected provider for the chosen duration.",
                fontSize = 11.sp
              )
            }
          }
        }
      },
      confirmButton = {
        Button(
          onClick = {
            if (!explicitShareConsentChecked || selectedRecipientId.isBlank()) return@Button
            isSubmitting = true
            coroutineScope.launch {
              val res = repository.shareMedicalDocument(
                documentId = doc.id,
                recipientPartnerProfileId = selectedRecipientId,
                purpose = sharePurpose,
                expiresInHours = shareExpiryHours,
                explicitConsentConfirmed = true
              )
              isSubmitting = false
              if (res is BackendApiResult.Success) {
                documentToShare = null
                feedbackBanner = true to (
                  if (isHindi)
                    "दस्तावेज़ सफलतापूर्वक साझा किया गया।"
                  else
                    "Document shared with time-bounded consent."
                  )
                refreshMedicalRecords()
              } else if (res is BackendApiResult.ApiError) {
                feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
              }
            }
          },
          enabled = !isSubmitting && explicitShareConsentChecked && selectedRecipientId.isNotBlank(),
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          modifier = Modifier.testTag("confirm_share_document_btn")
        ) {
          Text(if (isHindi) "साझा करें" else "Confirm Share")
        }
      },
      dismissButton = {
        TextButton(onClick = { documentToShare = null }) {
          Text(if (isHindi) "रद्द करें" else "Cancel")
        }
      }
    )
  }

  // DELETE CONFIRMATION DIALOG
  documentToDelete?.let { doc ->
    AlertDialog(
      onDismissRequest = { documentToDelete = null },
      title = {
        Text(
          text = if (isHindi) "दस्तावेज़ हटाएं?" else "Delete Medical Document?",
          fontWeight = FontWeight.Bold
        )
      },
      text = {
        Text(
          text = if (isHindi)
            "क्या आप निश्चित रूप से '${doc.title}' को निजी स्टोरेज से हटाना चाहते हैं? इसके सभी सक्रिय डॉक्टर साझाकरण तुरंत रद्द हो जाएंगे।"
          else
            "Are you sure you want to delete '${doc.title}' from private storage? All active doctor shares for this document will be immediately revoked.",
          fontSize = 13.sp
        )
      },
      confirmButton = {
        Button(
          onClick = {
            isSubmitting = true
            coroutineScope.launch {
              val res = repository.deletePatientMedicalRecord(doc.id)
              isSubmitting = false
              documentToDelete = null
              if (res is BackendApiResult.Success) {
                feedbackBanner = true to (
                  if (isHindi)
                    "दस्तावेज़ निजी स्टोरेज से हटा दिया गया है।"
                  else
                    "Medical document deleted from private storage."
                  )
                refreshMedicalRecords()
              } else if (res is BackendApiResult.ApiError) {
                feedbackBanner = false to (if (isHindi) res.messageHi else res.messageEn)
              }
            }
          },
          colors = ButtonDefaults.buttonColors(containerColor = EmergencyRed),
          modifier = Modifier.testTag("confirm_delete_medical_record_btn")
        ) {
          Text(if (isHindi) "हाँ, हटाएं" else "Delete")
        }
      },
      dismissButton = {
        TextButton(onClick = { documentToDelete = null }) {
          Text(if (isHindi) "रद्द करें" else "Cancel")
        }
      }
    )
  }

  // DOCUMENT DETAILS DIALOG
  selectedDetailDoc?.let { doc ->
    AlertDialog(
      onDismissRequest = { selectedDetailDoc = null },
      title = {
        Text(
          text = doc.title,
          fontWeight = FontWeight.Bold,
          fontSize = 15.sp
        )
      },
      text = {
        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
          Text(
            text = if (isHindi)
              "श्रेणी: ${doc.category}\nरिपोर्ट तिथि: ${doc.reportDate}\nफ़ाइल: ${doc.safeFileName} (${BackendMedicalRecordsRepository.formatFileSize(doc.fileSizeBytes)})\nMIME: ${doc.mimeType}\nSHA-256: ${doc.checksumSha256.take(24)}..." +
                (if (doc.isLabVerifiedReport) "\nसैंपल स्थिति: ${doc.sampleStatus ?: "REPORT_READY"}\nसैंपल बारकोड: ${doc.sampleBarcode ?: "N/A"} (${doc.sampleType ?: "BLOOD"})" else "")
            else
              "Category: ${doc.category}\nReport Date: ${doc.reportDate}\nFile: ${doc.safeFileName} (${BackendMedicalRecordsRepository.formatFileSize(doc.fileSizeBytes)})\nMIME: ${doc.mimeType}\nSHA-256: ${doc.checksumSha256.take(24)}..." +
                (if (doc.isLabVerifiedReport) "\nSample Status: ${doc.sampleStatus ?: "REPORT_READY"}\nSample Barcode: ${doc.sampleBarcode ?: "N/A"} (${doc.sampleType ?: "BLOOD"})" else ""),
            fontSize = 12.sp,
            lineHeight = 17.sp
          )
          if (doc.sampleEventHistory.isNotEmpty()) {
            Text(
              text = if (isHindi) "सैंपल जीवनचक्र इतिहास:" else "Sample Lifecycle History:",
              fontWeight = FontWeight.Bold,
              fontSize = 12.sp,
              color = TealDark
            )
            doc.sampleEventHistory.takeLast(5).forEach { ev ->
              Text(
                text = "• ${ev.status} (${ev.barcode}) — ${ev.timestamp.take(19).replace('T', ' ')}",
                fontSize = 11.sp,
                color = TextDark
              )
            }
          }
        }
      },
      confirmButton = {
        TextButton(onClick = { selectedDetailDoc = null }) {
          Text(if (isHindi) "बंद करें" else "Close")
        }
      }
    )
  }
}

@Composable
private fun MedicalRecordItemCard(
  doc: RemoteMedicalDocument,
  isHindi: Boolean,
  isSubmitting: Boolean,
  onDownload: () -> Unit,
  onShare: () -> Unit,
  onDetails: () -> Unit,
  onDelete: () -> Unit
) {
  Surface(
    shape = RoundedCornerShape(14.dp),
    color = SurfaceBackground,
    border = BorderStroke(1.dp, BorderMuted),
    modifier = Modifier
      .fillMaxWidth()
      .testTag("medical_record_card_${doc.id}")
  ) {
    Column(
      modifier = Modifier.padding(14.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
      ) {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
          StatusPill(
            text = if (doc.isLabVerifiedReport)
              (if (isHindi) "सत्यापित लैब रिपोर्ट" else "VERIFIED LAB REPORT")
            else
              (if (isHindi) "मरीज द्वारा अपलोड" else "PATIENT UPLOADED"),
            bg = if (doc.isLabVerifiedReport) SuccessLight else TealLight,
            textColor = if (doc.isLabVerifiedReport) SuccessGreen else TealDark
          )
          if (doc.isLabVerifiedReport) {
            StatusPill(
              text = doc.sampleStatus ?: "REPORT_READY",
              bg = SuccessLight,
              textColor = SuccessGreen
            )
          }
        }
        Text(
          text = doc.reportDate,
          fontSize = 11.sp,
          fontWeight = FontWeight.SemiBold,
          color = TextMuted
        )
      }

      Text(
        text = doc.title,
        fontWeight = FontWeight.Bold,
        fontSize = 14.sp,
        color = TextDark
      )

      Text(
        text = buildString {
          append(doc.category)
          doc.hospitalOrLabName?.let { append(" • $it") }
          doc.doctorName?.let { append(" • $it") }
        },
        fontSize = 12.sp,
        color = TextMuted
      )

      if (doc.isLabVerifiedReport && (!doc.sampleBarcode.isNullOrBlank() || !doc.sampleType.isNullOrBlank())) {
        Text(
          text = if (isHindi)
            "सैंपल बारकोड: ${doc.sampleBarcode ?: "N/A"} • प्रकार: ${doc.sampleType ?: "BLOOD"} • स्थिति: ${doc.sampleStatus ?: "REPORT_READY"}"
          else
            "Sample Barcode: ${doc.sampleBarcode ?: "N/A"} • Type: ${doc.sampleType ?: "BLOOD"} • Status: ${doc.sampleStatus ?: "REPORT_READY"}",
          fontSize = 11.sp,
          fontWeight = FontWeight.SemiBold,
          color = TealDark
        )
      }

      Text(
        text = "${doc.safeFileName} (${BackendMedicalRecordsRepository.formatFileSize(doc.fileSizeBytes)}) • " +
          (if (isHindi) "सक्रिय साझाकरण: ${doc.activeShareCount}" else "Active Shares: ${doc.activeShareCount}"),
        fontSize = 11.sp,
        color = TealDark
      )

      Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(6.dp)
      ) {
        Button(
          onClick = onDownload,
          enabled = !isSubmitting,
          colors = ButtonDefaults.buttonColors(containerColor = TealPrimary),
          contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
          modifier = Modifier
            .weight(1f)
            .heightIn(min = 48.dp)
            .testTag("download_medical_record_btn_${doc.id}")
        ) {
          Text(if (isHindi) "डाउनलोड" else "Download", fontSize = 11.sp)
        }

        OutlinedButton(
          onClick = onShare,
          enabled = !isSubmitting,
          contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
          modifier = Modifier
            .weight(1f)
            .heightIn(min = 48.dp)
            .testTag("share_medical_record_btn_${doc.id}")
        ) {
          Text(if (isHindi) "साझा करें" else "Share", fontSize = 11.sp)
        }

        OutlinedButton(
          onClick = onDetails,
          contentPadding = PaddingValues(horizontal = 10.dp, vertical = 6.dp),
          modifier = Modifier
            .heightIn(min = 48.dp)
            .testTag("detail_medical_record_btn_${doc.id}")
        ) {
          Text(if (isHindi) "विवरण" else "Info", fontSize = 11.sp)
        }

        if (doc.canPatientDelete) {
          IconButton(
            onClick = onDelete,
            modifier = Modifier
              .size(48.dp)
              .testTag("delete_medical_record_btn_${doc.id}")
          ) {
            Icon(
              imageVector = Icons.Filled.DeleteOutline,
              contentDescription = if (isHindi) "दस्तावेज़ हटाएं" else "Delete Document",
              tint = EmergencyRed
            )
          }
        }
      }
    }
  }
}
