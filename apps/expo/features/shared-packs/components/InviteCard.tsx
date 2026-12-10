import { Button } from '@packrat/ui/src/button';
import { Text } from '@packrat/ui/src/text';
import { ListCard } from 'expo-app/components/md3';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import { View } from 'react-native';
import type { MyPackInvite } from '../types';
import { PersonAvatar } from './PersonAvatar';

/** An invite addressed to me: who sent it, to which pack, the role, and Decline / Accept. */
export function InviteCard({
  invite,
  busy,
  onAccept,
  onDecline,
}: {
  invite: MyPackInvite;
  busy: boolean;
  onAccept: (invite: MyPackInvite) => void;
  onDecline: (invite: MyPackInvite) => void;
}) {
  const { t } = useTranslation();
  const role = t(`sharedPacks.roles.${invite.role}`);
  return (
    <ListCard testID={testIds.sharedPacks.invite(invite.id)}>
      <View className="flex-row gap-4">
        <PersonAvatar name={invite.invitedBy.name} avatarUrl={invite.invitedBy.avatarUrl} />
        <View className="flex-1 gap-1">
          <Text variant="body" className="font-medium">
            {t('sharedPacks.inviteFrom', { name: invite.invitedBy.name, pack: invite.pack.name })}
          </Text>
          <Text variant="subhead" className="text-muted-foreground">
            {`${role} · ${t('sharedPacks.itemCount', { count: invite.pack.itemCount })}`}
          </Text>
        </View>
      </View>
      <View className="mt-3 flex-row justify-end gap-2">
        <Button
          variant="text"
          disabled={busy}
          onPress={() => onDecline(invite)}
          testID={testIds.sharedPacks.declineInviteBtn(invite.id)}
        >
          <Text>{t('sharedPacks.decline')}</Text>
        </Button>
        <Button
          variant="filled"
          disabled={busy}
          onPress={() => onAccept(invite)}
          testID={testIds.sharedPacks.acceptInviteBtn(invite.id)}
        >
          <Text>{t('sharedPacks.accept')}</Text>
        </Button>
      </View>
    </ListCard>
  );
}
