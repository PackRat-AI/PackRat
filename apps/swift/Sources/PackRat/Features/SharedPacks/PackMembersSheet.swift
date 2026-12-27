import SwiftUI

/// Who is in a pack and what they can do: invite by email or link, change
/// roles, remove people, leave, or stop sharing. Opened from Share with People
/// in a pack's menu.
struct PackMembersSheet: View {
    let packId: String
    let packName: String
    /// Called after the user leaves the pack or the owner stops sharing it.
    var onLeft: () -> Void = {}

    @Environment(\.dismiss) private var dismiss
    private var store = SharedPacksStore.shared

    @State private var loadError: String?
    @State private var email = ""
    @State private var inviteRole: PackMemberRole = .editor
    @State private var isSendingInvite = false
    @State private var inviteConfirmation: String?
    @State private var isWorkingOnLink = false
    @State private var alert: FeedAlert?
    @State private var confirmingLeave = false
    @State private var confirmingStopSharing = false
    @State private var confirmingResetLink = false
    @State private var confirmingTurnOffLink = false
    @State private var memberToRemove: SharedPackMember?
    @State private var didCopyLink = false
    @FocusState private var emailFocused: Bool

    init(packId: String, packName: String, onLeft: @escaping () -> Void = {}) {
        self.packId = packId
        self.packName = packName
        self.onLeft = onLeft
    }

    private var members: PackMembers? { store.members[packId] }
    private var myUserId: String? { AccountScope.currentOwnerId }

    var body: some View {
        NavigationStack {
            Group {
                if let members {
                    form(members)
                } else if let loadError {
                    UnavailableStateView(
                        title: "Couldn't Load People",
                        subtitle: "Check your connection and try again.",
                        systemImage: "person.2.slash"
                    ) {
                        Button("Try Again") { Task { await load() } }
                            .buttonStyle(.borderedProminent)
                    }
                } else {
                    ProgressView()
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .navigationTitle("Share with People")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                        .accessibilityIdentifier("members_sheet_done")
                }
            }
            .task { await load() }
            .alert(
                alert?.title ?? "",
                isPresented: Binding(get: { alert != nil }, set: { if !$0 { alert = nil } }),
                presenting: alert
            ) { _ in
                Button("OK", role: .cancel) { alert = nil }
            } message: { alert in
                Text(alert.message)
            }
        }
        #if os(macOS)
        .frame(minWidth: 460, minHeight: 560)
        #else
        .presentationDetents([.large])
        #endif
    }

    // MARK: Form

    private func form(_ members: PackMembers) -> some View {
        let permissions = members.permissions
        return Form {
            if permissions.canInvite {
                inviteSection(members, permissions: permissions)
                linkSection(members, permissions: permissions)
            }
            peopleSection(members, permissions: permissions)
            if permissions.canChangeSettings {
                Section {
                    Toggle("Editors Can Invite People", isOn: Binding(
                        get: { members.editorsCanInvite },
                        set: { value in run("Couldn't Change Setting") {
                            try await store.setEditorsCanInvite(value, in: packId)
                        } }
                    ))
                    .accessibilityIdentifier("members_editors_can_invite")
                } footer: {
                    Text("Editors can invite people by email or send the invite link.")
                }
            }
            leaveOrStopSection(members, permissions: permissions)
        }
        .packRatFormStyle()
        .readableWidth()
        .confirmationDialog(
            "Leave \(packName)?",
            isPresented: $confirmingLeave,
            titleVisibility: .visible
        ) {
            Button("Leave Pack", role: .destructive) { leave() }
        } message: {
            Text("It disappears from your Shared Packs, and you'll need a new invite to rejoin.")
        }
        .confirmationDialog(
            "Stop Sharing \(packName)?",
            isPresented: $confirmingStopSharing,
            titleVisibility: .visible
        ) {
            Button("Stop Sharing", role: .destructive) { stopSharing() }
        } message: {
            Text("Everyone else loses access and pending invites are cancelled. The pack stays yours.")
        }
        .confirmationDialog(
            "Reset the Invite Link?",
            isPresented: $confirmingResetLink,
            titleVisibility: .visible
        ) {
            Button("Reset Link", role: .destructive) {
                if let role = members.inviteLink?.role { setLink(role: role) }
            }
        } message: {
            Text("The current link stops working. People who already joined stay in the pack.")
        }
        .confirmationDialog(
            "Turn Off the Invite Link?",
            isPresented: $confirmingTurnOffLink,
            titleVisibility: .visible
        ) {
            Button("Turn Off Link", role: .destructive) { turnOffLink() }
        } message: {
            Text("The link stops working. You can create a new one at any time.")
        }
        .confirmationDialog(
            "Remove \(memberToRemove.map { SharedPackFormat.firstName($0.name) } ?? "")?",
            isPresented: Binding(get: { memberToRemove != nil }, set: { if !$0 { memberToRemove = nil } }),
            titleVisibility: .visible,
            presenting: memberToRemove
        ) { member in
            Button("Remove", role: .destructive) {
                run("Couldn't Remove \(SharedPackFormat.firstName(member.name))") {
                    try await store.remove(member, from: packId)
                }
            }
        } message: { _ in
            Text("They will no longer see this pack.")
        }
    }

