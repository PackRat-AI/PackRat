import SwiftUI
import UniformTypeIdentifiers

// UTType for drag-and-drop of pack items within the app
extension UTType {
    static let packItem = UTType(exportedAs: "world.packrat.packitem")
}

struct PackItemRow: View {
    let item: PackItem
    let onEdit: () -> Void
    let onDelete: () -> Void
    var onDetail: (() -> Void)? = nil
    /// When non-nil the row is in packing mode: it shows a checkbox, and tapping
    /// toggles packed rather than opening the item. Edit/delete/drag are
    /// suppressed so a packing pass can't accidentally mutate the pack.
    var packingState: PackingRowState? = nil
    /// False for someone else's pack: the row opens the item's details but
    /// offers no edit, delete or drag.
    var isEditable = true
    /// "Added by …" under the item in a shared pack; nil elsewhere.
    var addedBy: String? = nil

    struct PackingRowState {
        let isPacked: Bool
        let onTogglePacked: () -> Void
    }

    @Environment(\.weightUnit) private var weightUnit

    var body: some View {
        if let packingState {
            packingRow(packingState)
        } else {
            standardRow
        }
    }

    private func packingRow(_ state: PackingRowState) -> some View {
        Button(action: state.onTogglePacked) {
            HStack(spacing: 12) {
                Image(systemName: state.isPacked ? "checkmark.circle.fill" : "circle")
                    .font(.title3)
                    .foregroundStyle(state.isPacked ? Color.accentColor : Color.secondary)
                    .accessibilityHidden(true)
                // rowContent supplies its own horizontal padding; the checkbox
                // sits inside that leading inset rather than adding to it.
                rowContent
                    .opacity(state.isPacked ? 0.45 : 1)
            }
            .padding(.leading, 4)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("pack_item_row_\(item.id)")
        .accessibilityLabel(item.name)
        .accessibilityValue(state.isPacked ? "Packed" : "Not packed")
        .accessibilityAddTraits(state.isPacked ? [.isButton, .isSelected] : .isButton)
    }

    @ViewBuilder
    private var standardRow: some View {
        if isEditable {
            editableRow
        } else {
            readOnlyRow
        }
    }

    private var readOnlyRow: some View {
        Button {
            onDetail?()
        } label: {
            rowContent
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("pack_item_row_\(item.id)")
    }

    private var editableRow: some View {
        Button {
            onDetail?() ?? onEdit()
        } label: {
            rowContent
        }
        .buttonStyle(.plain)
        .accessibilityIdentifier("pack_item_row_\(item.id)")
        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
            Button(role: .destructive, action: onDelete) {
                Label("Delete", systemImage: "trash")
            }
            Button(action: onEdit) {
                Label("Edit", systemImage: "pencil")
            }
            .tint(.blue)
        }
        .contextMenu {
            if onDetail != nil {
                Button("View Details", systemImage: "info.circle", action: { onDetail?() })
            }
            Button("Edit", systemImage: "pencil", action: onEdit)
            Divider()
            Button("Delete", systemImage: "trash", role: .destructive, action: onDelete)
        }
        .draggable(item.id) {
            Label(item.name, systemImage: "archivebox")
                .padding(8)
                .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 8))
        }
    }

    private var rowContent: some View {
        HStack(spacing: 12) {
            RemoteImage(url: item.photoReference, contentMode: .fill, cornerRadius: 8) {
                ZStack {
                    RoundedRectangle(cornerRadius: 8).fill(.fill.secondary)
                    Image(systemName: "backpack")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }
            .frame(width: 40, height: 40)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 3) {
                Text(item.name)
                    .font(.body)
                    .accessibilityLabel(item.name)
                    .accessibilityIdentifier("pack_item_title_\(item.id)")

                HStack(spacing: 8) {
                    if !item.displayWeight.isEmpty {
                        Label(item.displayWeight(in: weightUnit), systemImage: "scalemass")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    if item.quantity > 1 {
                        Label("×\(item.quantity)", systemImage: "number")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    if item.worn {
                        Label("Worn", systemImage: "person.fill")
                            .font(.caption)
                            .foregroundStyle(.orange)
                    }
                    if item.consumable {
                        Label("Consumable", systemImage: "flame")
                            .font(.caption)
                            .foregroundStyle(.purple)
                    }
                }

                if let addedBy {
                    Text(addedBy)
                        .font(.caption)
                        .foregroundStyle(.tertiary)
                }
            }

            Spacer()

            HStack(spacing: 8) {
                if let notes = item.notes, !notes.isEmpty {
                    Image(systemName: "note.text")
                        .foregroundStyle(.secondary)
                        .font(.caption)
                        .help(notes)
                }
                if onDetail != nil {
                    Image(systemName: "chevron.right")
                        .font(.caption2)
                        .foregroundStyle(.tertiary)
                }
            }
        }
        .padding(.horizontal)
        .padding(.vertical, 10)
        .contentShape(Rectangle())
    }
}
