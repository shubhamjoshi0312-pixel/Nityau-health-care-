package com.example.data.remote

import org.json.JSONObject

/**
 * Reference-only pathology tests. A lab partner must verify each test and enter its own price
 * before creating a publishable service; catalog entries are never automatically listed.
 */
data class LabTestMasterCatalogItem(
  val serviceCode: String,
  val category: String,
  val title: String,
  val titleHindi: String,
  val specimenReference: String,
  val fastingReference: Boolean
)

object LabTestMasterCatalogParser {
  fun parse(json: String): List<LabTestMasterCatalogItem> {
    val tests = JSONObject(json).optJSONArray("tests") ?: return emptyList()
    return buildList {
      for (index in 0 until tests.length()) {
        val item = tests.optJSONObject(index) ?: continue
        val code = item.optString("serviceCode").trim()
        val category = item.optString("category").trim()
        val title = item.optString("title").trim()
        if (code.length < 3 || category.isBlank() || title.length < 3) continue
        add(
          LabTestMasterCatalogItem(
            serviceCode = code,
            category = category,
            title = title,
            titleHindi = item.optString("titleHindi").trim().ifBlank { title },
            specimenReference = item.optString("specimen").trim(),
            fastingReference = item.optBoolean("fastingRequired", false)
          )
        )
      }
    }.distinctBy { it.serviceCode }
  }
}