    // MARK: Invite by email

    private func inviteSection(_ members: PackMembers, permissions: SharedPackPermissions) -> some View {
        Section {
            TextField("Email Address", text: $email)
                .textContentType(.emailAddress)
                .autocorrectionDisabled()
                #if os(iOS)
                .keyboardType(.emailAddress)
                .textInputAutocapitalization(.never)
                #endif
                .focused($emailFocused)
                .submitLabel(.send)
                .onSubmit(sendInvite)
                .accessibilityIdentifier("members_invite_email")

            Picker("Role", selection: $inviteRole) {
                ForEach(PackMemberRole.allCases) { role in
                    Text(role.label).tag(role)
                }
            }
            .accessibilityIdentifier("members_invite_role")

            Button(action: sendInvite) {
                HStack {
                    Text(isSendingInvite ? "Sending Invite…" : "Send Invite")
                    if isSendingInvite {
                        Spacer()
                        ProgressView().controlSize(.small)
                    }
                }
            }
            .disabled(isSendingInvite || SharedPackFormat.inviteEmail(email) == nil)
            .accessibilityIdentifier("members_invite_send")
        } header: {
            Text("Invite by Email")
        } footer: {
            if let inviteConfirmation {
                Label(inviteConfirmation, systemImage: "checkmark.circle.fill")
                    .foregroundStyle(.green)
            } else {
                Text(inviteRole.summary)
            }
        }
    }

    private func sendInvite() {
        guard let address = SharedPackFormat.inviteEmail(email), !isSendingInvite else { return }
        isSendingInvite = true
        inviteConfirmation = nil
        Task {
            defer { isSendingInvite = false }
            do {
                let created = try await store.invite(email: address, role: inviteRole, to: packId)
                email = ""
                inviteConfirmation = created.hasAccount
                    ? "\(address) will see your invite in PackRat."
                    : "We emailed an invite to \(address)."
            } catch {
                alert = FeedAlert(title: "Couldn't Send Invite", message: error.localizedDescription)
            }
        }
    }

    // MARK: Invite link

    @ViewBuilder
    private func linkSection(_ members: PackMembers, permissions: SharedPackPermissions) -> some View {
        if let link = members.inviteLink, let url = URL(string: link.url) {
            Section {
                ShareLink(item: url, subject: Text(packName), message: Text("Join \(packName) on PackRat")) {
                    Label("Share Invite Link", systemImage: "square.and.arrow.up")
                }
                .accessibilityIdentifier("members_link_share")

                Button {
                    Clipboard.copy(url.absoluteString)
                    didCopyLink = true
                    Task {
                        try? await Task.sleep(for: .seconds(2))
                        didCopyLink = false
                    }
                } label: {
                    Label(didCopyLink ? "Link Copied" : "Copy Link", systemImage: didCopyLink ? "checkmark" : "doc.on.doc")
                }
                .accessibilityIdentifier("members_link_copy")

                if permissions.canManageLink {
                    Picker("People Join As", selection: Binding(
                        get: { link.role },
                        set: { role in if role != link.role { setLink(role: role) } }
                    )) {
                        ForEach(PackMemberRole.allCases) { role in
                            Text(role.label).tag(role)
                        }
                    }
                    .disabled(isWorkingOnLink)
                    .accessibilityIdentifier("members_link_role")

                    Button("Reset Link") { confirmingResetLink = true }
                        .disabled(isWorkingOnLink)
                        .accessibilityIdentifier("members_link_reset")

                    Button("Turn Off Link", role: .destructive) { confirmingTurnOffLink = true }
                    .disabled(isWorkingOnLink)
                    .accessibilityIdentifier("members_link_off")
                }
            } header: {
                Text("Invite Link")
            } footer: {
                Text("Anyone with the link can join as \(link.role == .editor ? "an Editor" : "a Viewer").")
            }
        } else if permissions.canManageLink {
            Section {
                Button {
                    setLink(role: .viewer)
                } label: {
                    HStack {
                        Label("Create Invite Link", systemImage: "link")
                        if isWorkingOnLink {
                            Spacer()
                            ProgressView().controlSize(.small)
                        }
                    }
                }
                .disabled(isWorkingOnLink)
                .accessibilityIdentifier("members_link_create")
            } header: {
                Text("Invite Link")
            } footer: {
                Text("Create a link to let people join with a tap.")
            }
        }
    }

