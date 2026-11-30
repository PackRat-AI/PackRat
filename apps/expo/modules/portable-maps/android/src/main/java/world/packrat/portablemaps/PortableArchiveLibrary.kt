package world.packrat.portablemaps

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.StatFs
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.URL
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.MessageDigest
import java.util.UUID
import javax.net.ssl.HttpsURLConnection
import kotlin.math.PI
import kotlin.math.atan
import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.log2
import kotlin.math.tan

internal data class MapEntry(
  val id: String,
  val name: String,
  val bytes: Long,
  val attribution: String,
  val archive: File,
) {
  fun summary() = mapOf("id" to id, "name" to name, "bytes" to bytes)
}

internal data class CatalogRegion(
  val id: String,
  val name: String,
  val url: URL,
  val integrity: ArchiveIntegrity,
) {
  fun summary() = mapOf("id" to id, "name" to name, "archiveId" to integrity.digest, "bytes" to integrity.bytes)
}

internal data class ArchiveIntegrity(val bytes: Long, val digest: String, val attribution: String) {
  companion object {
    private const val MAX_SAFE_BYTES = 9_007_199_254_740_991L

    fun read(json: JSONObject, attribution: String): ArchiveIntegrity {
      val size = json.get("bytes") as? Number
      val digest = json.get("sha256") as? String
      val bytes = size?.toLong() ?: 0L
      require(size?.toDouble() == bytes.toDouble() && bytes in 127..MAX_SAFE_BYTES &&
        digest != null && DIGEST.matches(digest)) { "Invalid archive integrity record" }
      return ArchiveIntegrity(bytes, digest, attribution)
    }
  }
}

private val DIGEST = Regex("[a-f0-9]{64}")
private const val ARCHIVE = "map.pmtiles"
private const val METADATA = "entry.json"
private const val MAX_JSON_BYTES = 8 * 1024 * 1024
private const val STAGE_PREFIX = ".stage-"
private const val DELETE_PREFIX = ".delete-"

internal class PortableArchiveLibrary(private val context: Context) {
  private val root = File(context.noBackupFilesDir, "portable-maps")
  private val resolver = context.contentResolver

  fun list(): List<Map<String, Any>> = synchronized(storageLock) {
    ensureRoot()
    root.listFiles().orEmpty()
      .filter { DIGEST.matches(it.name) }
      .mapNotNull { runCatching { entry(it.name) }.getOrNull() }
      .sortedBy { it.name }
      .map { it.summary() }
  }

  fun entry(id: String): MapEntry {
    require(DIGEST.matches(id)) { "Invalid archive ID" }
    val dir = File(root, id)
    val archive = File(dir, ARCHIVE)
    val meta = JSONObject(File(dir, METADATA).readText())
    val bytes = meta.getLong("bytes")
    check(archive.isFile && archive.length() == bytes) { "Offline map is not installed" }
    return MapEntry(id, meta.getString("name"), bytes, meta.getString("attribution"), archive)
  }

  fun catalog(uri: String): List<CatalogRegion> {
    val json = readJson(uri)
    require(json.getInt("schemaVersion") == 1) { "Unsupported map catalog version" }
    val regions = json.getJSONArray("regions")
    val ids = HashSet<String>()
    return (0 until regions.length()).map { index ->
      val region = regions.getJSONObject(index)
      val id = region.getString("id")
      require(id.isNotBlank() && ids.add(id)) { "Invalid or duplicate region ID" }
      val archive = region.getJSONObject("archive")
      val url = URL(archive.getString("url"))
      require(url.protocol == "https" && url.host.isNotBlank() && url.userInfo == null) {
        "Maps require a public HTTPS archive URL"
      }
      CatalogRegion(id, region.getString("name"), url, ArchiveIntegrity.read(archive, archive.getString("attribution")))
    }
  }

