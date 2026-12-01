import SwiftData
import SwiftUI

/// Settings → Sync: the authoritative account of whether this device's work has
/// reached the server.
///
/// This is where connectivity and outbox state live now that the navigation
/// banners are gone (#2723). Two conventions shape it:
///
/// - **Passive by default.** Apple's guidance is that status belongs in a passive
///   surface people consult when they care, and that an offline condition is
///   informative rather than actionable — cached data plus a non-intrusive
///   indicator, not an interruption. Mature sync apps agree: Things and Bear keep
///   the authoritative last-sync timestamp in a preferences pane.
/// - **Quiet when healthy.** Bear renders no sync affordance at all when
///   everything is synced; Linear only names a pending count when the queue is
///   actually backed up. So the rows here are conditional: online with an empty
///   queue collapses to a single "Up to date" line.
///
/// Failed writes are the exception that gets emphasis, because they are the one
/// case that is both actionable and data-losing: the change exists on this device
/// and will never reach the server unless the user retries or discards it.
struct SyncStatusSection: View {
    @Environment(AuthManager.self) private var authManager
    @Environment(\.modelContext) private var modelContext
    @State private var showingDiscardConfirmation = false

    private var outbox: OutboxService { .shared }
    private var monitor: NetworkMonitor { .shared }

    var body: some View {
        // Read through `body` so `@Observable` tracking picks up connectivity and
        // counter changes; both are singletons rather than injected state.
        let isConnected = monitor.isConnected
        let pending = outbox.pendingCount
        let failed = outbox.failedCount
        let isFlushing = outbox.isFlushing

        if authManager.isSignInExpired {
            expiredSection(pending: pending, failed: failed)
        } else if authManager.isAuthenticated {
            accountSection(
                isConnected: isConnected, pending: pending, failed: failed, isFlushing: isFlushing
            )
        } else {
            guestSection(pending: pending)
        }
    }

    // MARK: - Guest

    /// A guest has no account, so "Last Synced" and "Sync Now" describe a
    /// destination that does not exist — but their work *is* queued on the
    /// outbox (`ExpoLocalDataMigration` enqueues guest content deliberately, so
    /// signing in uploads it). Hiding the section outright would therefore
    /// conceal the true state of their data: on-device only, not backed up.
    ///
    /// So this is neither hidden nor a dead disabled control, but an explanatory
    /// state with the one action that changes the situation. The distinction the
    /// guidance draws is whether the user could *ever* interact with the control:
    /// permanently unavailable → hide, temporarily → disable. Guest is neither.
    /// It is a state the user can leave, which is what makes sign-in the right
    /// affordance rather than a disabled "Sync Now".
    ///
    /// Copy states the benefit rather than nagging, and is explicit about the
    /// risk without being alarming — the honest fact is that deleting the app
    /// loses the data, and a user deciding whether to make an account needs it.
    ///
    /// No Discard action here, and none is reachable: `flush` requires a session
    /// token, so a guest's queue never drains and no mutation can reach `failed`.
    /// A guest's `failedCount` is structurally zero. That matters because for a
    /// guest, discarding would destroy the *only* copy of their work rather than
    /// abandoning a write the server already refused.
    @ViewBuilder
    private func guestSection(pending: Int) -> some View {
        Section {
            Label {
                Text("Saved on this device only")
            } icon: {
                Image(systemName: "iphone").foregroundStyle(.secondary)
            }
            .accessibilityIdentifier("sync_status_row")

            if pending > 0 {
                LabeledContent("Ready to Upload") {
                    Text(pending == 1 ? "1 change" : "\(pending) changes")
                        .foregroundStyle(.secondary)
                }
                .accessibilityIdentifier("sync_guest_pending")
            }

            // `signOut` returns a guest to the auth gate, which is how the rest
            // of the app offers sign-in to guests (see `GuestLimitedView`).
            Button("Sign In to Sync") {
                authManager.signOut()
            }
            .accessibilityIdentifier("sync_guest_sign_in_button")
        } header: {
            Text("Sync")
        } footer: {
            Text(guestFooter(pending: pending))
        }
    }

