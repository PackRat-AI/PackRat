package world.packrat.portablemaps

import android.content.Context
import android.content.Intent
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PortableMapImport : Record {
  @Field val archiveUri: String = ""
  @Field val integrityUri: String = ""
  @Field val name: String = ""
}

class PortableLiveTileSource : Record {
  @Field val name: String = ""
  @Field val url: String = ""
  @Field val kind: String = "xyz"
  @Field val attribution: String = ""
  @Field val center: String = ""
  @Field val zoom: String = ""
  @Field val minZoom: String = ""
  @Field val maxZoom: String = ""

  internal fun source(): LiveTileSource = LiveTileSource.parse(mapOf(
    "name" to name, "url" to url, "kind" to kind, "attribution" to attribution,
    "center" to center, "zoom" to zoom, "minZoom" to minZoom, "maxZoom" to maxZoom,
  ))
}

class PortableMapsModule : Module() {
  private var selectedCatalog: List<CatalogRegion> = emptyList()
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val liveTilePreferences
    get() = context.getSharedPreferences("portable-live-tile-source", Context.MODE_PRIVATE)

  override fun definition() = ModuleDefinition {
    Name("PortableMaps")

    AsyncFunction("readLiveTileSource") {
      liveTilePreferences.getString("source", null)?.let { runCatching { LiveTileSource.decode(it).record() }.getOrNull() }
    }
    AsyncFunction("removeLiveTileSource") {
      liveTilePreferences.edit().remove("source").apply()
    }
    AsyncFunction("openLiveTileSource") { input: PortableLiveTileSource ->
      val source = input.source()
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      val encoded = source.encode()
      liveTilePreferences.edit().putString("source", encoded).apply()
      activity.startActivity(Intent(activity, PortableMapActivity::class.java).apply {
        putExtra(LiveTileSource.EXTRA, encoded)
      })
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("list") { PortableArchiveLibrary(context).list() }
    AsyncFunction("readCatalog") { uri: String ->
      val regions = PortableArchiveLibrary(context).catalog(uri)
      selectedCatalog = regions
      regions.map { it.summary() }
    }
    AsyncFunction("importArchive") { input: PortableMapImport ->
      PortableArchiveLibrary(context).importArchive(input)
    }
    AsyncFunction("installFromCatalog") { regionId: String, allowCellular: Boolean ->
      val region = selectedCatalog.firstOrNull { it.id == regionId }
        ?: throw IllegalArgumentException("Region is absent from the selected catalog")
      PortableArchiveLibrary(context).download(region, allowCellular)
    }
    AsyncFunction("installCatalog") { allowCellular: Boolean ->
      PortableArchiveLibrary(context).downloadCatalog(selectedCatalog, allowCellular)
    }
    AsyncFunction("remove") { id: String ->
      PortableArchiveLibrary(context).remove(id)
    }
    AsyncFunction("open") { id: String ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      val archive = PortableArchiveLibrary(context).entry(id)
      activity.startActivity(Intent(activity, PortableMapActivity::class.java).apply {
        putExtra(PortableMapActivity.ARCHIVE_ID, archive.id)
      })
    }.runOnQueue(Queues.MAIN)
  }
}
