import SwiftUI

/// A person's photo, or their initials on a tinted circle.
struct PersonAvatar: View {
    let name: String
    let avatarUrl: String?
    var size: CGFloat = 32

    var body: some View {
        RemoteImage(url: avatarUrl) {
            initials
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .accessibilityHidden(true)
    }

    private var initials: some View {
        Circle()
            .fill(Self.tint(for: name).gradient)
            .overlay {
                Text(SharedPackFormat.initials(name))
                    .font(.system(size: size * 0.4, weight: .semibold, design: .rounded))
                    .foregroundStyle(.white)
            }
    }

    /// A stable colour per name, so a person keeps the same colour everywhere.
    static func tint(for name: String) -> Color {
        let palette: [Color] = [.blue, .green, .orange, .purple, .pink, .teal, .indigo, .brown]
        let sum = name.unicodeScalars.reduce(0) { $0 &+ Int($1.value) }
        return palette[abs(sum) % palette.count]
    }
}

extension PersonAvatar {
    init(_ person: SharedPackPerson, size: CGFloat = 32) {
        self.init(name: person.name, avatarUrl: person.avatarUrl, size: size)
    }
}

/// Overlapping member photos with a "+N" bubble when there are more than fit.
struct AvatarStack: View {
    let people: [SharedPackPerson]
    var total: Int?
    var max = 4
    var size: CGFloat = 26

    var body: some View {
        let stack = SharedPackFormat.avatarStack(people, max: max, total: total)
        HStack(spacing: -size * 0.3) {
            ForEach(stack.visible) { person in
                PersonAvatar(person, size: size)
                    .overlay(Circle().stroke(.background, lineWidth: 2))
            }
            if stack.overflow > 0 {
                Circle()
                    .fill(.quaternary)
                    .frame(width: size, height: size)
                    .overlay {
                        Text("+\(stack.overflow)")
                            .font(.system(size: size * 0.38, weight: .semibold, design: .rounded))
                            .foregroundStyle(.secondary)
                    }
                    .overlay(Circle().stroke(.background, lineWidth: 2))
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Self.accessibilityLabel(people: people, total: total))
    }

    static func accessibilityLabel(people: [SharedPackPerson], total: Int?) -> String {
        let count = Swift.max(people.count, total ?? 0)
        let names = people.prefix(3).map { SharedPackFormat.firstName($0.name) }
        let more = count - names.count
        let list = ListFormatter.localizedString(byJoining: names)
        return more > 0 ? "\(list) and \(more) more" : list
    }
}