    private func guestFooter(pending: Int) -> String {
        let base = """
        Your packs and trips are stored on this device and are not backed up. \
        If you delete PackRat, they're gone.
        """
        guard pending > 0 else {
            return "\(base) Sign in to sync them to an account and reach them from other devices."
        }
        let subject = pending == 1 ? "change is" : "changes are"
        return """
        \(base) Sign in to sync them to an account and reach them from other \
        devices — the \(subject) uploaded automatically when you do.
        """
    }

    // MARK: - Expired

    /// The account is still signed in on this device, but the server turned its
    /// sign-in down, so sync is paused. Quiet rather than alarming: nothing is
    /// lost, and the one action that resumes sync sits right here.
    @ViewBuilder
    private func expiredSection(pending: Int, failed: Int) -> some View {
        Section {
            if failed > 0 {
                statusLabel(
                    changeCount(failed, singular: "change couldn't be synced", plural: "changes couldn't be synced"),
                    symbol: "exclamationmark.triangle.fill",
                    tint: .red
                )
            }
            statusLabel(
                "Sign in to sync your changes.",
                symbol: "person.crop.circle.badge.exclamationmark",
                tint: .orange
            )

            if pending > 0 {
                LabeledContent("Waiting to Sync") {
                    Text(pending == 1 ? "1 change" : "\(pending) changes")
                        .foregroundStyle(.secondary)
                }
                .accessibilityIdentifier("sync_expired_pending")
            }

            if let lastSyncedAt = outbox.lastSyncedAt {
                LabeledContent("Last Synced") {
                    Text(lastSyncedAt, format: .relative(presentation: .named))
                        .foregroundStyle(.secondary)
                }
                .accessibilityIdentifier("sync_last_synced")
            }

            SignInToSyncButton()

            if failed > 0 {
                Button("Discard Unsynced Changes", role: .destructive) {
                    showingDiscardConfirmation = true
                }
                .accessibilityIdentifier("sync_discard_button")
            }
        } header: {
            Text("Sync")
        } footer: {
            Text(
                pending > 0
                    ? "Your changes are saved on this device. They sync as soon as you sign in."
                    : "Everything you do is saved on this device and syncs as soon as you sign in."
            )
        }
        .alert("Discard unsynced changes?", isPresented: $showingDiscardConfirmation) {
            Button("Discard", role: .destructive) {
                outbox.discardFailed(context: modelContext)
            }
            Button("Keep", role: .cancel) {}
        } message: {
            Text(discardWarning(failed: outbox.failedCount))
        }
        .task { outbox.refreshCounts(modelContext) }
    }

    // MARK: - Signed in

    @ViewBuilder
    private func accountSection(
        isConnected: Bool, pending: Int, failed: Int, isFlushing: Bool
    ) -> some View {
        Section {
            statusRow(isConnected: isConnected, pending: pending, failed: failed, isFlushing: isFlushing)

            if let lastSyncedAt = outbox.lastSyncedAt {
                LabeledContent("Last Synced") {
                    Text(lastSyncedAt, format: .relative(presentation: .named))
                        .foregroundStyle(.secondary)
                }
                .accessibilityIdentifier("sync_last_synced")
            }

            if failed > 0 {
                Button("Discard Unsynced Changes", role: .destructive) {
                    showingDiscardConfirmation = true
                }
                .accessibilityIdentifier("sync_discard_button")
            }

            Button {
                UserAction.start { await outbox.flush(context: modelContext) }
            } label: {
                // Apple: a manual refresh must supplement automatic sync, never
                // replace it. The outbox already flushes on launch, on reconnect,
                // and on foreground — this only exists so a user staring at a
                // stuck queue has something to press.
                Text("Sync Now")
            }
            .disabled(!isConnected || isFlushing || (pending == 0 && failed == 0))
            .accessibilityIdentifier("sync_now_button")
        } header: {
            Text("Sync")
        } footer: {
            Text(footerText(isConnected: isConnected, pending: pending, failed: failed))
        }
        .alert("Discard unsynced changes?", isPresented: $showingDiscardConfirmation) {
            Button("Discard", role: .destructive) {
                outbox.discardFailed(context: modelContext)
            }
            Button("Keep", role: .cancel) {}
        } message: {
            Text(discardWarning(failed: outbox.failedCount))
        }
        .task {
            // The counters are only recomputed on enqueue and on flush, so a
            // Settings visit that follows neither would show a stale number.
            outbox.refreshCounts(modelContext)
        }
    }

