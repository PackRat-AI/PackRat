import { requireOptionalNativeModule } from 'expo-modules-core';

export interface PortableArchive {
  id: string;
  name: string;
  bytes: number;
}

export interface PortableCatalogRegion {
  id: string;
  archiveId: string;
  name: string;
  bytes: number;
}

export interface PortableLiveTileSource {
  name: string;
  url: string;
  kind: 'xyz' | 'tms' | 'vector';
  attribution: string;
  center: string;
  zoom: string;
  minZoom: string;
  maxZoom: string;
}

interface PortableMapsNativeModule {
  readLiveTileSource?(): Promise<PortableLiveTileSource | null>;
  removeLiveTileSource?(): Promise<void>;
  openLiveTileSource?(input: PortableLiveTileSource): Promise<void>;
  list(): Promise<PortableArchive[]>;
  readCatalog(uri: string): Promise<PortableCatalogRegion[]>;
  installFromCatalog(regionId: string, allowCellular: boolean): Promise<void>;
  installCatalog(allowCellular: boolean): Promise<void>;
  importArchive(input: { archiveUri: string; integrityUri: string; name: string }): Promise<void>;
  open(id: string): Promise<void>;
  remove(id: string): Promise<void>;
}

export const PortableMaps = requireOptionalNativeModule<PortableMapsNativeModule>('PortableMaps');
