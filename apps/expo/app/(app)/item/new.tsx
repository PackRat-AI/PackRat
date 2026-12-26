import { CreatePackItemForm } from 'expo-app/features/packs/screens/CreatePackItemForm';
import { useLocalSearchParams } from 'expo-router';

export default function NewItemScreen() {
  const { packId, remote } = useLocalSearchParams<{ packId: string; remote?: string }>();

  // TODO: We will need a pack item and a standard item creat / edit form.
  return <CreatePackItemForm packId={packId} remote={remote === '1'} />;
}
