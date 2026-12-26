import SwiftUI
import NukeUI

/// Drop-in async image loader backed by Nuke with fade-in and placeholder.
struct RemoteImage<Placeholder: View>: View {
    let url: String?
    var contentMode: ContentMode = .fill
    var cornerRadius: CGFloat = 0
    var placeholder: () -> Placeholder

    init(url: String?, contentMode: ContentMode = .fill, cornerRadius: CGFloat = 0,
         @ViewBuilder placeholder: @escaping () -> Placeholder) {
        self.url = url
        self.contentMode = contentMode
        self.cornerRadius = cornerRadius
        self.placeholder = placeholder
    }

    var body: some View {
        if let imageURL = APIClient.resolvedImageURL(url) {
            LazyImage(url: imageURL) { state in
                if let image = state.image {
                    if contentMode == .fill {
                        // Fill sizes to the frame it is given and crops the
                        // rest; a bare aspect-fill image grows past its frame.
                        Color.clear
                            .overlay { image.resizable().scaledToFill() }
                            .clipped()
                            .transition(.opacity)
                    } else {
                        image
                            .resizable()
                            .aspectRatio(contentMode: contentMode)
                            .transition(.opacity)
                    }
                } else if state.error != nil {
                    placeholder()
                } else {
                    placeholder()
                        .overlay(ProgressView().controlSize(.small))
                }
            }
            .animation(.easeIn(duration: 0.2), value: true)
            .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
        } else {
            placeholder()
                .clipShape(RoundedRectangle(cornerRadius: cornerRadius, style: .continuous))
        }
    }
}

private var defaultPlaceholder: some View {
    Rectangle().fill(.fill.secondary)
}

// MARK: - Avatar

struct AvatarView: View {
    let url: String?
    /// Initials to show when there is no avatar image. Pass an empty string
    /// when there is no person to initialise — a guest — and the view draws a
    /// person glyph instead.
    let fallbackText: String
    var size: CGFloat = 36

    private var trimmedFallback: String {
        fallbackText.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var body: some View {
        RemoteImage(url: url, contentMode: .fill, cornerRadius: size / 2) {
            Circle()
                .fill(.tint.opacity(0.12))
                .overlay {
                    // A guest has no name and no email, so initials would be a
                    // literal "?" — which reads as "something went wrong"
                    // rather than "not signed in". The glyph is what the rest
                    // of the app already uses for the guest identity (see
                    // ProfileView's guest branch).
                    if trimmedFallback.isEmpty {
                        Image(systemName: "person.fill")
                            .font(.system(size: size * 0.45, weight: .semibold))
                            .foregroundStyle(.tint)
                    } else {
                        Text(trimmedFallback.prefix(2).uppercased())
                            .font(.system(size: size * 0.35, weight: .bold))
                            .foregroundStyle(.tint)
                    }
                }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
    }
}
