import { BottomSheetScrollView, BottomSheetTextInput } from '@expo/ui/community/bottom-sheet';
import { showAlert } from '@packrat/ui/src/alert-host';
import { Sheet, type useSheetRef } from '@packrat/ui/src/bottom-sheet';
import { Button } from '@packrat/ui/src/button';
import { createDropdownItem, DropdownMenu } from '@packrat/ui/src/dropdown-menu';
import { ActivityIndicator } from '@packrat/ui/src/loading-indicator';
import { SegmentedControl } from '@packrat/ui/src/segmented-control';
import { Text } from '@packrat/ui/src/text';
import { Toggle } from '@packrat/ui/src/toggle';
import { Icon } from 'expo-app/components/Icon';
import { SectionHeader } from 'expo-app/components/md3';
import { useUser } from 'expo-app/features/auth/hooks/useUser';
import { useColorScheme } from 'expo-app/lib/hooks/useColorScheme';
import { useTranslation } from 'expo-app/lib/hooks/useTranslation';
import { testIds } from 'expo-app/lib/testIds';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { Pressable, Share, View } from 'react-native';
import { usePackMemberActions, usePackMembers } from '../hooks/usePackMembers';
import type {
  PackInviteLink,
  PackMemberRole,
  PackMembersResponse,
  PendingPackInvite,
  SharedPackMember,
} from '../types';
import { isEarlyAccessError, isNotMemberError, sharedPackErrorKey } from '../utils/errors';
import { normalizeInviteEmail } from '../utils/format';
import { type SharingPermissions, sharingPermissions } from '../utils/permissions';
import { PersonAvatar } from './PersonAvatar';

type SheetRef = ReturnType<typeof useSheetRef>;

const ROLES = Object.freeze(['editor', 'viewer'] as const satisfies readonly PackMemberRole[]);

/**
 * Who a pack is shared with, modelled on the Google Drive share dialog: invite by email with a
 * role, "People with access" with a role menu per person, pending invites, the invite link, and
 * the owner's settings. Everything shown follows the viewer's role.
 */
export function MembersSheet({
  sheetRef,
  packId,
  packName,
  onLeft,
}: {
  sheetRef: SheetRef;
  packId: string | null;
  packName: string;
  /** Called after I leave the pack, so the caller can close it. */
  onLeft?: () => void;
}) {
  const { colors } = useColorScheme();
  const [open, setOpen] = useState(false);

  return (
    <Sheet
      ref={sheetRef}
      snapPoints={['85%']}
      index={0}
      enablePanDownToClose
      onChange={(index: number) => setOpen(index >= 0)}
      onDismiss={() => setOpen(false)}
      backgroundStyle={{ backgroundColor: colors.card }}
    >
      <BottomSheetScrollView keyboardShouldPersistTaps="handled">
        <View testID={testIds.sharedPacks.membersSheet} className="pb-10">
          {packId ? (
            <MembersSheetBody
              packId={packId}
              packName={packName}
              active={open}
              onClose={() => sheetRef.current?.dismiss()}
              onLeft={onLeft}
            />
          ) : null}
        </View>
      </BottomSheetScrollView>
    </Sheet>
  );
}

