import SwiftUI

/// A brief confirmation with optional actions ("Undo", "View Pack") that sits
/// at the bottom of the screen and dismisses itself — the banner the HIG
/// prefers over an alert for reversible actions.
struct ActionBanner: Identifiable, Equatable {
    struct Action: Identifiable {
        let id = UUID()
        let title: String
        let perform: @MainActor () -> Void
    }

    let id = UUID()
    var message: String
    var systemImage: String = "checkmark.circle.fill"
    var actions: [Action] = []

    static func == (lhs: ActionBanner, rhs: ActionBanner) -> Bool { lhs.id == rhs.id }

    /// "Deleted X" with Undo.
    static func undo(_ message: String, systemImage: String = "trash", perform: @escaping @MainActor () -> Void) -> ActionBanner {
        ActionBanner(message: message, systemImage: systemImage, actions: [Action(title: "Undo", perform: perform)])
    }
}

private struct ActionBannerView: View {
    let banner: ActionBanner
    let dismiss: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: banner.systemImage)
                .font(.body.weight(.semibold))
                .foregroundStyle(.tint)
                .accessibilityHidden(true)
            Text(banner.message)
                .font(.callout.weight(.medium))
                .lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            ForEach(banner.actions) { action in
                Button(action.title) {
                    action.perform()
                    dismiss()
                }
                .font(.callout.weight(.semibold))
                .buttonStyle(.borderless)
                .accessibilityIdentifier("action_banner_\(action.title.lowercased().replacingOccurrences(of: " ", with: "_"))")
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .frame(maxWidth: 520)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(.separator.opacity(0.5), lineWidth: 0.5))
        .shadow(color: .black.opacity(0.12), radius: 12, y: 4)
        .padding(.horizontal, 16)
        .padding(.bottom, 12)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("action_banner")
    }
}

extension View {
    /// Shows `banner` at the bottom while it is set, clearing it after a few
    /// seconds or once an action runs.
    func actionBanner(_ banner: Binding<ActionBanner?>, duration: Duration = .seconds(6)) -> some View {
        overlay(alignment: .bottom) {
            if let current = banner.wrappedValue {
                ActionBannerView(banner: current) {
                    withAnimation(.snappy) { banner.wrappedValue = nil }
                }
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .task(id: current.id) {
                    #if os(iOS)
                    UIAccessibility.post(notification: .announcement, argument: current.message)
                    #endif
                    do {
                        try await Task.sleep(for: duration)
                    } catch {
                        return
                    }
                    if banner.wrappedValue?.id == current.id {
                        withAnimation(.snappy) { banner.wrappedValue = nil }
                    }
                }
            }
        }
        .animation(.snappy, value: banner.wrappedValue)
    }
}
