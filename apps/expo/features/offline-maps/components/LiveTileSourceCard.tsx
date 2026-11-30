import { Button } from '@packrat/ui/src/button';
import { SegmentedControl } from '@packrat/ui/src/segmented-control';
import { Text } from '@packrat/ui/src/text';
import { TextInput } from 'expo-app/components/TextInput';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { type PortableLiveTileSource, PortableMaps } from 'expo-app/modules/portable-maps';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

const kinds = ['xyz', 'tms', 'vector'] satisfies PortableLiveTileSource['kind'][];
const defaults: PortableLiveTileSource = {
  name: '',
  url: '',
  kind: 'xyz',
  attribution: '',
  center: '',
  zoom: '',
  minZoom: '',
  maxZoom: '',
};

export function LiveTileSourceCard() {
  const { t } = useTranslation();
  const [source, setSource] = useState(defaults);
  const [status, setStatus] = useState<'loading' | 'idle' | 'working' | 'error'>('loading');
  const [saved, setSaved] = useState(false);
  const maps = PortableMaps;

  useEffect(() => {
    if (!maps?.readLiveTileSource) return;
    let active = true;
    void maps
      .readLiveTileSource()
      .then((stored) => {
        if (!active) return;
        if (stored) {
          setSource(stored);
          setSaved(true);
        }
        setStatus('idle');
      })
      .catch(() => {
        if (active) setStatus('error');
      });
    return () => {
      active = false;
    };
  }, [maps]);

  // Older native builds may receive the JS update before they contain this module method.
  if (!maps?.openLiveTileSource || !maps.readLiveTileSource || !maps.removeLiveTileSource)
    return null;

  const busy = status === 'loading' || status === 'working';

  function update({ field, value }: { field: keyof PortableLiveTileSource; value: string }) {
    setStatus('idle');
    setSource((current) => ({ ...current, [field]: value }));
  }

  async function open() {
    if (!maps?.openLiveTileSource) return;
    setStatus('working');
    try {
      await maps.openLiveTileSource(source);
      setSaved(true);
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  async function clear() {
    if (!maps?.removeLiveTileSource) return;
    setStatus('working');
    try {
      await maps.removeLiveTileSource();
      setSource(defaults);
      setSaved(false);
      setStatus('idle');
    } catch {
      setStatus('error');
    }
  }

  const fields = [
    { key: 'name', label: t('offlineMaps.portableLiveName'), max: 100 },
    { key: 'url', label: t('offlineMaps.portableLiveURL'), max: 4096 },
    { key: 'attribution', label: t('offlineMaps.portableLiveAttribution'), max: 1000 },
    { key: 'center', label: t('offlineMaps.portableLiveCenter'), max: 100 },
    { key: 'zoom', label: t('offlineMaps.portableLiveZoom'), max: 10 },
    { key: 'minZoom', label: t('offlineMaps.portableLiveMinZoom'), max: 2 },
    { key: 'maxZoom', label: t('offlineMaps.portableLiveMaxZoom'), max: 2 },
  ] as const;

  return (
    <View className="gap-2 rounded-xl border border-border bg-card p-4">
      <Text variant="subhead">{t('offlineMaps.portableLiveTitle')}</Text>
      <Text variant="footnote" className="text-muted-foreground" wrap>
        {t('offlineMaps.portableLiveDescription')}
      </Text>
      <SegmentedControl
        values={['XYZ', 'TMS', 'TileJSON']}
        selectedIndex={kinds.indexOf(source.kind)}
        enabled={!busy}
        onIndexChange={(index) => {
          const kind = kinds.at(index);
          if (kind) update({ field: 'kind', value: kind });
        }}
      />
      {fields
        .filter(({ key }) => source.kind !== 'vector' || (key !== 'minZoom' && key !== 'maxZoom'))
        .map((field) => (
          <View key={field.key} className="gap-1">
            <Text variant="footnote">{field.label}</Text>
            <TextInput
              value={source[field.key]}
              onChangeText={(value) => update({ field: field.key, value })}
              accessibilityLabel={field.label}
              editable={!busy}
              maxLength={field.max}
              keyboardType={field.key === 'url' ? 'url' : 'default'}
              autoCapitalize={field.key === 'url' ? 'none' : 'sentences'}
              autoCorrect={field.key === 'name' || field.key === 'attribution'}
              className="rounded-lg border border-border px-3 py-2 text-foreground"
            />
            {field.key === 'url' ? (
              <Text variant="footnote" className="text-muted-foreground" wrap>
                {t(
                  source.kind === 'vector'
                    ? 'offlineMaps.portableLiveVectorHint'
                    : 'offlineMaps.portableLiveRasterHint',
                )}
              </Text>
            ) : null}
          </View>
        ))}
      {status === 'error' ? (
        <Text variant="footnote" className="text-destructive" accessibilityRole="alert" wrap>
          {t('offlineMaps.portableLiveError')}
        </Text>
      ) : null}
      <Button
        variant="outlined"
        disabled={busy || !source.name.trim() || !source.url.trim()}
        onPress={() => void open()}
      >
        <Text>{t('offlineMaps.portableLiveOpen')}</Text>
      </Button>
      {saved ? (
        <Button variant="plain" disabled={busy} onPress={() => void clear()}>
          <Text>{t('offlineMaps.portableLiveClear')}</Text>
        </Button>
      ) : null}
    </View>
  );
}