function MembersSheetBody({
  packId,
  packName,
  active,
  onClose,
  onLeft,
}: {
  packId: string;
  packName: string;
  active: boolean;
  onClose: () => void;
  onLeft?: () => void;
}) {
  const { t } = useTranslation();
  const router = useRouter();
  const membersQuery = usePackMembers({ packId });
  const { refetch } = membersQuery;

  // Opening the sheet shows the latest people, not what was cached when the pack opened.
  useEffect(() => {
    if (active) void refetch();
  }, [active, refetch]);

  const heading = (
    <Text variant="title3" className="px-4 pb-2 pt-1 font-semibold" numberOfLines={2}>
      {t('sharedPacks.members.title', { name: packName })}
    </Text>
  );

  if (membersQuery.isPending) {
    return (
      <View>
        {heading}
        <View className="items-center py-12">
          <ActivityIndicator />
        </View>
      </View>
    );
  }

  // After leaving (or being removed) the pack reads as missing; the sheet is already closing.
  if (membersQuery.isError && isNotMemberError(membersQuery.error)) return heading;

  if (membersQuery.isError) {
    const earlyAccess = isEarlyAccessError(membersQuery.error);
    return (
      <View>
        {heading}
        <View className="items-center gap-4 px-6 py-8">
          <Text variant="body" className="text-center text-muted-foreground">
            {earlyAccess ? t('sharedPacks.earlyAccessBody') : t('sharedPacks.members.loadError')}
          </Text>
          {earlyAccess ? (
            <Button
              variant="filled"
              onPress={() => {
                onClose();
                router.push({ pathname: '/paywall', params: { featureKey: 'shared-packs' } });
              }}
            >
              <Text>{t('sharedPacks.seePro')}</Text>
            </Button>
          ) : (
            <Button variant="outlined" onPress={() => void refetch()}>
              <Icon name="refresh" size={18} />
              <Text>{t('sharedPacks.tryAgain')}</Text>
            </Button>
          )}
        </View>
      </View>
    );
  }

  return (
    <View>
      {heading}
      <MembersContent
        packId={packId}
        packName={packName}
        data={membersQuery.data}
        onLeft={() => {
          onClose();
          onLeft?.();
        }}
      />
    </View>
  );
}

function useErrorAlert() {
  const { t } = useTranslation();
  return (error: unknown) =>
    showAlert({
      title: t('sharedPacks.errors.notSavedTitle'),
      message: t(sharedPackErrorKey(error)),
    });
}

