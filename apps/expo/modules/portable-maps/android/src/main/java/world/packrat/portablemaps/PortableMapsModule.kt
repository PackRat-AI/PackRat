package world.packrat.portablemaps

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

class PortableMapsModule : Module() {
  private var selectedCatalog: List<CatalogRegion> = emptyList()
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("PortableMaps")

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