  fun importArchive(input: PortableMapImport) {
    val record = readJson(input.integrityUri)
    val integrity = record.optJSONObject("integrity") ?: record
    require(integrity.getString("format") == "pmtiles-v3") { "Unsupported map archive format" }
    val attribution = record.optString("attribution", "© OpenStreetMap contributors · ESA WorldCover (CC BY 4.0)")
    install(input.name, ArchiveIntegrity.read(integrity, attribution)) { openDocument(input.archiveUri) }
  }

  fun downloadCatalog(regions: List<CatalogRegion>, allowCellular: Boolean) = synchronized(storageLock) {
    ensureRoot()
    val pending = regions.distinctBy { it.integrity.digest }
      .filterNot { runCatching { entry(it.integrity.digest) }.isSuccess }
    var available = StatFs(root.path).availableBytes
    for (region in pending) {
      check(region.integrity.bytes <= available) { "Not enough storage for this catalog" }
      available -= region.integrity.bytes
    }
    for (region in pending) download(region, allowCellular)
  }

  fun download(region: CatalogRegion, allowCellular: Boolean) {
    if (runCatching { entry(region.integrity.digest) }.isSuccess) return
    val manager = context.getSystemService(ConnectivityManager::class.java)
    val network = manager?.activeNetwork ?: throw IOException("Connect to a network to download this map")
    val capabilities = manager.getNetworkCapabilities(network)
    require(capabilities != null && (
      allowCellular ||
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) ||
        capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET)
    )) { "Connect to Wi-Fi or enable cellular downloads" }

    val connection = network.openConnection(region.url) as HttpsURLConnection
    connection.instanceFollowRedirects = false
    connection.connectTimeout = 15_000
    connection.readTimeout = 30_000
    try {
      install(region.name, region.integrity) {
        check(connection.responseCode == HttpsURLConnection.HTTP_OK) { "Archive server did not return a map" }
        connection.inputStream
      }
    } finally {
      connection.disconnect()
    }
  }

  private fun install(name: String, integrity: ArchiveIntegrity, input: () -> InputStream) = synchronized(storageLock) {
    ensureRoot()
    val destination = File(root, integrity.digest)
    if (runCatching { entry(integrity.digest) }.isSuccess) return@synchronized
    check(StatFs(root.path).availableBytes >= integrity.bytes) { "Not enough storage for this map" }

    val staging = File(root, STAGE_PREFIX + UUID.randomUUID())
    check(staging.mkdir()) { "Could not stage offline map" }
    try {
      val archive = File(staging, ARCHIVE)
      input().use { source -> verifyAndCopy(source, archive, integrity) }
      readVectorHeader(archive)
      val meta = JSONObject()
        .put("name", name.trim().take(160).ifBlank { "Offline map" })
        .put("bytes", integrity.bytes)
        .put("attribution", integrity.attribution.take(1000))
      FileOutputStream(File(staging, METADATA)).use {
        it.write(meta.toString().toByteArray(Charsets.UTF_8))
        it.fd.sync()
      }
      val displaced = File(root, DELETE_PREFIX + UUID.randomUUID())
      if (destination.exists()) {
        check(destination.renameTo(displaced)) { "Could not quarantine damaged map" }
      }
      if (!staging.renameTo(destination)) {
        if (displaced.exists()) displaced.renameTo(destination)
        throw IOException("Could not activate offline map")
      }
      displaced.deleteRecursively()
    } finally {
      staging.deleteRecursively()
    }
  }

  fun remove(id: String) = synchronized(storageLock) {
    val archive = entry(id)
    val trash = File(root, DELETE_PREFIX + UUID.randomUUID())
    check(archive.archive.parentFile?.renameTo(trash) == true) { "Could not remove offline map" }
    trash.deleteRecursively()
    Unit
  }

  private fun ensureRoot() {
    check(root.isDirectory || root.mkdirs()) { "Could not open offline map storage" }
    for (file in root.listFiles().orEmpty()) {
      if (file.name.startsWith(STAGE_PREFIX) || file.name.startsWith(DELETE_PREFIX)) file.deleteRecursively()
    }
  }

  private fun verifyAndCopy(source: InputStream, output: File, integrity: ArchiveIntegrity) {
    val digest = MessageDigest.getInstance("SHA-256")
    var size = 0L
    FileOutputStream(output).use { target ->
      val buffer = ByteArray(64 * 1024)
      while (true) {
        val count = source.read(buffer)
        if (count == -1) break
        size += count
        check(size <= integrity.bytes) { "Map is larger than its integrity record" }
        digest.update(buffer, 0, count)
        target.write(buffer, 0, count)
      }
      check(size == integrity.bytes) { "Map size does not match its integrity record" }
      check(digest.digest().joinToString("") { "%02x".format(it) } == integrity.digest) { "Map checksum does not match" }
      target.fd.sync()
    }
  }

  private fun openDocument(value: String): InputStream {
    val uri = Uri.parse(value)
    require(uri.scheme == "content" || uri.scheme == "file") { "Select a local file" }
    return resolver.openInputStream(uri) ?: throw IOException("Could not open file")
  }

  private fun readJson(uri: String): JSONObject = openDocument(uri).use {
    val output = ByteArrayOutputStream()
    val buffer = ByteArray(8 * 1024)
    while (true) {
      val count = it.read(buffer)
      if (count == -1) break
      require(output.size() + count <= MAX_JSON_BYTES) { "Map catalog or integrity record is too large" }
      output.write(buffer, 0, count)
    }
    JSONObject(output.toByteArray().toString(Charsets.UTF_8))
  }

  companion object {
    private val storageLock = Any()
  }
}

