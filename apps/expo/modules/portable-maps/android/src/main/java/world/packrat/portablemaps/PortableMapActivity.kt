package world.packrat.portablemaps

import android.app.Activity
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.widget.FrameLayout
import android.widget.TextView
import org.json.JSONObject
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapView
import org.maplibre.android.maps.Style

internal class PortableMapActivity : Activity() {
  private var mapView: MapView? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val display = runCatching { readDisplay() }.getOrElse {
      renderFailure()
      return
    }

    title = display.name
    MapLibre.getInstance(this)
    val map = MapView(this)
    mapView = map
    val scene = FrameLayout(this)
    scene.addView(map, FrameLayout.LayoutParams(-1, -1))

    val source = TextView(this).apply {
      text = display.attribution
      setTextColor(Color.BLACK)
      setBackgroundColor(Color.WHITE)
    }
    val sourceLayout = FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM or Gravity.END)
    scene.addView(source, sourceLayout)
    scene.setOnApplyWindowInsetsListener { _, insets ->
      sourceLayout.bottomMargin = insets.systemWindowInsetBottom
      sourceLayout.rightMargin = insets.systemWindowInsetRight
      source.layoutParams = sourceLayout
      insets
    }

    setContentView(scene)
    map.onCreate(savedInstanceState)
    map.addOnDidFailLoadingMapListener { source.setText(R.string.packrat_portable_map_load_failed) }
    map.getMapAsync { controller ->
      if (savedInstanceState == null) {
        controller.cameraPosition = CameraPosition.Builder()
          .target(LatLng(display.camera.latitude, display.camera.longitude))
          .zoom(display.camera.zoom)
          .build()
      }
      controller.setStyle(Style.Builder().fromJson(display.style))
    }
  }

  private data class Display(val name: String, val attribution: String, val camera: MapCenter, val style: String)

  private fun readDisplay(): Display {
    intent.getStringExtra(LiveTileSource.EXTRA)?.let { encoded ->
      val source = LiveTileSource.decode(encoded)
      return Display(source.name, source.attribution, source.camera, source.style(::vectorStyle))
    }
    val entry = PortableArchiveLibrary(this).entry(intent.getStringExtra(ARCHIVE_ID).orEmpty())
    return Display(entry.name, entry.attribution, readVectorHeader(entry.archive), buildStyle(entry))
  }

  private fun vectorStyle(): JSONObject =
    assets.open("packrat-portable-map.json").bufferedReader().use { JSONObject(it.readText()) }

  private fun buildStyle(entry: MapEntry): String {
    val style = vectorStyle()
    val source = style.getJSONObject("sources").getJSONObject("basemap")
    source.put("url", "pmtiles://" + Uri.fromFile(entry.archive))
    // The plain-text view displays the catalog attribution without interpreting markup.
    source.remove("attribution")
    return style.toString()
  }

  private fun renderFailure() {
    setContentView(TextView(this).apply {
      gravity = Gravity.CENTER
      setText(R.string.packrat_portable_map_load_failed)
    })
  }

  override fun onStart() { super.onStart(); mapView?.onStart() }
  override fun onResume() { super.onResume(); mapView?.onResume() }
  override fun onPause() { mapView?.onPause(); super.onPause() }
  override fun onStop() { mapView?.onStop(); super.onStop() }
  override fun onDestroy() { mapView?.onDestroy(); super.onDestroy() }
  override fun onLowMemory() { super.onLowMemory(); mapView?.onLowMemory() }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    mapView?.onSaveInstanceState(outState)
  }

  companion object {
    const val ARCHIVE_ID = "world.packrat.portablemaps.archiveId"
  }
}
