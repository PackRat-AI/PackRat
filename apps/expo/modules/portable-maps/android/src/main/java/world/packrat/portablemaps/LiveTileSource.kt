package world.packrat.portablemaps

import java.net.URI
import org.json.JSONArray
import org.json.JSONObject

internal class LiveTileSource private constructor(
  private val fields: Map<String, String>,
  val camera: MapCenter,
  private val minZoom: Int,
  private val maxZoom: Int,
) {
  val name get() = fields.getValue("name")
  val attribution get() = fields.getValue("attribution")

  fun record(): Map<String, String> = fields

  fun encode(): String = JSONObject(fields).toString()

  fun style(vectorStyle: () -> JSONObject): String {
    val kind = fields.getValue("kind")
    val url = fields.getValue("url")
    if (kind == "vector") {
      val style = vectorStyle()
      val source = style.getJSONObject("sources").getJSONObject("basemap")
      source.put("url", url)
      source.remove("attribution")
      return style.toString()
    }

    val source = JSONObject()
      .put("type", "raster")
      .put("tiles", JSONArray(listOf(url)))
      .put("scheme", kind)
      .put("tileSize", 256)
      .put("minzoom", minZoom)
      .put("maxzoom", maxZoom)
    val layer = JSONObject()
      .put("id", "live-tiles")
      .put("type", "raster")
      .put("source", "live")
    return JSONObject()
      .put("version", 8)
      .put("sources", JSONObject().put("live", source))
      .put("layers", JSONArray(listOf(layer)))
      .toString()
  }

  companion object {
    const val EXTRA = "world.packrat.portablemaps.liveTileSource"
    private val supportedKinds = setOf("xyz", "tms", "vector")
    private val rasterTokens = listOf("{z}", "{x}", "{y}")
    private val fieldNames = listOf("name", "url", "kind", "attribution", "center", "zoom", "minZoom", "maxZoom")

    fun decode(value: String): LiveTileSource = parse(JSONObject(value).let { json ->
      fieldNames.associateWith { json.getString(it) }
    })

    fun parse(input: Map<String, String>): LiveTileSource {
      val fields = fieldNames.associateWith { input[it].orEmpty().trim() }
      val name = fields.getValue("name")
      val url = fields.getValue("url")
      val kind = fields.getValue("kind")
      require(name.isNotEmpty() && name.length <= 100 && fields.getValue("attribution").length <= 1000)
      require(url.length in 1..4096 && kind in supportedKinds)
      val isRaster = kind != "vector"
      require(if (isRaster) rasterTokens.all(url::contains) else rasterTokens.none(url::contains))
      val authority = url.substringAfter("://", "").takeWhile { it !in "/?#" }
      require(authority.isNotEmpty() && '{' !in authority && '}' !in authority)
      val candidate = rasterTokens.fold(url) { value, token -> value.replace(token, "0") }
      val parsed = URI(candidate)
      require(parsed.scheme.equals("https", ignoreCase = true) && !parsed.host.isNullOrBlank() &&
        parsed.userInfo == null && parsed.rawFragment == null && parsed.port in -1..65535 &&
        parsed.port != 0)

      val center = fields.getValue("center")
      val coordinates = if (center.isEmpty()) listOf(39.8, -98.6) else {
        val parts = center.split(",")
        require(parts.size == 2)
        parts.map { it.trim().toDouble() }
      }
      val minZoom = if (isRaster) fields.getValue("minZoom").ifEmpty { "0" }.toInt() else 0
      val maxZoom = if (isRaster) fields.getValue("maxZoom").ifEmpty { "22" }.toInt() else 22
      require(minZoom in 0..22 && maxZoom in minZoom..22)
      val zoom = fields.getValue("zoom").ifEmpty { maxOf(4, minZoom).coerceAtMost(maxZoom).toString() }.toDouble()
      require(coordinates[0] in -85.0511288..85.0511288 && coordinates[1] in -180.0..180.0 &&
        zoom in minZoom.toDouble()..maxZoom.toDouble())
      return LiveTileSource(fields, MapCenter(coordinates[0], coordinates[1], zoom), minZoom, maxZoom)
    }
  }
}