function MembersContent({
  packId,
  packName,
  data,
  onLeft,
}: {
  packId: string;
  packName: string;
  data: PackMembersResponse;
  onLeft: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const user = useUser();
  const myUserId = user?.id ?? null;
  const actions = usePackMemberActions(packId);
  const alertError = useErrorAlert();
  const permissions = sharingPermissions({
    myRole: data.myRole,
    editorsCanInvite: data.editorsCanInvite,
  });

  const confirmRemove = (member: SharedPackMember) =>
    showAlert({
      title: t('sharedPacks.members.removeConfirmTitle', { name: member.name }),
      message: t('sharedPacks.members.removeConfirmBody', { name: member.name }),
      buttons: [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('sharedPacks.members.removeAction'),
          style: 'destructive',
          onPress: () => actions.removeMember.mutate(member.userId, { onError: alertError }),
        },
      ],
    });

  const confirmLeave = () =>
    showAlert({
      title: t('sharedPacks.members.leaveConfirmTitle'),
      message: t('sharedPacks.members.leaveConfirmBody'),
      buttons: [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('sharedPacks.members.leaveAction'),
          style: 'destructive',
          onPress: () => {
            if (!myUserId) return;
            actions.leave.mutate(myUserId, { onSuccess: onLeft, onError: alertError });
          },
        },
      ],
    });

  const confirmStopSharing = () =>
    showAlert({
      title: t('sharedPacks.members.stopConfirmTitle'),
      message: t('sharedPacks.members.stopConfirmBody'),
      buttons: [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('sharedPacks.members.stopAction'),
          style: 'destructive',
          // The sheet stays open on the unshared state; the pack is still mine.
          onPress: () => actions.stopSharing.mutate(undefined, { onError: alertError }),
        },
      ],
    });

  // The switch already shows the new value; a second tap before the first saves would race it.
  const setEditorsCanInvite = (value: boolean) => {
    if (actions.setEditorsCanInvite.isPending) return;
    actions.setEditorsCanInvite.mutate(value, { onError: alertError });
  };

  const hasSharing =
    data.members.length > 0 || data.pendingInvites.length > 0 || data.inviteLink !== null;

  return (
    <View>
      {permissions.canInvite ? <InviteForm packId={packId} /> : null}

      <SectionHeader title={t('sharedPacks.members.peopleHeader')} />
      <PersonRow
        testID={testIds.sharedPacks.member(data.owner.userId)}
        name={data.owner.name}
        avatarUrl={data.owner.avatarUrl}
        isMe={data.owner.userId === myUserId}
        trailing={
          <Text variant="subhead" className="text-muted-foreground">
            {t('sharedPacks.roles.owner')}
          </Text>
        }
      />
      {data.members.map((member) => (
        <PersonRow
          key={member.userId}
          testID={testIds.sharedPacks.member(member.userId)}
          name={member.name}
          avatarUrl={member.avatarUrl}
          isMe={member.userId === myUserId}
          trailing={
            permissions.canManageMembers ? (
              <RoleMenu
                member={member}
                onChange={(role) =>
                  actions.changeRole.mutate(
                    { userId: member.userId, role },
                    { onError: alertError },
                  )
                }
                onRemove={() => confirmRemove(member)}
              />
            ) : (
              <Text variant="subhead" className="text-muted-foreground">
                {t(`sharedPacks.roles.${member.role}`)}
              </Text>
            )
          }
        />
      ))}

      {data.pendingInvites.length > 0 ? (
        <>
          <SectionHeader title={t('sharedPacks.members.pendingHeader')} />
          {data.pendingInvites.map((invite) => (
            <PendingInviteRow
              key={invite.id}
              invite={invite}
              canCancel={permissions.canManageMembers}
              onCancel={() => actions.cancelInvite.mutate(invite.id, { onError: alertError })}
            />
          ))}
        </>
      ) : null}

      {permissions.canInvite ? (
        <InviteLinkSection
          packId={packId}
          packName={packName}
          link={data.inviteLink}
          permissions={permissions}
        />
      ) : null}

      {permissions.canChangeSettings ? (
        <Pressable
          onPress={() => setEditorsCanInvite(!data.editorsCanInvite)}
          accessibilityRole="switch"
          accessibilityState={{ checked: data.editorsCanInvite }}
          android_ripple={{ color: colors.grey5 }}
          className="mt-4 min-h-14 flex-row items-center gap-4 px-4 py-2"
        >
          <Text variant="body" className="flex-1">
            {t('sharedPacks.members.editorsCanInvite')}
          </Text>
          <Toggle
            value={data.editorsCanInvite}
            onValueChange={setEditorsCanInvite}
            testID={testIds.sharedPacks.editorsCanInviteToggle}
          />
        </Pressable>
      ) : null}

      <View className="mt-6 items-start gap-2 px-2">
        {permissions.canLeave ? (
          <Button
            variant="text"
            onPress={confirmLeave}
            disabled={actions.leave.isPending}
            testID={testIds.sharedPacks.leaveBtn}
          >
            <Icon name="logout" size={18} color={colors.destructive} />
            <Text style={{ color: colors.destructive }}>{t('sharedPacks.members.leave')}</Text>
          </Button>
        ) : null}
        {permissions.canStopSharing && hasSharing ? (
          <Button
            variant="text"
            onPress={confirmStopSharing}
            disabled={actions.stopSharing.isPending}
            testID={testIds.sharedPacks.stopSharingBtn}
          >
            <Icon name="account-multiple-remove-outline" size={18} color={colors.destructive} />
            <Text style={{ color: colors.destructive }}>
              {t('sharedPacks.members.stopSharing')}
            </Text>
          </Button>
        ) : null}
      </View>
    </View>
  );
}

