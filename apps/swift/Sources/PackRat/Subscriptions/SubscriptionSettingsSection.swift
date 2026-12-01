import RevenueCat
import SwiftUI

/// The Subscription section for Preferences.
///
/// Mirrors the section in `apps/expo/app/(app)/settings/index.tsx`, down to the
/// wording, so the two apps describe the same subscription the same way:
/// a plan row ("PackRat Pro" / "Free Plan"), the primary action ("Manage
/// Subscription" / "Upgrade to Pro"), and "Restore Purchases".
struct SubscriptionSettingsSection: View {
    @Environment(AuthManager.self) private var authManager

    @State private var store = FeatureAccessStore.shared
    @State private var isRestoring = false
    @State private var alert: RestoreAlert?

    // The paywall is presented by the screen root, not from here: a
    // fullScreenCover attached inside a Form Section never reliably installs,
    // which is why this button used to dim the screen and open nothing.
    @Environment(\.paywallTrigger) private var paywallTrigger

    @Environment(\.openURL) private var openURL

    var body: some View {
        Section("Subscription") {
            planRow

            if !authManager.isAuthenticated {
                // Guests still get here — the paywall shows them what Pro is
                // before asking for anything, and its CTA routes to sign-in.
                // A dead label saying "sign in to subscribe" tells someone what
                // to do without letting them do it.
                Button("Upgrade to Pro") { paywallTrigger.request() }
            } else if store.isPro {
                Button("Manage Subscription") { manageSubscription() }
            } else {
                Button("Upgrade to Pro") { paywallTrigger.request() }
            }

            // Restore is also sign-in only: it writes the recovered
            // entitlement to whichever identity is current, and for a guest
            // that is an anonymous id they may never return to.
            if authManager.isAuthenticated {
                Button {
                    UserAction.start { await restore() }
                } label: {
                    HStack {
                        Text(isRestoring ? "Restoring…" : "Restore Purchases")
                            .foregroundStyle(.secondary)
                        if isRestoring {
                            Spacer()
                            ProgressView().inlineSpinnerSize()
                        }
                    }
                }
                .disabled(isRestoring)
            }
        }
        .alert(item: $alert) { alert in
            Alert(title: Text(alert.title), dismissButton: .default(Text("OK")))
        }
        .task { await store.refresh() }
    }

    private var planRow: some View {
        HStack(spacing: 12) {
            Image(systemName: store.isPro ? "crown.fill" : "crown")
                .font(.system(size: 20))
                .foregroundStyle(store.isPro ? .orange : .secondary)
                .frame(width: 38, height: 38)
                .background(
                    (store.isPro ? Color.orange : Color.secondary).opacity(0.14),
                    in: RoundedRectangle(cornerRadius: 10)
                )

            VStack(alignment: .leading, spacing: 2) {
                Text(store.isPro ? "PackRat Pro" : "Free Plan")
                    .font(.body.weight(.semibold))
                Text(store.isPro ? "Full access to all Pro features" : "Upgrade to unlock Pro features")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 4)
    }

    private func manageSubscription() {
        guard let url = SubscriptionService.shared.manageSubscriptionsURL() else { return }
        openURL(url)
    }

    private func restore() async {
        isRestoring = true
        defer { isRestoring = false }

        do {
            let customerInfo = try await SubscriptionService.shared.restorePurchases()
            store.apply(customerInfo: customerInfo)
            // Same three outcomes Expo reports, with the same wording.
            alert = RestoreAlert(
                title: store.isPro ? "Pro access restored!" : "No purchases found"
            )
        } catch SubscriptionError.notConfigured {
            alert = RestoreAlert(title: "Purchases aren't available in this build.")
        } catch {
            alert = RestoreAlert(title: "Restore failed. Please try again.")
        }
    }
}

private struct RestoreAlert: Identifiable {
    let id = UUID()
    let title: String
}