    private func setLink(role: PackMemberRole) {
        isWorkingOnLink = true
        didCopyLink = false
        Task {
            defer { isWorkingOnLink = false }
            do {
                try await store.setInviteLink(for: packId, role: role)
            } catch {
                alert = FeedAlert(title: "Couldn't Update the Link", message: error.localizedDescription)
            }
        }
    }

    /// Keeps the link controls busy until the link is off, so a new link
    /// can't be created while the old one is still being removed.
    private func turnOffLink() {
        isWorkingOnLink = true
        didCopyLink = false
        Task {
            defer { isWorkingOnLink = false }
            do {
                try await store.turnOffInviteLink(for: packId)
            } catch {
                alert = FeedAlert(title: "Couldn't Turn Off the Link", message: error.localizedDescription)
            }
        }
    }

    // MARK: People

    private func peopleSection(_ members: PackMembers, permissions: SharedPackPermissions) -> some View {
        Section("People with Access") {
            personRow(members.owner, detail: "Owner")

            ForEach(members.members) { member in
                memberRow(member, permissions: permissions)
            }

            ForEach(members.pendingInvites) { invite in
                HStack(spacing: 12) {
                    Image(systemName: "envelope")
                        .foregroundStyle(.secondary)
                        .frame(width: 32, height: 32)
                        .background(.quaternary, in: Circle())
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(invite.email)
                            .lineLimit(1)
                            .truncationMode(.middle)
                        Text("Invited as \(invite.role.label)")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    if permissions.canInvite {
                        Button("Cancel") {
                            run("Couldn't Cancel the Invite") { try await store.cancelInvite(invite, in: packId) }
                        }
                        .buttonStyle(.borderless)
                        .accessibilityLabel("Cancel invite to \(invite.email)")
                    }
                }
                .accessibilityElement(children: .combine)
            }
        }
    }

    private func personRow(_ person: SharedPackPerson, detail: String) -> some View {
        HStack(spacing: 12) {
            PersonAvatar(person)
            Text(displayName(person.userId, person.name))
            Spacer()
            Text(detail)
                .foregroundStyle(.secondary)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func memberRow(_ member: SharedPackMember, permissions: SharedPackPermissions) -> some View {
        if permissions.canManageMembers {
            // A menu picker anchors its menu to the role it shows. Removing
            // someone is a swipe or a long press on the row.
            Picker(selection: Binding(
                get: { member.role },
                set: { role in
                    guard role != member.role else { return }
                    run("Couldn't Change Role") { try await store.changeRole(of: member, in: packId, to: role) }
                }
            )) {
                ForEach(PackMemberRole.allCases) { role in
                    Text(role.label).tag(role)
                }
            } label: {
                HStack(spacing: 12) {
                    PersonAvatar(member.person)
                    Text(displayName(member.userId, member.name))
                }
            }
            .pickerStyle(.menu)
            .accessibilityHint("Change role")
            .swipeActions {
                Button("Remove", role: .destructive) { memberToRemove = member }
            }
            .contextMenu {
                Button("Remove from Pack", systemImage: "person.badge.minus", role: .destructive) {
                    memberToRemove = member
                }
            }
        } else {
            personRow(member.person, detail: member.role.label)
        }
    }

    private func displayName(_ userId: String, _ name: String) -> String {
        userId == myUserId ? "\(name) (You)" : name
    }

    // MARK: Leave / stop sharing

    @ViewBuilder
    private func leaveOrStopSection(_ members: PackMembers, permissions: SharedPackPermissions) -> some View {
        if permissions.canLeave {
            Section {
                Button("Leave Pack", role: .destructive) { confirmingLeave = true }
                    .accessibilityIdentifier("members_leave")
            }
        } else if permissions.canStopSharing, members.isShared {
            Section {
                Button("Stop Sharing", role: .destructive) { confirmingStopSharing = true }
                    .accessibilityIdentifier("members_stop_sharing")
            }
        }
    }

    private func leave() {
        Task {
            do {
                try await store.leave(packId)
                dismiss()
                onLeft()
            } catch {
                alert = FeedAlert(title: "Couldn't Leave the Pack", message: error.localizedDescription)
            }
        }
    }

    private func stopSharing() {
        Task {
            do {
                try await store.stopSharing(packId)
            } catch {
                alert = FeedAlert(title: "Couldn't Stop Sharing", message: error.localizedDescription)
            }
        }
    }

    // MARK: Helpers

    private func load() async {
        do {
            try await store.loadMembers(of: packId)
            loadError = nil
        } catch {
            if members == nil { loadError = error.localizedDescription }
        }
    }

    /// Runs a change the store shows at once, and explains it if the server refuses.
    private func run(_ failureTitle: String, _ change: @escaping () async throws -> Void) {
        Task {
            do {
                try await change()
            } catch {
                alert = FeedAlert(title: failureTitle, message: error.localizedDescription)
            }
        }
    }
}