    // MARK: - Status row

    /// Failures get their own line (actionable and data-losing), and the queue
    /// still shows beneath them: a failed change must not hide new ones waiting
    /// to sync. Otherwise one line naming the state: in-flight, then queued,
    /// then offline, then healthy.
    @ViewBuilder
    private func statusRow(isConnected: Bool, pending: Int, failed: Int, isFlushing: Bool) -> some View {
        if failed > 0 {
            statusLabel(
                changeCount(failed, singular: "change couldn't be synced", plural: "changes couldn't be synced"),
                symbol: "exclamationmark.triangle.fill",
                tint: .red
            )
        }
        if isFlushing {
            LabeledContent {
                ProgressView().controlSize(.small)
            } label: {
                Label("Syncing changes", systemImage: "arrow.triangle.2.circlepath")
            }
            .accessibilityIdentifier("sync_status_row")
        } else if pending > 0 {
            statusLabel(
                changeCount(pending, singular: "change waiting to sync", plural: "changes waiting to sync"),
                symbol: "clock.arrow.circlepath",
                tint: .orange
            )
        } else if failed > 0 {
            EmptyView()
        } else if !isConnected {
            // Not "You're offline": non-technical readers misread the word, and
            // the useful fact is that nothing is stranded, not the radio state.
            statusLabel("No connection — nothing waiting to sync", symbol: "wifi.slash", tint: .secondary)
        } else {
            statusLabel("Up to date", symbol: "checkmark.circle.fill", tint: .green)
        }
    }

    private func statusLabel(_ text: String, symbol: String, tint: Color) -> some View {
        Label {
            Text(text)
        } icon: {
            Image(systemName: symbol).foregroundStyle(tint)
        }
        .accessibilityIdentifier("sync_status_row")
    }

    private func changeCount(_ count: Int, singular: String, plural: String) -> String {
        "\(count) \(count == 1 ? singular : plural)"
    }

    // MARK: - Footer

    /// The footer carries the explanation the status line is too short for —
    /// section footers exist for exactly the detail a header or row label cannot
    /// hold. Phrased around the outcome ("will be sent") rather than the network,
    /// because reassurance is what a user with queued work is looking for.
    private func footerText(isConnected: Bool, pending: Int, failed: Int) -> String {
        let queued = isConnected
            ? "Your changes are being sent to your account now."
            : "Your changes are saved on this device and will be sent to your account when you reconnect."
        if failed > 0 {
            let rejected = """
            Changes the server rejected won't be retried. They still exist on this \
            device. Discarding removes them for good, leaving this device and your \
            account out of sync.
            """
            return pending > 0 ? "\(rejected) \(queued)" : rejected
        }
        if pending > 0 { return queued }
        return "Changes you make offline are saved on this device and sent to your account automatically when you reconnect."
    }

    private func discardWarning(failed: Int) -> String {
        let subject = failed == 1 ? "1 change" : "\(failed) changes"
        return """
        \(subject) never reached the server. Discarding removes \
        \(failed == 1 ? "it" : "them") for good — this device and your account will \
        stay out of sync.
        """
    }
}
