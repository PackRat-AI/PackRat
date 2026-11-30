import { Alert, type AlertMethods } from '@packrat/ui/src/alert';
import { Button } from '@packrat/ui/src/button';
import { Text } from '@packrat/ui/src/text';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import {
  type PortableArchive,
  type PortableCatalogRegion,
  PortableMaps,
} from 'expo-app/modules/portable-maps';
import * as DocumentPicker from 'expo-document-picker';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { formatBytes } from '../utils/offlineArea';

const PAGE_SIZE = 20;

async function pickFile() {
  const result = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: false });
  return result.canceled ? undefined : result.assets[0];
}

export function PortableMapLibrary({ allowCellular }: { allowCellular: boolean }) {
  const { t } = useTranslation();
  const alert = useRef<AlertMethods>(null);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [installed, setInstalled] = useState<PortableArchive[]>([]);
  const [catalog, setCatalog] = useState<PortableCatalogRegion[]>();
  const [pageSize, setPageSize] = useState(PAGE_SIZE);

  useEffect(() => {
    if (!PortableMaps) return;
    let active = true;
    void PortableMaps.list()
      .then((entries) => {
        if (active) setInstalled(entries);
      })
      .catch(() => {
        if (active)
          alert.current?.alert({
            title: t('offlineMaps.portableError'),
            buttons: [{ text: t('common.ok') }],
          });
      });
    return () => {
      active = false;
    };
  }, [t]);

  if (!PortableMaps) return null;
  const maps = PortableMaps;

  async function run(operation: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await operation();
    } catch {
      alert.current?.alert({
        title: t('offlineMaps.portableError'),
        message: t('offlineMaps.portableErrorHint'),
        buttons: [{ text: t('common.ok') }],
      });
    } finally {
      await maps
        .list()
        .then(setInstalled)
        .catch(() => undefined);
      inFlight.current = false;
      setBusy(false);
    }
  }

  function confirmDownload(region: PortableCatalogRegion) {
    alert.current?.alert({
      title: t('offlineMaps.portableDownloadTitle', { name: region.name }),
      message: t('offlineMaps.portableDownloadSize', { size: formatBytes(region.bytes) }),
      buttons: [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('offlineMaps.portableDownload'),
          onPress: () => void run(() => maps.installFromCatalog(region.id, allowCellular)),
        },
      ],
    });
  }

  const pendingArchives = new Map(catalog?.map((region) => [region.archiveId, region.bytes]));
  for (const entry of installed) pendingArchives.delete(entry.id);
  const pendingSize = Array.from(pendingArchives.values()).reduce((sum, bytes) => sum + bytes, 0);

  function confirmAll() {
    alert.current?.alert({
      title: t('offlineMaps.portableDownloadAllTitle', { count: pendingArchives.size }),
      message: t('offlineMaps.portableDownloadSize', { size: formatBytes(pendingSize) }),
      buttons: [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('offlineMaps.portableDownload'),
          onPress: () => void run(() => maps.installCatalog(allowCellular)),
        },
      ],
    });
  }

  return (
    <View className="gap-2">
      <Text variant="subhead">{t('offlineMaps.portableTitle')}</Text>
      <View className="gap-2 rounded-xl border border-border bg-card p-4">
        <Text variant="footnote" className="text-muted-foreground" wrap>
          {t('offlineMaps.portableDescription')}
        </Text>
        <Button
          variant="outlined"
          disabled={busy}
          onPress={() =>
            void run(async () => {
              const file = await pickFile();
              if (!file) return;
              setCatalog(await maps.readCatalog(file.uri));
              setPageSize(PAGE_SIZE);
            })
          }
        >
          <Text>{t('offlineMaps.portableCatalog')}</Text>
        </Button>
        <Button
          variant="outlined"
          disabled={busy}
          onPress={() =>
            void run(async () => {
              const file = await pickFile();
              if (!file) return;
              alert.current?.alert({
                title: t('offlineMaps.portableChecksumTitle'),
                message: t('offlineMaps.portableChecksumDescription'),
                buttons: [
                  { text: t('common.cancel'), style: 'cancel' },
                  {
                    text: t('offlineMaps.portableSelectChecksum'),
                    onPress: () =>
                      void run(async () => {
                        const record = await pickFile();
                        if (!record) return;
                        await maps.importArchive({
                          archiveUri: file.uri,
                          integrityUri: record.uri,
                          name: file.name,
                        });
                      }),
                  },
                ],
              });
            })
          }
        >
          <Text>{t('offlineMaps.portableImport')}</Text>
        </Button>
        {busy ? <Text variant="footnote">{t('offlineMaps.portableWorking')}</Text> : null}
        {installed.map((entry) => (
          <View key={entry.id} className="gap-1 border-t border-border pt-2">
            <Text variant="body" className="font-semibold" wrap>
              {entry.name}
            </Text>
            <Text variant="footnote" className="text-muted-foreground">
              {formatBytes(entry.bytes)}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              <Button
                variant="plain"
                disabled={busy}
                onPress={() => void run(() => maps.open(entry.id))}
              >
                <Text>{t('offlineMaps.portableOpen')}</Text>
              </Button>
              <Button
                variant="plain"
                disabled={busy}
                onPress={() =>
                  alert.current?.alert({
                    title: t('offlineMaps.portableRemoveTitle', { name: entry.name }),
                    buttons: [
                      { text: t('common.cancel'), style: 'cancel' },
                      {
                        text: t('offlineMaps.delete'),
                        style: 'destructive',
                        onPress: () => void run(() => maps.remove(entry.id)),
                      },
                    ],
                  })
                }
              >
                <Text className="text-destructive">{t('offlineMaps.delete')}</Text>
              </Button>
            </View>
          </View>
        ))}
        {catalog ? (
          <View className="gap-2 border-t border-border pt-2">
            <Text variant="subhead">{t('offlineMaps.portableAvailable')}</Text>
            {pendingArchives.size > 1 ? (
              <Button variant="outlined" disabled={busy} onPress={confirmAll}>
                <Text>{t('offlineMaps.portableDownloadAll')}</Text>
              </Button>
            ) : null}
            {catalog.length === 0 ? (
              <Text variant="footnote">{t('offlineMaps.portableEmptyCatalog')}</Text>
            ) : null}
            {catalog.slice(0, pageSize).map((region) => (
              <Button
                key={region.id}
                variant="plain"
                disabled={busy || !pendingArchives.has(region.archiveId)}
                onPress={() => confirmDownload(region)}
              >
                <Text wrap>
                  {t('offlineMaps.portableCatalogRow', {
                    name: region.name,
                    size: formatBytes(region.bytes),
                  })}
                </Text>
              </Button>
            ))}
            {catalog.length > pageSize ? (
              <Button variant="plain" onPress={() => setPageSize(pageSize + PAGE_SIZE)}>
                <Text>{t('offlineMaps.portableShowMore')}</Text>
              </Button>
            ) : null}
          </View>
        ) : null}
      </View>
      <Alert title="" buttons={[]} ref={alert} />
    </View>
  );
}
