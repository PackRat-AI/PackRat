import SwiftUI

/// Every pack with members, under Shared with Me / Shared by Me, with invites
/// waiting for an answer at the top of Shared with Me.
struct SharedPacksView: View {
    @Environment(AppState.self) private var appState
    @Environment(\.weightUnit) private var weightUnit
    private var store = SharedPacksStore.shared

    @State private var scope: SharedPacksScope = .withMe
    @State private var openedPack: OpenedPack?
    @State private var openingPackId: String?
    @State private var answeringInviteId: String?
    @State private var alert: FeedAlert?
    @State private var choosingPackToShare = false
    @State private var sharingPack: Pack?

    private struct OpenedPack: Identifiable, Hashable {
        let pack: Pack
        var id: String { pack.id }
        static func == (lhs: Self, rhs: Self) -> Bool { lhs.id == rhs.id }
        func hash(into hasher: inout Hasher) { hasher.combine(id) }
    }

    private var cards: [SharedPackCard]? { store.lists[scope] }
    private var invites: [MyPackInvite] { scope == .withMe ? (store.invites ?? []) : [] }

    var body: some View {
        List {
            Section {
                Picker("Show", selection: $scope) {
                    ForEach(SharedPacksScope.allCases) { scope in
                        Text(scope.label).tag(scope)
                    }
                }
                .pickerStyle(.segmented)
                .labelsHidden()
                .accessibilityIdentifier("shared_packs_scope")
            }
            .listRowBackground(Color.clear)
            .listRowInsets(EdgeInsets())

            if !invites.isEmpty {
                Section("Invites") {
                    ForEach(invites) { invite in
                        inviteRow(invite)
                    }
                }
            }

            content
        }
        .macReadableList()
        .navigationTitle("Shared Packs")
        .task(id: scope) {
            await store.load(scope)
            if scope == .withMe { await store.loadInvites() }
        }
        .refreshable {
            await store.load(scope)
            if scope == .withMe { await store.loadInvites() }
        }
        .navigationDestination(item: $openedPack) { opened in
            PackDetailView(pack: opened.pack, viewModel: appState.packsVM)
        }
        .sheet(isPresented: $choosingPackToShare) {
            NavigationStack {
                PackPickerView(packsViewModel: appState.packsVM) { pack in
                    choosingPackToShare = false
                    sharingPack = pack
                }
                .navigationTitle("Share Which Pack?")
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") { choosingPackToShare = false }
                    }
                }
            }
        }
        .sheet(item: $sharingPack, onDismiss: { Task { await store.load(.byMe) } }) { pack in
            PackMembersSheet(packId: pack.id, packName: pack.name)
        }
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

    // MARK: Content

    @ViewBuilder
    private var content: some View {
        if let cards {
            if cards.isEmpty && invites.isEmpty {
                Section {
                    emptyState
                }
                .listRowBackground(Color.clear)
            } else {
                Section {
                    ForEach(cards) { card in
                        Button { open(card) } label: { cardRow(card) }
                            .buttonStyle(.plain)
                            .disabled(openingPackId != nil)
                            .accessibilityIdentifier("shared_pack_card_\(card.id)")
                    }
                }
            }
        } else if let error = store.listErrors[scope] {
            Section {
                UnavailableStateView(
                    title: "Couldn't Load Shared Packs",
                    subtitle: "Check your connection and try again.",
                    systemImage: "wifi.exclamationmark"
                ) {
                    Button("Try Again") { Task { await store.load(scope) } }
                        .buttonStyle(.borderedProminent)
                }
            }
            .listRowBackground(Color.clear)
        } else {
            Section {
                ProgressView()
                    .frame(maxWidth: .infinity, minHeight: 200)
            }
            .listRowBackground(Color.clear)
        }
    }

    private var emptyState: some View {
        UnavailableStateView(
            title: scope == .withMe ? "Nothing Shared with You Yet" : "You Haven't Shared a Pack Yet",
            subtitle: scope == .withMe
                ? "When a friend invites you to a pack, it appears here and you can plan the gear together."
                : "Invite friends to one of your packs to plan the gear together. Everyone in it sees the same list.",
            systemImage: "person.2",
            minHeight: 320,
            accessibilityIdentifier: "shared_packs_empty"
        ) {
            Button("Share a Pack") { choosingPackToShare = true }
                .buttonStyle(.borderedProminent)
                .accessibilityIdentifier("shared_packs_share_a_pack")
        }
    }

    // MARK: Rows

    private func cardRow(_ card: SharedPackCard) -> some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) {
                    Text(card.name)
                        .font(.headline)
                        .lineLimit(2)
                    if card.hasUnseenChanges {
                        Circle()
                            .fill(.tint)
                            .frame(width: 8, height: 8)
                            .accessibilityLabel("New changes")
                    }
                }

                HStack(spacing: 6) {
                    PersonAvatar(card.owner, size: 18)
                    Text(ownerLine(card))
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }

                Text("\(weightUnit.display(grams: card.totalWeight)) · \(card.itemCount) \(card.itemCount == 1 ? "item" : "items")")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)

                if let changed = changedLine(card) {
                    Text(changed)
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                }
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 8) {
                if openingPackId == card.id {
                    ProgressView().controlSize(.small)
                } else {
                    AvatarStack(people: card.members.map(\.person), total: card.memberCount)
                }
                #if os(macOS)
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.tertiary)
                #endif
            }
        }
        .padding(.vertical, 4)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }

    private func ownerLine(_ card: SharedPackCard) -> String {
        if card.myRole == .owner {
            return "You · \(card.memberCount) \(card.memberCount == 1 ? "member" : "members")"
        }
        return "\(card.owner.name) · You're \(card.myRole == .editor ? "an Editor" : "a Viewer")"
    }

    private func changedLine(_ card: SharedPackCard) -> String? {
        guard let date = card.updatedAt.toDate() else { return nil }
        let when = date.formatted(.relative(presentation: .named))
        guard let by = card.lastChangedBy else { return "Changed \(when)" }
        return "Changed \(when) by \(SharedPackFormat.who(userId: by.userId, name: by.name, myUserId: AccountScope.currentOwnerId))"
    }

    private func inviteRow(_ invite: MyPackInvite) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                PersonAvatar(invite.invitedBy, size: 36)
                VStack(alignment: .leading, spacing: 2) {
                    Text("\(SharedPackFormat.firstName(invite.invitedBy.name)) invited you to \(invite.pack.name)")
                        .font(.subheadline.weight(.semibold))
                    Text("As \(invite.role == .editor ? "an Editor" : "a Viewer") · \(invite.pack.itemCount) \(invite.pack.itemCount == 1 ? "item" : "items")")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            HStack(spacing: 10) {
                Button("Decline") { decline(invite) }
                    .buttonStyle(.bordered)
                    .accessibilityIdentifier("shared_invite_decline_\(invite.id)")
                Button {
                    accept(invite)
                } label: {
                    if answeringInviteId == invite.id {
                        ProgressView().controlSize(.small)
                    } else {
                        Text("Accept")
                    }
                }
                .buttonStyle(.borderedProminent)
                .accessibilityIdentifier("shared_invite_accept_\(invite.id)")
            }
            .disabled(answeringInviteId != nil)
            .frame(maxWidth: .infinity, alignment: .trailing)
        }
        .padding(.vertical, 4)
    }

    // MARK: Actions

    /// Loads the pack before opening it, so a pack the user lost access to
    /// says so here instead of opening a screen it cannot fill.
    private func open(_ card: SharedPackCard) {
        if card.myRole == .owner, let own = appState.packsVM.packs.first(where: { $0.id == card.id }) {
            openedPack = OpenedPack(pack: own)
            return
        }
        openingPackId = card.id
        Task {
            defer { openingPackId = nil }
            do {
                let pack = try await appState.packsVM.loadSharedPack(card.id)
                openedPack = OpenedPack(pack: pack)
            } catch {
                if Self.isGone(error) {
                    store.forget(card.id)
                    alert = FeedAlert(
                        title: "Pack Unavailable",
                        message: "This pack was deleted or is no longer shared with you."
                    )
                } else {
                    alert = .failure("Couldn't Open Pack", error)
                }
            }
        }
    }

    private func accept(_ invite: MyPackInvite) {
        answeringInviteId = invite.id
        Task {
            defer { answeringInviteId = nil }
            let packId: String
            do {
                packId = try await store.accept(invite)
            } catch {
                alert = FeedAlert(title: "Couldn't Accept the Invite", message: error.localizedDescription)
                return
            }
            do {
                let pack = try await appState.packsVM.loadSharedPack(packId)
                openedPack = OpenedPack(pack: pack)
            } catch {
                alert = FeedAlert(
                    title: "Couldn't Open Pack",
                    message: "You joined the pack. Try opening it from Shared Packs."
                )
            }
        }
    }

    private func decline(_ invite: MyPackInvite) {
        Task {
            do {
                try await store.decline(invite)
            } catch {
                alert = FeedAlert(title: "Couldn't Decline the Invite", message: error.localizedDescription)
            }
        }
    }

    static func isGone(_ error: Error) -> Bool {
        if let shared = error as? SharedPackRequestError { return shared.status == 404 || shared.status == 403 }
        guard let packRatError = error as? PackRatError else { return false }
        switch packRatError {
        case .notFound: return true
        case .httpError(let status, _): return status == 404 || status == 403
        default: return false
        }
    }
}
