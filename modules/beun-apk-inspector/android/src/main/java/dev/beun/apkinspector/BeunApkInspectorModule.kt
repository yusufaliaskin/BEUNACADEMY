package dev.beun.apkinspector

import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.security.MessageDigest
import java.util.zip.ZipFile

class BeunApkInspectorModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BeunApkInspector")

    AsyncFunction("inspect") { apkPath: String, expectedPackage: String?, expectedVersionCode: Int, manifestMinSdk: Int, manifestAbis: List<String> ->
      val context = appContext.reactContext ?: throw IllegalStateException("React context unavailable")
      val pm = context.packageManager
      val file = File(apkPath.removePrefix("file://"))
      if (!file.exists()) throw IllegalArgumentException("APK_NOT_FOUND")

      @Suppress("DEPRECATION")
      val flags = PackageManager.GET_SIGNING_CERTIFICATES or PackageManager.GET_SIGNATURES
      val archiveInfo = pm.getPackageArchiveInfo(file.absolutePath, flags)
        ?: throw IllegalArgumentException("INVALID_APK")
      val appInfo = archiveInfo.applicationInfo ?: throw IllegalArgumentException("INVALID_APK")
      appInfo.sourceDir = file.absolutePath
      appInfo.publicSourceDir = file.absolutePath

      val versionCode = if (Build.VERSION.SDK_INT >= 28) archiveInfo.longVersionCode else {
        @Suppress("DEPRECATION") archiveInfo.versionCode.toLong()
      }
      val minSdk = if (Build.VERSION.SDK_INT >= 24) appInfo.minSdkVersion else 21
      val archiveCerts = certificateDigests(archiveInfo)
      @Suppress("DEPRECATION")
      val currentInfo = pm.getPackageInfo(context.packageName, flags)
      val currentCerts = certificateDigests(currentInfo)
      val signatureMatches = archiveCerts.isNotEmpty() && currentCerts.any { archiveCerts.contains(it) }

      val apkAbis = mutableSetOf<String>()
      try {
        ZipFile(file).use { zip ->
          zip.entries().asSequence().forEach { entry ->
            val name = entry.name
            if (name.startsWith("lib/")) {
              val parts = name.split('/')
              if (parts.size >= 3) apkAbis.add(parts[1])
            }
          }
        }
      } catch (_: Exception) {
        throw IllegalArgumentException("INVALID_APK")
      }

      val packageMatches = expectedPackage.isNullOrBlank() || archiveInfo.packageName == expectedPackage
      val versionMatches = expectedVersionCode <= 0 || versionCode == expectedVersionCode.toLong()
      val minSdkCompatible = Build.VERSION.SDK_INT >= manifestMinSdk
      val deviceAbis = Build.SUPPORTED_ABIS.toList()
      val abiCompatible = manifestAbis.isEmpty() || manifestAbis.any { deviceAbis.contains(it) }

      mapOf(
        "packageName" to archiveInfo.packageName,
        "versionCode" to versionCode,
        "versionName" to (archiveInfo.versionName ?: ""),
        "minSdk" to minSdk,
        "abis" to apkAbis.toList(),
        "certificateSha256" to archiveCerts,
        "signatureMatchesCurrent" to signatureMatches,
        "packageMatches" to packageMatches,
        "versionMatches" to versionMatches,
        "minSdkCompatible" to minSdkCompatible,
        "abiCompatible" to abiCompatible,
      )
    }
  }

  private fun certificateDigests(info: PackageInfo): List<String> {
    val signatures = if (Build.VERSION.SDK_INT >= 28) {
      info.signingInfo?.apkContentsSigners ?: emptyArray()
    } else {
      @Suppress("DEPRECATION") info.signatures ?: emptyArray()
    }
    return signatures.map { signature ->
      MessageDigest.getInstance("SHA-256").digest(signature.toByteArray()).joinToString("") { byte ->
        "%02x".format(byte)
      }
    }
  }
}