function InviteForm({ packId }: { packId: string }) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const actions = usePackMemberActions(packId);
  const alertError = useErrorAlert();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<PackMemberRole>('editor');
  const [showError, setShowError] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const normalized = normalizeInviteEmail(email);
  const invalid = showError && normalized === null;

  const submit = () => {
    setStatus(null);
    if (!normalized) {
      setShowError(true);
      return;
    }
    setShowError(false);
    actions.invite.mutate(
      { email: normalized, role },
      {
        onSuccess: (invite) => {
          setEmail('');
          setShowError(false);
          setStatus(
            invite.hasAccount
              ? t('sharedPacks.members.invitedWithAccount', { email: invite.email })
              : t('sharedPacks.members.invitedByEmail', { email: invite.email }),
          );
        },
        onError: alertError,
      },
    );
  };

  return (
    <View className="gap-3 px-4 pt-2">
      <Text variant="subhead" className="font-medium text-primary">
        {t('sharedPacks.members.inviteHeader')}
      </Text>
      <View
        className="rounded-md border px-3"
        style={{ borderColor: invalid ? colors.destructive : colors.grey3 }}
      >
        <BottomSheetTextInput
          value={email}
          onChangeText={(value) => {
            setEmail(value);
            setStatus(null);
          }}
          onBlur={() => setShowError(!actions.invite.isPending && email.trim().length > 0)}
          placeholder={t('sharedPacks.members.emailPlaceholder')}
          placeholderTextColor={colors.grey}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="email"
          returnKeyType="send"
          onSubmitEditing={submit}
          testID={testIds.sharedPacks.inviteEmailInput}
          style={{ minHeight: 52, fontSize: 16, color: colors.foreground }}
        />
      </View>
      {invalid ? (
        <Text variant="footnote" style={{ color: colors.destructive }}>
          {t('sharedPacks.errors.invalidEmail')}
        </Text>
      ) : null}
      <SegmentedControl
        values={ROLES.map((value) => t(`sharedPacks.roles.${value}`))}
        selectedIndex={ROLES.indexOf(role)}
        onIndexChange={(index) => setRole(ROLES[index] ?? 'editor')}
        testID={testIds.sharedPacks.inviteRoleControl}
      />
      <Text variant="footnote" className="text-muted-foreground">
        {t(`sharedPacks.roleHints.${role}`)}
      </Text>
      <View className="flex-row items-center justify-end gap-3">
        {status ? (
          <Text
            variant="footnote"
            className="flex-1 text-muted-foreground"
            testID={testIds.sharedPacks.inviteStatus}
          >
            {status}
          </Text>
        ) : null}
        <Button
          variant="filled"
          onPress={submit}
          disabled={email.trim().length === 0 || actions.invite.isPending}
          testID={testIds.sharedPacks.inviteSubmitBtn}
        >
          {actions.invite.isPending ? (
            <ActivityIndicator size="small" color={colors.primaryForeground} />
          ) : (
            <Icon name="send-outline" size={18} />
          )}
          <Text>
            {actions.invite.isPending
              ? t('sharedPacks.members.sending')
              : t('sharedPacks.members.invite')}
          </Text>
        </Button>
      </View>
    </View>
  );
}

function PersonRow({
  name,
  avatarUrl,
  isMe,
  trailing,
  testID,
}: {
  name: string;
  avatarUrl: string | null;
  isMe: boolean;
  trailing: ReactNode;
  testID: string;
}) {
  const { t } = useTranslation();
  return (
    <View testID={testID} className="min-h-14 flex-row items-center gap-4 px-4 py-2">
      <PersonAvatar name={name} avatarUrl={avatarUrl} />
      <Text variant="body" className="flex-1" numberOfLines={1}>
        {isMe ? t('sharedPacks.nameYou', { name }) : name}
      </Text>
      {trailing}
    </View>
  );
}

