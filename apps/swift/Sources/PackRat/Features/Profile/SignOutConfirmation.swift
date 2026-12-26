import Observation
import SwiftUI

/// Asks before signing out, from every place that offers Sign Out: Profile,
/// the sidebar's account menu and the Mac's app menu.
///
/// Signing out deletes this account's unsent changes from the device, so when
/// any are waiting the message says so.
@Observable
@MainActor
final class SignOutConfirmation {
    static let shared = SignOutConfirmation()

    var isPresented = false

    /// Shows the confirmation over the window's root (menu commands and the
    /// sidebar, which have no presenting view of their own).
    func request() { isPresented = true }

    static var title: String { "Sign out of PackRat?" }

    static func message(unsynced: Int) -> String {
        switch unsynced {
        case 0:
            return "Your packs, trips and gear stay in your account, ready when you sign back in."
        case 1:
            return "1 change you made hasn’t been saved to your account yet. If you sign out now, it will be lost."
        default:
            return "\(unsynced) changes you made haven’t been saved to your account yet. If you sign out now, they will be lost."
        }
    }

    static func signOut(using authManager: AuthManager) {
        let owner = AccountScope.currentOwnerId
        Task {
            try? await authManager.logout()
            RecordCache<GearItem>(name: "gear").clear(owner: owner)
            RecordCache<ShoppingListItem>(name: "shopping-list").clear(owner: owner)
        }
    }
}

private struct SignOutConfirmationModifier: ViewModifier {
    let isPresented: Binding<Bool>
    @Environment(AuthManager.self) private var authManager

    private var unsynced: Int {
        OutboxService.shared.pendingCount + OutboxService.shared.failedCount
    }

    func body(content: Content) -> some View {
        content.confirmationDialog(
            SignOutConfirmation.title,
            isPresented: isPresented,
            titleVisibility: .visible
        ) {
            Button("Sign Out", role: .destructive) {
                SignOutConfirmation.signOut(using: authManager)
            }
            .accessibilityIdentifier("sign_out_confirm")
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(SignOutConfirmation.message(unsynced: unsynced))
        }
    }
}

extension View {
    /// The window-level confirmation, driven by `SignOutConfirmation.shared`.
    func signOutConfirmation() -> some View {
        modifier(SignOutConfirmationModifier(isPresented: Binding(
            get: { SignOutConfirmation.shared.isPresented },
            set: { SignOutConfirmation.shared.isPresented = $0 }
        )))
    }

    /// The same confirmation, presented from a view that owns the flag (one
    /// shown in a sheet, where the window's root can't present over it).
    func signOutConfirmation(isPresented: Binding<Bool>) -> some View {
        modifier(SignOutConfirmationModifier(isPresented: isPresented))
    }
}
