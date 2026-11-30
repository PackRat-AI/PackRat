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
    val entry = runCatching { PortableArchiveLibrary(this).entry(intent.getStringExtra(ARCHIVE_ID).orEmpty()) }
      .getOrElse {
        renderFailure()
        return
      }
    val center = runCatching { readVectorHeader(entry.archive) }.getOrElse {
      renderFailure()
      return
    }
    val style = runCatching { buildStyle(entry) }.getOrElse {
      renderFailure()
      return
    }

    title = entry.name
    MapLibre.getInstance(this)
    val map = MapView(this)
    mapView = map
    val scene = FrameLayout(this)
    scene.addView(map, FrameLayout.LayoutParams(-1, -1))

    val source = TextView(this).apply {
      text = entry.attribution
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
          .target(LatLng(center.latitude, center.longitude))
          .zoom(center.zoom)
          .build()
      }
      controller.setStyle(Style.Builder().fromJson(style))
    }
  }

  private fun buildStyle(entry: MapEntry): String {
    val style = assets.open("packrat-portable-map.json").bufferedReader().use { JSONObject(it.readText()) }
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