/** The owner's per-person menu: Editor, Viewer, then Remove, as in Drive's role dropdown. */
function RoleMenu({
  member,
  onChange,
  onRemove,
}: {
  member: SharedPackMember;
  onChange: (role: PackMemberRole) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  return (
    <DropdownMenu
      items={[
        ...ROLES.map((role) =>
          createDropdownItem({
            actionKey: role,
            title: t(`sharedPacks.roles.${role}`),
            state: { checked: member.role === role },
          }),
        ),
        createDropdownItem({
          actionKey: 'remove',
          title: t('sharedPacks.members.remove'),
          destructive: true,
        }),
      ]}
      onItemPress={(item) => {
        if (item.actionKey === 'remove') onRemove();
        else if (item.actionKey === 'editor' || item.actionKey === 'viewer') {
          if (item.actionKey !== member.role) onChange(item.actionKey);
        }
      }}
    >
      <View
        testID={testIds.sharedPacks.memberRoleMenu(member.userId)}
        accessibilityRole="button"
        accessibilityLabel={t('sharedPacks.members.roleMenuA11y', { name: member.name })}
        className="min-h-12 flex-row items-center gap-1 pl-2"
      >
        <Text variant="subhead" style={{ color: colors.foreground }}>
          {t(`sharedPacks.roles.${member.role}`)}
        </Text>
        <Icon name="menu-down" size={20} color={colors.grey2} />
      </View>
    </DropdownMenu>
  );
}

function PendingInviteRow({
  invite,
  canCancel,
  onCancel,
}: {
  invite: PendingPackInvite;
  canCancel: boolean;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  return (
    <View
      testID={testIds.sharedPacks.pendingInvite(invite.id)}
      className="min-h-14 flex-row items-center gap-4 px-4 py-2"
    >
      <View
        className="h-10 w-10 items-center justify-center rounded-full"
        style={{ backgroundColor: colors.grey5 }}
      >
        <Icon name="email-outline" size={20} color={colors.grey2} />
      </View>
      <View className="flex-1">
        <Text variant="body" numberOfLines={1}>
          {invite.email}
        </Text>
        <Text variant="footnote" className="text-muted-foreground">
          {t(`sharedPacks.roles.${invite.role}`)}
        </Text>
      </View>
      {canCancel ? (
        <Button
          variant="plain"
          size="icon"
          onPress={onCancel}
          accessibilityLabel={t('sharedPacks.members.cancelInviteA11y', { email: invite.email })}
          testID={testIds.sharedPacks.cancelInviteBtn(invite.id)}
        >
          <Icon name="close" size={20} color={colors.grey2} />
        </Button>
      ) : null}
    </View>
  );
}

/** Drive's "General access" row: what the link does, Copy and Send, and the owner's controls. */
function InviteLinkSection({
  packId,
  packName,
  link,
  permissions,
}: {
  packId: string;
  packName: string;
  link: PackInviteLink | null;
  permissions: SharingPermissions;
}) {
  const { t } = useTranslation();
  const { colors } = useColorScheme();
  const actions = usePackMemberActions(packId);
  const alertError = useErrorAlert();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  // An editor who may invite sees the link the owner made, but cannot create one.
  if (!link && !permissions.canManageLink) return null;

  // A new or reset link has no URL until the server answers.
  const linkReady = Boolean(link?.url) && !actions.setInviteLink.isPending;

  const copy = async () => {
    if (!link || !linkReady) return;
    await Clipboard.setStringAsync(link.url);
    setCopied(true);
  };

  const send = async () => {
    if (!link || !linkReady) return;
    try {
      await Share.share({
        message: t('sharedPacks.members.shareMessage', { name: packName, url: link.url }),
      });
    } catch {
      // The share sheet was dismissed or unavailable; nothing to undo.
    }
  };

  const confirm = ({
    title,
    message,
    action,
    run,
  }: {
    title: string;
    message: string;
    action: string;
    run: () => void;
  }) =>
    showAlert({
      title,
      message,
      buttons: [
        { text: t('common.cancel'), style: 'cancel' },
        { text: action, style: 'destructive', onPress: run },
      ],
    });

  return (
    <View>
      <SectionHeader title={t('sharedPacks.members.linkHeader')} />
      <View className="min-h-14 flex-row items-center gap-4 px-4 py-2">
        <View
          className="h-10 w-10 items-center justify-center rounded-full"
          style={{ backgroundColor: link ? colors.secondary : colors.grey5 }}
        >
          <Icon
            name={link ? 'link-variant' : 'link-variant-off'}
            size={20}
            color={link ? colors.secondaryForeground : colors.grey2}
          />
        </View>
        <Text variant="body" className="flex-1">
          {link
            ? link.role === 'editor'
              ? t('sharedPacks.members.linkEditor')
              : t('sharedPacks.members.linkViewer')
            : t('sharedPacks.members.linkOff')}
        </Text>
        {link && permissions.canManageLink ? (
          <DropdownMenu
            items={[
              ...ROLES.map((role) =>
                createDropdownItem({
                  actionKey: role,
                  title:
                    role === 'editor'
                      ? t('sharedPacks.members.linkJoinAsEditor')
                      : t('sharedPacks.members.linkJoinAsViewer'),
                  state: { checked: link.role === role },
                }),
              ),
              createDropdownItem({ actionKey: 'reset', title: t('sharedPacks.members.resetLink') }),
              createDropdownItem({
                actionKey: 'off',
                title: t('sharedPacks.members.turnOffLink'),
                destructive: true,
              }),
            ]}
            onItemPress={(item) => {
              if (item.actionKey === 'editor' || item.actionKey === 'viewer') {
                // A new role is a new link, so ask first when it would replace one in use.
                if (item.actionKey === link.role) return;
                const role = item.actionKey;
                confirm({
                  title: t('sharedPacks.members.resetConfirmTitle'),
                  message: t('sharedPacks.members.resetConfirmBody'),
                  action: t('sharedPacks.members.resetAction'),
                  run: () => actions.setInviteLink.mutate(role, { onError: alertError }),
                });
              } else if (item.actionKey === 'reset') {
                confirm({
                  title: t('sharedPacks.members.resetConfirmTitle'),
                  message: t('sharedPacks.members.resetConfirmBody'),
                  action: t('sharedPacks.members.resetAction'),
                  run: () => actions.setInviteLink.mutate(link.role, { onError: alertError }),
                });
              } else if (item.actionKey === 'off') {
                confirm({
                  title: t('sharedPacks.members.turnOffConfirmTitle'),
                  message: t('sharedPacks.members.turnOffConfirmBody'),
                  action: t('sharedPacks.members.turnOffAction'),
                  run: () => actions.disableInviteLink.mutate(undefined, { onError: alertError }),
                });
              }
            }}
          >
            <View
              testID={testIds.sharedPacks.linkMenu}
              accessibilityRole="button"
              accessibilityLabel={t('sharedPacks.members.linkMenuA11y')}
              className="-mr-3 h-12 w-12 items-center justify-center"
            >
              <Icon name="dots-vertical" size={22} color={colors.grey2} />
            </View>
          </DropdownMenu>
        ) : null}
      </View>
      <View className="flex-row gap-2 px-4 pt-1">
        {link ? (
          <>
            <Button
              variant="outlined"
              onPress={() => void copy()}
              disabled={!linkReady}
              testID={testIds.sharedPacks.copyLinkBtn}
            >
              <Icon name={copied ? 'check' : 'content-copy'} size={18} />
              <Text>
                {copied ? t('sharedPacks.members.linkCopied') : t('sharedPacks.members.copyLink')}
              </Text>
            </Button>
            <Button
              variant="outlined"
              onPress={() => void send()}
              disabled={!linkReady}
              testID={testIds.sharedPacks.sendLinkBtn}
            >
              <Icon name="share-variant-outline" size={18} />
              <Text>{t('sharedPacks.members.sendLink')}</Text>
            </Button>
          </>
        ) : (
          <Button
            variant="tonal"
            onPress={() => actions.setInviteLink.mutate('viewer', { onError: alertError })}
            testID={testIds.sharedPacks.createLinkBtn}
          >
            <Icon name="link-variant-plus" size={18} />
            <Text>{t('sharedPacks.members.createLink')}</Text>
          </Button>
        )}
      </View>
    </View>
  );
}
