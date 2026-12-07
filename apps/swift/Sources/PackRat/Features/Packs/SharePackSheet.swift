import SwiftUI

/// Who can see a pack, and its link. Sharing a pack means sharing its link, so
/// the link only goes out once the owner lets anyone with it see the pack.
struct SharePackSheet: View {
    let pack: Pack
    let viewModel: PacksViewModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.modelContext) private var modelContext

    @State private var isPublic: Bool
    @State private var isSaving = false
    @State private var failure: String?

    init(pack: Pack, viewModel: PacksViewModel) {
        self.pack = pack
        self.viewModel = viewModel
        _isPublic = State(initialValue: pack.isPublic == true)
    }

    static func linkURL(for packId: String) -> URL? {
        URL(string: "\(Post.shareBaseURL)/packs/\(packId)")
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(pack.name)
                            .font(.headline)
                            .lineLimit(2)
                        Text(pack.itemCount == 1 ? "1 item" : "\(pack.itemCount) items")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.vertical, 2)
                }

                Section {
                    accessRow(title: "Only you", systemImage: "lock", value: false)
                        .accessibilityIdentifier("share_pack_only_you")
                    accessRow(title: "Anyone with the link", systemImage: "globe", value: true)
                        .accessibilityIdentifier("share_pack_anyone_with_link")
                } header: {
                    Text("Who can see it")
                } footer: {
                    Text(isPublic
                         ? "Anyone with the link can see this pack and its items."
                         : "Choose Anyone with the link to share this pack.")
                }

                Section {
                    if isPublic, let url = Self.linkURL(for: pack.id) {
                        ShareLink(item: url, subject: Text(pack.name),
                                  message: Text("Check out my pack on PackRat")) {
                            Label("Share Link", systemImage: "link")
                                .frame(maxWidth: .infinity)
                        }
                        .accessibilityIdentifier("share_pack_share_link")
                    } else {
                        Label("Share Link", systemImage: "link")
                            .frame(maxWidth: .infinity)
                            .foregroundStyle(.tertiary)
                            .accessibilityIdentifier("share_pack_share_link")
                            .accessibilityAddTraits(.isButton)
                            .accessibilityHint("Choose Anyone with the link first.")
                    }
                }
            }
            #if os(macOS)
            .formStyle(.grouped)
            #endif
            .navigationTitle("Share Pack")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .disabled(isSaving)
            .alert(
                "Couldn't Change Who Can See It",
                isPresented: Binding(get: { failure != nil }, set: { if !$0 { failure = nil } })
            ) {
                Button("OK", role: .cancel) { failure = nil }
            } message: {
                Text(failure ?? "")
            }
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        #else
        .frame(minWidth: 420, minHeight: 380)
        #endif
    }

    private func accessRow(title: String, systemImage: String, value: Bool) -> some View {
        Button {
            setAccess(value)
        } label: {
            HStack {
                Label(title, systemImage: systemImage)
                    .foregroundStyle(.primary)
                Spacer()
                if isPublic == value {
                    Image(systemName: "checkmark")
                        .foregroundStyle(.tint)
                        .fontWeight(.semibold)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isPublic == value ? .isSelected : [])
    }

    private func setAccess(_ value: Bool) {
        guard value != isPublic else { return }
        let previous = isPublic
        isPublic = value
        isSaving = true
        Task {
            defer { isSaving = false }
            do {
                try await viewModel.updatePack(
                    pack.id,
                    name: pack.name,
                    description: pack.description,
                    category: pack.category?.rawValue,
                    isPublic: value,
                    context: modelContext
                )
            } catch {
                isPublic = previous
                failure = "Something went wrong. Try again in a moment."
            }
        }
    }
}