internal data class MapCenter(val latitude: Double, val longitude: Double, val zoom: Double)

internal fun readVectorHeader(file: File): MapCenter {
  val length = file.length()
  val bytes = ByteArray(127)
  DataInputStream(FileInputStream(file)).use { it.readFully(bytes) }
  check(bytes.copyOfRange(0, 7).contentEquals("PMTiles".toByteArray()) &&
    bytes[7].toInt() == 3 && bytes[99].toInt() == 1) { "Expected a PMTiles v3 vector map" }
  val header = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
  for (offset in intArrayOf(8, 24, 40, 56)) {
    val start = header.getLong(offset)
    val size = header.getLong(offset + 8)
    check(size >= 0 && start in 0..length && size <= length - start &&
      (size == 0L || start >= 127L)) { "Map archive section is outside the file" }
  }
  check(header.getLong(16) in 1..(16_384L - header.getLong(8)) &&
    header.getLong(32) > 0L && header.getLong(64) > 0L) {
    "Map archive is missing tile data"
  }
  val latitude = header.getInt(123) / 1e7
  val longitude = header.getInt(119) / 1e7
  val zoom = bytes[118].toInt()
  val minZoom = bytes[100].toInt()
  val maxZoom = bytes[101].toInt()
  check(latitude in -85.051..85.051 && longitude in -180.0..180.0 &&
    minZoom in 0..24 && maxZoom in minZoom..24 && zoom in 0..24) {
    "Map archive has an invalid center or zoom range"
  }
  if (zoom == 0) {
    val west = header.getInt(102) / 1e7
    val south = header.getInt(106) / 1e7
    val east = header.getInt(110) / 1e7
    val north = header.getInt(114) / 1e7
    if (west in -180.0..180.0 && east in west..180.0 && east > west &&
      south in -85.051..85.051 && north in south..85.051 && north > south) {
      val southY = mercatorY(south)
      val northY = mercatorY(north)
      val span = maxOf((east - west) / 360, northY - southY)
      val middleLatitude = (2 * atan(exp(PI * (southY + northY))) - PI / 2) * 180 / PI
      val initialZoom = floor(log2(0.6 / span)).coerceIn(minZoom.toDouble(), maxZoom.toDouble())
      return MapCenter(middleLatitude, (west + east) / 2, initialZoom)
    }
  }
  return MapCenter(latitude, longitude, zoom.coerceIn(minZoom, maxZoom).toDouble())
}

private fun mercatorY(latitude: Double): Double =
  ln(tan(PI / 4 + latitude * PI / 360)) / (2 * PI)
