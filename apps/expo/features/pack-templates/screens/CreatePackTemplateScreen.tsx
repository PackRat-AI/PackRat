import { useTopAppBarScroll } from '@packrat/ui/src/app-bar';
import { ScrollView } from 'react-native';
import { PackTemplateForm } from '../components/PackTemplateForm';

export function CreateTemplatePackScreen() {
  const appBarScroll = useTopAppBarScroll();
  return (
    <ScrollView {...appBarScroll} className="w-full bg-background">
      <PackTemplateForm />
    </ScrollView>
  );
}
